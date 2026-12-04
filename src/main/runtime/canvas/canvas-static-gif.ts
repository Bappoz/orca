import { setImmediate } from 'node:timers/promises'
import { promisify } from 'node:util'
import { crc32, deflate } from 'node:zlib'
import {
  CLIPBOARD_IMAGE_MAX_PIXELS,
  clipboardImageSizeWithinEdge
} from '../../../shared/clipboard/clipboard-image'
import { readRasterImageDimensions } from '../../../shared/file-preview/raster-image-dimensions'

type GifSize = { width: number; height: number }
type GifFrame = GifSize & {
  x: number
  y: number
  interlaced: boolean
  colors: Buffer
  data: Buffer
  minCodeSize: number
}

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const compress = promisify(deflate)

function colorTableBytes(flags: number): number {
  return flags & 0x80 ? 3 * (2 << (flags & 7)) : 0
}

function readBlocks(
  bytes: Buffer,
  start: number,
  output?: Buffer
): { end: number; copied: number } {
  let offset = start
  let copied = 0
  // Bound scanning of unusually fragmented sub-blocks even when they contain few pixels.
  for (let blocks = 0; offset < bytes.length && blocks < 65_536; blocks += 1) {
    const length = bytes[offset++]
    if (length === 0) {
      return { end: offset, copied }
    }
    if (offset + length > bytes.length) {
      break
    }
    if (output) {
      bytes.copy(output, copied, offset, offset + length)
    }
    offset += length
    copied += length
  }
  return { end: bytes.length, copied }
}

function readFrame(
  bytes: Buffer,
  offset: number,
  screen: GifSize,
  globalColors: Buffer
): { frame: GifFrame; end: number } | null {
  if (offset + 9 >= bytes.length) {
    return null
  }
  const x = bytes.readUInt16LE(offset)
  const y = bytes.readUInt16LE(offset + 2)
  const width = bytes.readUInt16LE(offset + 4)
  const height = bytes.readUInt16LE(offset + 6)
  if (width === 0 || height === 0 || x + width > screen.width || y + height > screen.height) {
    return null
  }
  const flags = bytes[offset + 8]
  const colorStart = offset + 9
  const colorEnd = colorStart + colorTableBytes(flags)
  const colors = colorEnd === colorStart ? globalColors : bytes.subarray(colorStart, colorEnd)
  const minCodeSize = bytes[colorEnd]
  if (colorEnd >= bytes.length || !colors.length || minCodeSize < 2 || minCodeSize > 8) {
    return null
  }
  const blocks = readBlocks(bytes, colorEnd + 1)
  const data = Buffer.allocUnsafe(blocks.copied)
  readBlocks(bytes, colorEnd + 1, data)
  return {
    frame: { x, y, width, height, interlaced: (flags & 0x40) !== 0, colors, minCodeSize, data },
    end: blocks.end
  }
}

function parseStaticGif(
  bytes: Buffer,
  maxSide: number
): { screen: GifSize; frame: GifFrame; transparent: number | undefined } | null {
  const screen = readRasterImageDimensions(bytes)
  if (
    !screen ||
    bytes.length < 14 ||
    bytes.toString('ascii', 0, 3) !== 'GIF' ||
    Math.max(screen.width, screen.height) > maxSide ||
    screen.width * screen.height > CLIPBOARD_IMAGE_MAX_PIXELS
  ) {
    return null
  }
  let offset = 13 + colorTableBytes(bytes[10])
  const globalColors = bytes.subarray(13, offset)
  let frame: GifFrame | undefined
  let transparent: number | undefined
  while (offset < bytes.length) {
    const type = bytes[offset++]
    if (type === 0x3b) {
      return frame ? { screen, frame, transparent } : null
    }
    if (type === 0x21) {
      const label = bytes[offset++]
      if (label === 0xf9 && bytes[offset] === 4 && !frame) {
        transparent = bytes[offset + 1] & 1 ? bytes[offset + 4] : undefined
      }
      offset = readBlocks(bytes, offset).end
      continue
    }
    if (type !== 0x2c || frame) {
      return null
    }
    const parsed = readFrame(bytes, offset, screen, globalColors)
    if (!parsed) {
      return null
    }
    frame = parsed.frame
    offset = parsed.end
  }
  return null
}

