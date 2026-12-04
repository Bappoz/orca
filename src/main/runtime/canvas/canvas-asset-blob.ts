import { createHash } from 'node:crypto'
import { link, lstat, open, rm } from 'node:fs/promises'
import type { Stats } from 'node:fs'
import { dirname } from 'node:path'
import { detectImageFileSignature } from '../../../shared/file-content/image-file-signature'
import { BINARY_PROBE_BYTES, isBinaryBuffer } from '../../../shared/file-preview/binary-buffer'
import { renameDurable, syncDirectory } from '../../filesystem/durable-file-write'
import { isHardLinkUnsupported } from '../../filesystem/hard-link-unsupported-error'
import { isPathAbsentError } from '../../filesystem/local-file-io/filesystem-path-containment'
import {
  openLocalRegularFile,
  readLocalFilePrefix
} from '../../filesystem/local-file-io/local-regular-file-read'
import { CanvasError } from './canvas-error'

export async function canvasAssetStat(path: string): Promise<Stats | undefined> {
  try {
    return await lstat(path)
  } catch (error) {
    if (!isPathAbsentError(error)) {
      throw error
    }
    return undefined
  }
}

export async function describeCanvasBlob(path: string): Promise<{ bytes: number; mime: string }> {
  const { handle, stats } = await openLocalRegularFile(path)
  try {
    const prefix = await readLocalFilePrefix(handle, BINARY_PROBE_BYTES)
    const mime =
      detectImageFileSignature(prefix)?.mimeType ??
      (isBinaryBuffer(prefix) ? 'application/octet-stream' : 'text/plain')
    return { bytes: stats.size, mime }
  } finally {
    await handle.close()
  }
}

export async function removeCanvasUploadPart(path: string): Promise<void> {
  await rm(path, { force: true }).catch(() => {})
}

async function verifyPublished(path: string, assetId: string, bytes: number): Promise<void> {
  const entry = await canvasAssetStat(path)
  if (entry?.isFile() && entry.size === bytes) {
    const { handle, stats } = await openLocalRegularFile(path)
    try {
      const digest = createHash('sha256')
      const buffer = Buffer.alloc(64 * 1024)
      let offset = 0
      while (offset < bytes && stats.size === bytes) {
        const { bytesRead } = await handle.read(
          buffer,
          0,
          Math.min(buffer.length, bytes - offset),
          offset
        )
        if (bytesRead === 0) {
          break
        }
        digest.update(buffer.subarray(0, bytesRead))
        offset += bytesRead
      }
      const { bytesRead } = await handle.read(buffer, 0, 1, offset)
      if (offset === bytes && bytesRead === 0 && digest.digest('hex') === assetId) {
        return
      }
    } finally {
      await handle.close()
    }
  }
  throw new CanvasError('invalid_argument', 'Existing canvas asset failed integrity verification.')
}

export async function publishCanvasBlob(
  part: string,
  final: string,
  assetId: string,
  bytes: number
): Promise<void> {
  const handle = await open(part, 'r+')
  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
  try {
    await link(part, final)
  } catch (error) {
    if (isHardLinkUnsupported(error)) {
      // This private profile directory has a single writer, serialized by the asset store.
      if (!(await canvasAssetStat(final))) {
        await renameDurable(part, final)
        return
      }
    } else if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
      throw error
    }
    await verifyPublished(final, assetId, bytes)
  }
  await syncDirectory(dirname(final))
}
