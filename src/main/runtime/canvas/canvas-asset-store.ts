import { createHash } from 'node:crypto'
import { appendFile, lstat, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  AGENT_SESSION_ATTACHMENT_CHUNK_BYTES,
  AGENT_SESSION_ATTACHMENT_MAX_BYTES,
  sanitizeAgentSessionAttachmentName
} from '../../../shared/agent-session/agent-session-attachments'
import type { CanvasItem } from '../../../shared/canvas/canvas-model'
import {
  ChunkedUploadRegistry,
  nextChunkedUploadLength
} from '../../native-chat/agent-session-attachments/chunked-upload-registry'
import { syncDirectory } from '../../filesystem/durable-file-write'
import {
  canvasAssetStat,
  describeCanvasBlob,
  publishCanvasBlob,
  removeCanvasUploadPart
} from './canvas-asset-blob'
import { CanvasError } from './canvas-error'

export const CANVAS_ASSET_ID_PATTERN = /^[0-9a-f]{64}$/
const UPLOAD_IDLE_MS = 5 * 60 * 1000
const RECEIPT_LIMIT = 256

export type CanvasAsset = Extract<
  Extract<CanvasItem, { kind: 'file' }>['source'],
  { kind: 'asset' }
>
export type CanvasUploadOwner = { caller: string; boardId: string }
type Upload = {
  owner: CanvasUploadOwner
  part: string
  name: string
  expectedLength: number
  receivedLength: number
  expectedHash?: string
  digest: ReturnType<typeof createHash>
}

type Receipt = { owner: CanvasUploadOwner; asset: CanvasAsset; expiresAt: number }

function sameOwner(left: CanvasUploadOwner, right: CanvasUploadOwner): boolean {
  return left.caller === right.caller && left.boardId === right.boardId
}

function uploadNotFound(): CanvasError {
  return new CanvasError('invalid_argument', 'Canvas asset upload was not found.')
}

export class CanvasAssetStore {
  readonly root: string
  private pending = Promise.resolve()
  private closing: Promise<void> | undefined
  private readonly receipts = new Map<string, Receipt>()
  private readonly formerReferences = new Map<string, true>()
  private readonly parts = new Set<string>()
  private readonly uploads = new ChunkedUploadRegistry<Upload>({
    maxConcurrent: 4,
    ttlMs: UPLOAD_IDLE_MS,
    tooManyMessage: 'Too many canvas asset uploads.',
    notFoundMessage: 'Canvas asset upload was not found.',
    onExpire: (upload) => void this.enqueue(() => this.removeUploadPart(upload))
  })

  constructor(profile: string) {
    this.root = join(profile, 'canvas-assets')
  }

  /** Serialize publication, collection and board asset writes over the same profile. */
  runExclusive<T>(work: () => Promise<T>): Promise<T> {
    if (this.closing) {
      return Promise.reject(new CanvasError('invalid_argument', 'Canvas assets are closing.'))
    }
    return this.enqueue(work)
  }

  start(
    owner: CanvasUploadOwner,
    input: { name: string; bytes: number; assetId?: string }
  ): Promise<string> {
    return this.runExclusive(() => this.startUpload(owner, input))
  }

  append(owner: CanvasUploadOwner, id: string, offset: number, bytes: Buffer): Promise<number> {
    return this.runExclusive(() => this.appendUpload(owner, id, offset, bytes))
  }

  commit(owner: CanvasUploadOwner, id: string): Promise<CanvasAsset> {
    return this.runExclusive(() => this.commitUpload(owner, id))
  }

  abort(owner: CanvasUploadOwner, id: string): Promise<void> {
    return this.runExclusive(() => this.abortUpload(owner, id))
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.pending.then(work)
    this.pending = result.then(
      () => {},
      () => {}
    )
    return result
  }

  private async startUpload(
    owner: CanvasUploadOwner,
    input: { name: string; bytes: number; assetId?: string }
  ): Promise<string> {
    if (
      !Number.isSafeInteger(input.bytes) ||
      input.bytes < 0 ||
      input.bytes > AGENT_SESSION_ATTACHMENT_MAX_BYTES
    ) {
      throw new CanvasError('limit_exceeded', 'Invalid canvas file size. The limit is 50 MiB.')
    }
    if (input.assetId !== undefined && !CANVAS_ASSET_ID_PATTERN.test(input.assetId)) {
      throw new CanvasError('invalid_argument', 'Invalid canvas asset hash.')
    }
    await mkdir(this.root, { recursive: true, mode: 0o700 })
    if (!(await lstat(this.root)).isDirectory()) {
      throw new Error('Invalid canvas asset directory.')
    }
    const id = this.uploads.create((uploadId) => ({
      owner,
      part: join(this.root, `.upload-${uploadId}.part`),
      name: sanitizeAgentSessionAttachmentName(input.name),
      expectedHash: input.assetId,
      expectedLength: input.bytes,
      receivedLength: 0,
      digest: createHash('sha256')
    }))
    const { part } = this.requireOwned(owner, id)
    try {
      await writeFile(part, '', { flag: 'wx', mode: 0o600 })
      this.parts.add(part)
    } catch (error) {
      this.uploads.delete(id)
      throw error
    }
    return id
  }