/** Decode only the requested thumbnail pixels with GIF's bounded 12-bit dictionary. */
async function decodeIndices(frame: GifFrame, samples: Uint32Array): Promise<Uint8Array | null> {
  const clear = 1 << frame.minCodeSize
  const end = clear + 1
  const pixelCount = frame.width * frame.height
  const indices = new Uint8Array(samples.length)
  let sample = 0
  const prefix = new Uint16Array(4096)
  const suffix = new Uint8Array(4096)
  const stack = new Uint8Array(4096)
  let bits = frame.minCodeSize + 1
  let next = end + 1
  let previous = -1
  let first = 0
  let bitOffset = 0
  let written = 0
  let yieldAfterPixels = 65_536
  let yieldAfterBits = 524_288

  while (bitOffset + bits <= frame.data.length * 8) {
    if (written >= yieldAfterPixels || bitOffset >= yieldAfterBits) {
      await setImmediate()
      yieldAfterPixels = written + 65_536
      yieldAfterBits = bitOffset + 524_288
    }
    const byte = bitOffset >> 3
    const packed =
      frame.data[byte] | ((frame.data[byte + 1] ?? 0) << 8) | ((frame.data[byte + 2] ?? 0) << 16)
    const code = (packed >> (bitOffset & 7)) & ((1 << bits) - 1)
    bitOffset += bits
    if (code === clear) {
      bits = frame.minCodeSize + 1
      next = end + 1
      previous = -1
      continue
    }
    if (code === end) {
      return written === pixelCount ? indices : null
    }
    if (code > next || (code === next && previous < 0)) {
      return null
    }

    let entry = code
    let count = 0
    if (entry === next) {
      stack[count++] = first
      entry = previous
    }
    while (entry >= clear) {
      stack[count++] = suffix[entry]
      entry = prefix[entry]
    }
    first = entry
    stack[count++] = first
    const writtenThrough = written + count
    if (writtenThrough > pixelCount) {
      return null
    }
    while (sample < samples.length && samples[sample] < writtenThrough) {
      indices[sample] = stack[writtenThrough - 1 - samples[sample]]
      sample += 1
    }
    written = writtenThrough
    if (previous >= 0 && next < prefix.length) {
      prefix[next] = previous
      suffix[next++] = first
      if (next === 1 << bits && bits < 12) {
        bits += 1
      }
    }
    previous = code
  }
  return null
}

function imageRows(frame: GifFrame): Uint16Array | null {
  if (!frame.interlaced) {
    return null
  }
  const rows = new Uint16Array(frame.height)
  let row = 0
  for (const [start, step] of [
    [0, 8],
    [4, 8],
    [2, 4],
    [1, 2]
  ]) {
    for (let y = start; y < frame.height; y += step) {
      rows[y] = row++
    }
  }
  return rows
}

function thumbnailSamples(screen: GifSize, frame: GifFrame, size: GifSize, stride: number) {
  const imageOrder = imageRows(frame)
  const rows: { source: number; output: number }[] = []
  const columns: { source: number; output: number }[] = []
  for (let y = 0; y < size.height; y += 1) {
    const source = Math.floor((y * screen.height) / size.height) - frame.y
    if (source >= 0 && source < frame.height) {
      rows.push({ source: (imageOrder?.[source] ?? source) * frame.width, output: y * stride + 1 })
    }
  }
  for (let x = 0; x < size.width; x += 1) {
    const source = Math.floor((x * screen.width) / size.width) - frame.x
    if (source >= 0 && source < frame.width) {
      columns.push({ source, output: x * 4 })
    }
  }
  rows.sort((a, b) => a.source - b.source)
  const samples = new Uint32Array(rows.length * columns.length)
  const destinations = new Uint32Array(samples.length)
  let index = 0
  for (const row of rows) {
    for (const column of columns) {
      samples[index] = row.source + column.source
      destinations[index++] = row.output + column.output
    }
  }
  return { samples, destinations }
}

function pngChunk(type: string, bytes: Buffer): Buffer {
  const chunk = Buffer.alloc(12 + bytes.length)
  chunk.writeUInt32BE(bytes.length)
  chunk.write(type, 4, 'ascii')
  bytes.copy(chunk, 8)
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4)
  return chunk
}

export async function rasterizeCanvasStaticGif(
  bytes: Buffer,
  maxEdge: number,
  maxSide: number
): Promise<Buffer | null> {
  const gif = parseStaticGif(bytes, maxSide)
  if (!gif) {
    return null
  }
  const { screen, frame, transparent } = gif
  const size = clipboardImageSizeWithinEdge(screen, maxEdge)
  const { width, height } = size
  const stride = 1 + width * 4
  const { samples, destinations } = thumbnailSamples(screen, frame, size, stride)
  const indices = await decodeIndices(frame, samples)
  if (!indices) {
    return null
  }
  const pixels = Buffer.alloc(height * stride)
  for (const [sample, index] of indices.entries()) {
    const color = index * 3
    if (color + 2 < frame.colors.length && index !== transparent) {
      const out = destinations[sample]
      frame.colors.copy(pixels, out, color, color + 3)
      pixels[out + 3] = 255
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', header),
    pngChunk('IDAT', await compress(pixels)),
    pngChunk('IEND', Buffer.alloc(0))
  ])
}
