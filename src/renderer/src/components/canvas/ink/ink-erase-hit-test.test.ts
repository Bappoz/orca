import { describe, expect, it } from 'vitest'
import { makeInk } from './ink-item.test-fixture'
import { inkStrokeHit } from './ink-erase-hit-test'

const line = makeInk('line', {
  x: 100,
  y: 200,
  w: 1000,
  points: [
    [0, 0],
    [1000, 0]
  ],
  strokeWidth: 2
})

describe('inkStrokeHit', () => {
  it('hits a path crossing a segment between two far-apart points', () => {
    expect(inkStrokeHit(line, { x: 600, y: 100 }, { x: 600, y: 300 }, 1)).toBe(true)
  })

  it('keeps the eraser radius the same on screen at every zoom', () => {
    // 20 board units above the line: 5 screen px at zoom 0.25, 80 screen px at zoom 4.
    const point = { x: 600, y: 180 }
    expect(inkStrokeHit(line, point, point, 0.25)).toBe(true)
    expect(inkStrokeHit(line, point, point, 4)).toBe(false)
  })

  it('adds half the stroke width to the radius', () => {
    const point = { x: 600, y: 180 }
    expect(inkStrokeHit({ ...line, strokeWidth: 30 }, point, point, 1)).toBe(true)
    expect(inkStrokeHit(line, point, point, 1)).toBe(false)
  })

  it('hits a dot within reach only', () => {
    const dot = makeInk('dot', { x: 50, y: 50, w: 1, points: [[0, 0]], strokeWidth: 4 })
    expect(inkStrokeHit(dot, { x: 40, y: 59 }, { x: 60, y: 59 }, 1)).toBe(true)
    expect(inkStrokeHit(dot, { x: 40, y: 61 }, { x: 60, y: 61 }, 1)).toBe(false)
  })

  it('misses a path that only enters the empty bounding box', () => {
    const corner = makeInk('corner', {
      w: 100,
      h: 100,
      points: [
        [0, 0],
        [100, 0],
        [100, 100]
      ]
    })
    expect(inkStrokeHit(corner, { x: 10, y: 60 }, { x: 60, y: 90 }, 1)).toBe(false)
  })
})