  private async appendUpload(
    owner: CanvasUploadOwner,
    id: string,
    offset: number,
    bytes: Buffer
  ): Promise<number> {
    const upload = this.requireOwned(owner, id)
    if (bytes.length > AGENT_SESSION_ATTACHMENT_CHUNK_BYTES) {
      throw new CanvasError('limit_exceeded', 'Canvas asset chunk is too large.')
    }
    const nextLength = nextChunkedUploadLength(upload, offset, bytes.length, {
      outOfOrder: 'Canvas asset chunk offset is out of order.',
      exceeded: 'Canvas asset upload exceeds its declared size.'
    })
    try {
      await appendFile(upload.part, bytes)
      upload.digest.update(bytes)
    } catch (error) {
      await this.abortUpload(owner, id)
      throw error
    }
    upload.receivedLength = nextLength
    this.uploads.touch(id)
    return nextLength
  }

  private async commitUpload(owner: CanvasUploadOwner, id: string): Promise<CanvasAsset> {
    const receipt = this.receipts.get(id)
    if (receipt && receipt.expiresAt > Date.now()) {
      if (!sameOwner(receipt.owner, owner)) {
        throw uploadNotFound()
      }
      return receipt.asset
    }
    const upload = this.requireOwned(owner, id)
    try {
      if (
        upload.receivedLength !== upload.expectedLength ||
        (await lstat(upload.part)).size !== upload.expectedLength
      ) {
        throw new CanvasError('invalid_argument', 'Canvas asset upload size is incomplete.')
      }
      const assetId = upload.digest.digest('hex')
      if (upload.expectedHash !== undefined && upload.expectedHash !== assetId) {
        throw new CanvasError('invalid_argument', 'Canvas asset upload hash does not match.')
      }
      const asset: CanvasAsset = {
        kind: 'asset',
        assetId,
        name: upload.name,
        bytes: upload.receivedLength,
        mime: (await describeCanvasBlob(upload.part)).mime
      }
      await this.claim(assetId)
      await publishCanvasBlob(upload.part, this.path(assetId), assetId, asset.bytes)
      this.receipts.set(id, { owner, asset, expiresAt: Date.now() + UPLOAD_IDLE_MS })
      if (this.receipts.size > RECEIPT_LIMIT) {
        const oldest = this.receipts.keys().next()
        if (!oldest.done) {
          this.receipts.delete(oldest.value)
        }
      }
      return asset
    } finally {
      await this.abortUpload(owner, id)
    }
  }

  private async abortUpload(owner: CanvasUploadOwner, id: string): Promise<void> {
    const upload = this.uploads.peek(id)
    const receipt = this.receipts.get(id)
    if (
      (upload && !sameOwner(upload.owner, owner)) ||
      (receipt && !sameOwner(receipt.owner, owner))
    ) {
      throw uploadNotFound()
    }
    if (upload) {
      this.uploads.delete(id)
      await this.removeUploadPart(upload)
    }
  }

  canAttach(boardId: string, assetId: string, caller?: string): boolean {
    return (
      this.formerReferences.has(`${assetId}:${boardId}`) ||
      Array.from(this.receipts.values()).some(
        (receipt) =>
          receipt.owner.boardId === boardId &&
          receipt.owner.caller === caller &&
          receipt.asset.assetId === assetId &&
          receipt.expiresAt > Date.now()
      )
    )
  }

  rememberRemoved(boardId: string, assetId: string): void {
    const key = `${assetId}:${boardId}`
    this.formerReferences.delete(key)
    this.formerReferences.set(key, true)
    if (this.formerReferences.size > 4096) {
      const oldest = this.formerReferences.keys().next()
      if (!oldest.done) {
        this.formerReferences.delete(oldest.value)
      }
    }
  }

  async claim(assetId: string): Promise<void> {
    this.path(assetId)
    const marker = join(this.root, `.orphan-${assetId}`)
    if (await canvasAssetStat(marker)) {
      await rm(marker)
      await syncDirectory(this.root)
    }
  }

  async findBlob(assetId: string): Promise<string | undefined> {
    const path = this.path(assetId)
    if (!(await canvasAssetStat(this.root))?.isDirectory()) {
      return undefined
    }
    const stat = await canvasAssetStat(path)
    return stat?.isFile() && stat.size <= AGENT_SESSION_ATTACHMENT_MAX_BYTES ? path : undefined
  }

  async describe(assetId: string): Promise<Pick<CanvasAsset, 'bytes' | 'mime'> | undefined> {
    const path = await this.findBlob(assetId)
    return path === undefined ? undefined : describeCanvasBlob(path)
  }

  isStaged(path: string): boolean {
    return this.parts.has(path)
  }

  dispose(): Promise<void> {
    return (this.closing ??= this.enqueue(async () => {
      this.uploads.clear()
      await Promise.all([...this.parts].map(removeCanvasUploadPart))
      this.parts.clear()
      this.receipts.clear()
      this.formerReferences.clear()
    }))
  }

  private path(assetId: string): string {
    if (!CANVAS_ASSET_ID_PATTERN.test(assetId)) {
      throw new CanvasError('invalid_argument', 'Invalid canvas asset hash.')
    }
    return join(this.root, assetId)
  }

  private requireOwned(owner: CanvasUploadOwner, id: string): Upload {
    const upload = this.uploads.peek(id)
    if (!upload || !sameOwner(upload.owner, owner)) {
      throw uploadNotFound()
    }
    return upload
  }

  private async removeUploadPart(upload: Upload): Promise<void> {
    this.parts.delete(upload.part)
    await removeCanvasUploadPart(upload.part)
  }
}
