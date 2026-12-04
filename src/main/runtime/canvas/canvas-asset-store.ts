import { createHash } from 'node:crypto'
import {
  appendFileSync,
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import {
  AGENT_SESSION_ATTACHMENT_CHUNK_BYTES,
  AGENT_SESSION_ATTACHMENT_MAX_BYTES,
  sanitizeAgentSessionAttachmentName
} from '../../../shared/agent-session/agent-session-attachments'
import type { CanvasItem } from '../../../shared/canvas/canvas-model'
import { BINARY_PROBE_BYTES, isBinaryBuffer } from '../../../shared/file-preview/binary-buffer'
import { detectImageFileSignature } from '../../../shared/file-content/image-file-signature'
import {
  ChunkedUploadRegistry,
  nextChunkedUploadLength
} from '../../native-chat/agent-session-attachments/chunked-upload-registry'
import { publishFileWithoutOverwrite } from '../../filesystem/atomic-file-publication'
import { syncDirectoryDurablySync } from '../../filesystem/durable-file-write'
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

function removePart(part: string): void {
  try {
    rmSync(part, { force: true })
  } catch {
    // Startup can retry a stranded part.
  }
}

function fileMime(prefix: Buffer): string {
  return (
    detectImageFileSignature(prefix)?.mimeType ??
    (isBinaryBuffer(prefix) ? 'application/octet-stream' : 'text/plain')
  )
}

function readPrefix(path: string, limit: number): Buffer {
  const fd = openSync(path, 'r')
  try {
    const prefix = Buffer.alloc(limit)
    return prefix.subarray(0, readSync(fd, prefix, 0, limit, 0))
  } finally {
    closeSync(fd)
  }
}

/** Synchronous publication and claims share the board write's main-thread boundary. */
export class CanvasAssetStore {
  readonly root: string
  private readonly receipts = new Map<string, Receipt>()
  private readonly formerReferences = new Map<string, true>()
  private readonly parts = new Set<string>()
  private readonly uploads = new ChunkedUploadRegistry<Upload>({
    maxConcurrent: 4,
    ttlMs: UPLOAD_IDLE_MS,
    tooManyMessage: 'Too many canvas asset uploads.',
    notFoundMessage: 'Canvas asset upload was not found.',
    onExpire: (upload) => this.removeUploadPart(upload)
  })

  constructor(profile: string) {
    this.root = join(profile, 'canvas-assets')
  }

  start(
    owner: CanvasUploadOwner,
    input: { name: string; bytes: number; assetId?: string }
  ): string {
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
    return this.uploads.create((id) => {
      mkdirSync(this.root, { recursive: true, mode: 0o700 })
      if (!lstatSync(this.root).isDirectory()) {
        throw new Error('Invalid canvas asset directory.')
      }
      const part = join(this.root, `.upload-${id}.part`)
      writeFileSync(part, '', { flag: 'wx', mode: 0o600 })
      this.parts.add(part)
      return {
        owner,
        part,
        name: sanitizeAgentSessionAttachmentName(input.name),
        expectedHash: input.assetId,
        expectedLength: input.bytes,
        receivedLength: 0,
        digest: createHash('sha256')
      }
    })
  }

  append(owner: CanvasUploadOwner, id: string, offset: number, bytes: Buffer): number {
    const upload = this.requireOwned(owner, id)
    if (bytes.length > AGENT_SESSION_ATTACHMENT_CHUNK_BYTES) {
      throw new CanvasError('limit_exceeded', 'Canvas asset chunk is too large.')
    }
    const nextLength = nextChunkedUploadLength(upload, offset, bytes.length, {
      outOfOrder: 'Canvas asset chunk offset is out of order.',
      exceeded: 'Canvas asset upload exceeds its declared size.'
    })
    try {
      appendFileSync(upload.part, bytes)
      upload.digest.update(bytes)
    } catch (error) {
      this.abort(owner, id)
      throw error
    }
    upload.receivedLength = nextLength
    this.uploads.touch(id)
    return nextLength
  }

  commit(owner: CanvasUploadOwner, id: string): CanvasAsset {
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
        lstatSync(upload.part).size !== upload.expectedLength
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
        mime: fileMime(readPrefix(upload.part, BINARY_PROBE_BYTES))
      }
      const final = this.path(assetId)
      const fd = openSync(upload.part, 'r+')
      try {
        fsyncSync(fd)
      } finally {
        closeSync(fd)
      }
      this.claim(assetId)
      if (!publishFileWithoutOverwrite(upload.part, final)) {
        this.verifyPublished(asset, final)
      }
      syncDirectoryDurablySync(this.root)
      this.receipts.set(id, { owner, asset, expiresAt: Date.now() + UPLOAD_IDLE_MS })
      if (this.receipts.size > RECEIPT_LIMIT) {
        const oldest = this.receipts.keys().next()
        if (!oldest.done) {
          this.receipts.delete(oldest.value)
        }
      }
      return asset
    } finally {
      this.abort(owner, id)
    }
  }

  abort(owner: CanvasUploadOwner, id: string): void {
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
      this.removeUploadPart(upload)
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

  claim(assetId: string): void {
    this.path(assetId)
    const marker = join(this.root, `.orphan-${assetId}`)
    if (lstatSync(marker, { throwIfNoEntry: false })) {
      rmSync(marker)
      syncDirectoryDurablySync(this.root)
    }
  }

  findBlob(assetId: string): string | undefined {
    const path = this.path(assetId)
    if (!lstatSync(this.root, { throwIfNoEntry: false })?.isDirectory()) {
      return undefined
    }
    const stat = lstatSync(path, { throwIfNoEntry: false })
    return stat?.isFile() && stat.size <= AGENT_SESSION_ATTACHMENT_MAX_BYTES ? path : undefined
  }

  describe(assetId: string): Pick<CanvasAsset, 'bytes' | 'mime'> | undefined {
    const path = this.findBlob(assetId)
    return path === undefined
      ? undefined
      : { bytes: lstatSync(path).size, mime: fileMime(readPrefix(path, BINARY_PROBE_BYTES)) }
  }

  isStaged(path: string): boolean {
    return this.parts.has(path)
  }

  dispose(): void {
    this.uploads.clear()
    for (const part of this.parts) {
      removePart(part)
    }
    this.parts.clear()
    this.receipts.clear()
    this.formerReferences.clear()
  }

  private verifyPublished(asset: CanvasAsset, path: string): void {
    if (
      this.describe(asset.assetId)?.bytes !== asset.bytes ||
      createHash('sha256').update(readFileSync(path)).digest('hex') !== asset.assetId
    ) {
      throw new CanvasError(
        'invalid_argument',
        'Existing canvas asset failed integrity verification.'
      )
    }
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

  private removeUploadPart(upload: Upload): void {
    this.parts.delete(upload.part)
    removePart(upload.part)
  }
}
