import { describe, expect, it } from 'vitest'
import { outlineExit, resolveArrow } from './arrow-geometry'

describe('arrow geometry', () => {
  it('leaves rect, ellipse and diamond outlines with a four-unit gap', () => {
    const box = { x: 0, y: 0, w: 100, h: 100 }
    expect(outlineExit(box, { x: 200, y: 50 })).toEqual({ x: 104, y: 50 })
    expect(outlineExit({ ...box, shape: 'ellipse' }, { x: 200, y: 50 })).toEqual({ x: 104, y: 50 })
    expect(outlineExit({ ...box, shape: 'diamond' }, { x: 200, y: 200 }).x).toBeCloseTo(77.828427)
    expect(outlineExit({ ...box, shape: 'ellipse' }, { x: 200, y: 200 }).x).toBeCloseTo(88.183766)
    expect(outlineExit(box, { x: 200, y: 200 }).x).toBeCloseTo(102.828427)
  })

  it('resolves bound ends toward each other and preserves a free end', () => {
    const boxes = new Map([
      ['a', { x: 0, y: 0, w: 100, h: 100 }],
      ['b', { x: 200, y: 0, w: 100, h: 100 }]
    ])
    expect(resolveArrow({ itemId: 'a' }, { itemId: 'b' }, boxes)).toEqual({
      from: { x: 104, y: 50 },
      to: { x: 196, y: 50 },
      dangling: false
    })
    expect(resolveArrow({ x: -20, y: 50 }, { itemId: 'a' }, boxes)).toEqual({
      from: { x: -20, y: 50 },
      to: { x: -4, y: 50 },
      dangling: false
    })
  })

  it('keeps coincident and overlapping centres finite', () => {
    const boxes = new Map([
      ['a', { x: 0, y: 0, w: 100, h: 100 }],
      ['b', { x: 25, y: 25, w: 50, h: 50 }]
    ])
    expect(resolveArrow({ itemId: 'a' }, { itemId: 'b' }, boxes)).toEqual({
      from: { x: 104, y: 50 },
      to: { x: 21, y: 50 },
      dangling: false
    })
  })

  it('shows one dangling end as a short stub and hides two dangling ends', () => {
    const boxes = new Map<string, { x: number; y: number; w: number; h: number }>()
    expect(resolveArrow({ x: 10, y: 20 }, { itemId: 'gone' }, boxes)).toEqual({
      from: { x: 10, y: 20 },
      to: { x: 42, y: 20 },
      dangling: true
    })
    expect(resolveArrow({ itemId: 'gone' }, { itemId: 'also-gone' }, boxes)).toBeNull()
  })
})
