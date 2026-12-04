import { inflateSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { rasterizeCanvasStaticGif } from './canvas-static-gif'

const header = Buffer.from('47494638396101000100800000185885000000', 'hex')
const frame = Buffer.from('2c0000000001000100000202440100', 'hex')
const trailer = Buffer.from([0x3b])

it('converts a bounded static GIF to a PNG scanline and refuses a second frame', async () => {
  const png = await rasterizeCanvasStaticGif(Buffer.concat([header, frame, trailer]), 320, 8192)
  expect(png?.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  if (!png) {
    throw new Error('Expected the GIF to render.')
  }
  const compressed = png.subarray(41, 41 + png.readUInt32BE(33))
  expect([...inflateSync(compressed)]).toEqual([0, 24, 88, 133, 255])
  await expect(
    rasterizeCanvasStaticGif(Buffer.concat([header, frame, frame, trailer]), 320, 8192)
  ).resolves.toBeNull()
  await expect(
    rasterizeCanvasStaticGif(Buffer.concat([header, frame, trailer]).subarray(0, -2), 320, 8192)
  ).resolves.toBeNull()
})
