import { describe, expect, it } from 'vitest'
import type { CanvasInkPoint } from '../../../../../shared/canvas/canvas-model'
import { InkPreviewChunks } from './ink-preview-chunks'

// RC10b m4: a 20000-point draft exceeded a frame budget by rebuilding the whole outline.
describe('ink preview work contract', () => {
  it('keeps completed prefixes stable and admits at most 385 fresh points for the next frame', () => {
    const points = Array.from({ length: 19968 }, (_, x): CanvasInkPoint => [x, 0])
    const preview = new InkPreviewChunks()
    const before = new Set(preview.update(points))
    points.push([19968, 0])
    const after = preview.update(points)
    expect(after.filter((chunk) => !before.has(chunk)).flat().length).toBeLessThanOrEqual(385)
    expect(after[0][0]).toEqual([0, 0])
    expect(after.at(-1)?.at(-1)).toEqual([19968, 0])
    const decimated = preview.update(points.filter((_point, index) => index % 2 === 0))
    expect(decimated[0][0]).toEqual([0, 0])
    expect(decimated.at(-1)?.at(-1)).toEqual([19968, 0])
  })
})
