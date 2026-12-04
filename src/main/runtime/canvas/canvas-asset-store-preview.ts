import type { FileHandle } from 'node:fs/promises'
import type { CanvasFilePreview } from '../../../shared/canvas/canvas-file-media'
import { CLIPBOARD_IMAGE_MAX_PIXELS } from '../../../shared/clipboard/clipboard-image'
import { getRuntimeDesktopSurface } from '../construction/runtime-desktop-surface'
import { detectImageFileSignature } from '../../../shared/file-content/image-file-signature'
import { isBinaryBuffer } from '../../../shared/file-preview/binary-buffer'
import { readPluginImageHeader } from '../../../shared/plugins/images/plugin-image-format'
import {
  openLocalRegularFile,
  readLocalFileBounded,
  readLocalFilePrefix
} from '../../filesystem/local-file-io/local-regular-file-read'
import { isPathAbsentError } from '../../filesystem/local-file-io/filesystem-path-containment'

const IMAGE_SOURCE_BYTES = 8 * 1024 * 1024
const IMAGE_THUMBNAIL_BYTES = 512 * 1024
const TEXT_BYTES = 4096

async function readPreview(
  handle: FileHandle,
  bytes: number,
  maxEdge: number
): Promise<CanvasFilePreview> {
  const prefix = await readLocalFilePrefix(handle, TEXT_BYTES + 1)
  const signature = detectImageFileSignature(prefix)
  if (signature) {
    const encodePng = getRuntimeDesktopSurface().encodeRepoIconPng
    if (!encodePng || bytes > IMAGE_SOURCE_BYTES) {
      return { kind: 'preview-unavailable', bytes }
    }
    const input = await readLocalFileBounded(handle, IMAGE_SOURCE_BYTES, bytes)
    const info = readPluginImageHeader(input)
    if (typeof info === 'string' || info.width * info.height > CLIPBOARD_IMAGE_MAX_PIXELS) {
      return { kind: 'preview-unavailable', bytes }
    }
    const png = encodePng(input, maxEdge)
    return png && png.byteLength <= IMAGE_THUMBNAIL_BYTES
      ? { kind: 'image', bytes, contentBase64: Buffer.from(png).toString('base64') }
      : { kind: 'preview-unavailable', bytes }
  }
  if (bytes <= TEXT_BYTES && prefix.length === bytes && !isBinaryBuffer(prefix)) {
    try {
      return { kind: 'text', bytes, text: new TextDecoder('utf-8', { fatal: true }).decode(prefix) }
    } catch {
      // Invalid UTF-8 is a generic file.
    }
  }
  return { kind: 'file', bytes }
}

export async function readCanvasFilePreview(
  path: string,
  maxEdge: number
): Promise<CanvasFilePreview> {
  let file: Awaited<ReturnType<typeof openLocalRegularFile>>
  try {
    file = await openLocalRegularFile(path)
  } catch (error) {
    if (isPathAbsentError(error)) {
      return { kind: 'missing' }
    }
    throw error
  }
  try {
    return maxEdge === 0
      ? { kind: 'file', bytes: file.stats.size }
      : await readPreview(file.handle, file.stats.size, maxEdge).catch(() => ({
          kind: 'preview-unavailable',
          bytes: file.stats.size
        }))
  } finally {
    await file.handle.close()
  }
}
