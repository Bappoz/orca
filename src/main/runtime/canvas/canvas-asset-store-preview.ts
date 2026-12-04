import type { FileHandle } from 'node:fs/promises'
import type {
  CanvasFilePreview,
  CanvasWorkspaceFilePreview
} from '../../../shared/canvas/canvas-file-media'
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
import { rasterizeCanvasStaticGif } from './canvas-static-gif'
import { isPathAbsentError } from '../../filesystem/local-file-io/filesystem-path-containment'

const IMAGE_SOURCE_BYTES = 8 * 1024 * 1024
const IMAGE_MAX_SIDE = 8192
const IMAGE_THUMBNAIL_BYTES = 512 * 1024
const TEXT_BYTES = 4096

async function thumbnailPng(
  input: Buffer,
  extension: string,
  maxEdge: number
): Promise<Uint8Array | null> {
  if (extension === 'gif') {
    return rasterizeCanvasStaticGif(input, maxEdge, IMAGE_MAX_SIDE)
  }
  const encodePng = getRuntimeDesktopSurface().encodeRepoIconPng
  if (!encodePng) {
    return null
  }
  const info = readPluginImageHeader(input, IMAGE_MAX_SIDE)
  return typeof info === 'string' || info.width * info.height > CLIPBOARD_IMAGE_MAX_PIXELS
    ? null
    : encodePng(input, maxEdge)
}

async function readPreview(
  handle: FileHandle,
  bytes: number,
  maxEdge: number
): Promise<CanvasFilePreview> {
  const prefix = await readLocalFilePrefix(handle, TEXT_BYTES + 1)
  const signature = detectImageFileSignature(prefix)
  if (signature) {
    if (bytes > IMAGE_SOURCE_BYTES) {
      return { kind: 'preview-unavailable', bytes }
    }
    const input = await readLocalFileBounded(handle, IMAGE_SOURCE_BYTES, bytes)
    const png = await thumbnailPng(input, signature.extension, maxEdge)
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

export function readCanvasFilePreview(path: string, maxEdge: number): Promise<CanvasFilePreview>
export function readCanvasFilePreview(
  path: string,
  maxEdge: number,
  workspace: { ifVersion?: string }
): Promise<CanvasWorkspaceFilePreview>
export async function readCanvasFilePreview(
  path: string,
  maxEdge: number,
  workspace?: { ifVersion?: string }
): Promise<CanvasWorkspaceFilePreview> {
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
    const { dev, ino, size, mtimeMs, ctimeMs } = file.stats
    if (maxEdge === 0) {
      return { kind: 'file', bytes: size }
    }
    const version = [dev, ino, size, mtimeMs, ctimeMs].join(':')
    if (workspace?.ifVersion === version) {
      return { kind: 'unchanged' }
    }
    const preview = await readPreview(file.handle, size, maxEdge).catch((): CanvasFilePreview => ({
      kind: 'preview-unavailable',
      bytes: size
    }))
    return workspace ? { ...preview, version } : preview
  } finally {
    await file.handle.close()
  }
}
