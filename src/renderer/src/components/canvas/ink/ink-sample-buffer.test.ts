import { describe, expect, it } from 'vitest'
import { InkSampleBuffer } from './ink-sample-buffer'

describe('ink sample buffer', () => {
  it('filters nearby screen samples, retains the release endpoint and stores pressure only for pen', () => {
    const mouse = new InkSampleBuffer(false)
    const pen = new InkSampleBuffer(true)
    for (const buffer of [mouse, pen]) {
      buffer.add({ clientX: 0, clientY: 0, pressure: 0.25 }, { x: 10, y: 20 })
      buffer.add({ clientX: 0.2, clientY: 0, pressure: 0.5 }, { x: 10.1, y: 20 })
      buffer.add({ clientX: 0.3, clientY: 0, pressure: 0.75 }, { x: 10.15, y: 20 }, true)
    }
    expect(mouse.points).toEqual([
      [10, 20],
      [10.15, 20]
    ])
    expect(pen.points).toEqual([
      [10, 20, 0.25],
      [10.15, 20, 0.75]
    ])
  })

  it('bounds raw storage while preserving the beginning and latest sample', () => {
    const buffer = new InkSampleBuffer(false)
    for (let x = 0; x <= 25000; x++) {
      buffer.add({ clientX: x, clientY: 0, pressure: 0 }, { x, y: 0 })
    }
    expect(buffer.points.length).toBeLessThanOrEqual(20000)
    expect(buffer.points[0]).toEqual([0, 0])
    expect(buffer.points.at(-1)).toEqual([25000, 0])
  })
})
