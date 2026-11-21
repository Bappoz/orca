import { describe, expect, it } from 'vitest'
import { CANVAS_COMPACT_ZOOM, isCompactZoom } from './semantic-zoom'

describe('semantic zoom', () => {
  it('collapses cards below 40 %', () => {
    expect(CANVAS_COMPACT_ZOOM).toBe(0.4)
    expect(isCompactZoom(0.39)).toBe(true)
    expect(isCompactZoom(0.4)).toBe(false)
  })
})
