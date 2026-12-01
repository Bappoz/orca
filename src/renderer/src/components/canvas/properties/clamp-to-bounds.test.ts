import { describe, expect, it } from 'vitest'
import { availableBarHeight, availableBarWidth, placeBar } from './clamp-to-bounds'

const bounds = { left: 0, top: 0, right: 1000, bottom: 600 }
const palette = { left: 300, top: 8, right: 700, bottom: 48 }
const size = { width: 400, height: 40 }
const selectionAt = (left: number, top: number) => ({
  left,
  top,
  right: left + 200,
  bottom: top + 100
})
const place = (selection: ReturnType<typeof selectionAt>) =>
  placeBar({ bounds, avoid: [palette], selection, size, margin: 8, gap: 12 })

describe('placeBar', () => {
  it('keeps the bar above the selection when it fits outside the palette', () => {
    // Natural: centred above, left 200, top 248.
    expect(place(selectionAt(300, 300))).toEqual({ x: 0, y: 0 })
  })

  it('flips below the selection when above would sit under the palette', () => {
    // Natural top 52-12-40 = 0 would overlap the palette (top 8..48 at x 300..700).
    expect(place(selectionAt(300, 60))).toEqual({ x: 0, y: 160 + 12 - (60 - 12 - 40) })
  })

  it('flips when above leaves the canvas, even left of the palette', () => {
    expect(place(selectionAt(0, 20))).toEqual({ x: 108, y: 20 + 100 + 12 - (20 - 12 - 40) })
  })

  it('pulls the bar back inside at the right edge without flipping', () => {
    // Natural left 800+100-200 = 700, right 1100 → shifted by -108.
    expect(place(selectionAt(800, 300))).toEqual({ x: -108, y: 0 })
  })

  it('works without a palette rect', () => {
    expect(
      placeBar({
        bounds,
        avoid: [],
        selection: selectionAt(300, 60),
        size,
        margin: 8,
        gap: 12
      })
    ).toEqual({ x: 0, y: 0 })
  })

  it('fits a 675px toolbar into a 500px canvas', () => {
    const narrow = { left: 0, top: 0, right: 500, bottom: 600 }
    expect(availableBarWidth(narrow, 8)).toBe(484)
    // Wrapped to 484x76. Natural left 150+100-242 = 8, top 300-12-76 = 212.
    expect(
      placeBar({
        bounds: narrow,
        avoid: [],
        selection: selectionAt(150, 300),
        size: { width: 484, height: 76 },
        margin: 8,
        gap: 12
      })
    ).toEqual({ x: 0, y: 0 })
  })

  it('drops under the palette when neither side of the selection clears it', () => {
    // Natural (300,-52); below the selection would be top 36, still under the palette (to 56).
    expect(place({ left: 400, top: 0, right: 600, bottom: 24 })).toEqual({ x: 0, y: 108 })
  })

  it('goes beside the palette when there is no room under it', () => {
    // 100px tall canvas: under the palette (56..96) crosses 92; left of it (to 292) fits.
    expect(
      placeBar({
        bounds: { left: 0, top: 0, right: 1000, bottom: 100 },
        avoid: [palette],
        selection: { left: 400, top: 0, right: 600, bottom: 24 },
        size: { width: 200, height: 40 },
        margin: 8,
        gap: 12
      })
    ).toEqual({ x: -308, y: 88 })
  })

  it('keeps the bar inside the bottom edge when the selection is below the canvas', () => {
    // Natural top 650-12-40 = 598; the lowest allowed top is 552 (bottom 592).
    expect(place({ left: 400, top: 650, right: 600, bottom: 750 })).toEqual({ x: 0, y: -46 })
  })

  // Rectangles measured on a 720x400 canvas, where the bar below the selection hid under zoom.
  it.each([
    { name: '320px tall node', top: 136, bottom: 456, y: 59 },
    { name: '250px tall node', top: 176, bottom: 426, y: 19 },
    { name: '260px tall node', top: 146, bottom: 406, y: 49 }
  ])('clears both the palette and the zoom panel: $name', ({ top, bottom, y }) => {
    // Under the palette's margin: top 133 + 8 = 141.
    expect(
      placeBar({
        bounds: { left: 280, top: 76, right: 1000, bottom: 476 },
        avoid: [
          { left: 339, top: 91, right: 941, bottom: 133 },
          { left: 853, top: 431, right: 985, bottom: 461 }
        ],
        selection: { left: 540, top, right: 740, bottom },
        size: { width: 675, height: 42 },
        margin: 8,
        gap: 12
      })
    ).toEqual({ x: 0, y })
  })

  it('sits on top of a bottom panel when no other spot is free', () => {
    // Natural left 0 clamps to 8; the panel's margin starts at 552 - 8 = 544.
    expect(
      placeBar({
        bounds: { left: 0, top: 0, right: 420, bottom: 600 },
        avoid: [{ left: 280, top: 552, right: 412, bottom: 592 }],
        selection: { left: 100, top: 20, right: 300, bottom: 590 },
        size: { width: 400, height: 40 },
        margin: 8,
        gap: 12
      })
    ).toEqual({ x: 8, y: 504 - (20 - 12 - 40) })
  })

  it('limits the bar height to the canvas minus its margins', () => {
    expect(availableBarHeight({ left: 0, top: 76, right: 500, bottom: 166 }, 8)).toBe(74)
  })
})

describe('placeBar with several keep-outs', () => {
  type Box = { left: number; top: number; right: number; bottom: number }
  const box = ([left, top, right, bottom]: number[]): Box => ({ left, top, right, bottom })
  const placedArea = (input: Parameters<typeof placeBar>[0]): Box => {
    const { selection, size, gap } = input
    const shift = placeBar(input)
    const left = (selection.left + selection.right) / 2 - size.width / 2 + shift.x
    const top = selection.top - gap - size.height + shift.y
    return { left, top, right: left + size.width, bottom: top + size.height }
  }
  const covers = (a: Box, b: Box): boolean =>
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  const inside = (a: Box, outer: Box, margin: number): boolean =>
    a.left >= outer.left + margin &&
    a.right <= outer.right - margin &&
    a.top >= outer.top + margin &&
    a.bottom <= outer.bottom - margin

  it('combines the edge of one panel with the edge of another', () => {
    const avoid = [box([59, 15, 661, 57]), box([573, 80, 705, 110])]
    const area = placedArea({
      bounds: box([0, 0, 720, 125]),
      avoid,
      selection: box([500, 15, 600, 48]),
      size: { width: 430, height: 42 },
      margin: 8,
      gap: 12
    })
    expect(avoid.filter((panel) => covers(area, panel))).toEqual([])
    expect(inside(area, box([0, 0, 720, 125]), 8)).toBe(true)
  })

  it('overlaps no panel whenever a coarse grid finds a free spot', () => {
    let seed = 7
    const random = (max: number): number => {
      seed = (seed * 48271) % 2147483647
      return seed % max
    }
    const bounds = box([0, 0, 480, 200])
    const margin = 8
    let solvable = 0
    for (let scene = 0; scene < 400; scene++) {
      const panel = (): Box => {
        const left = random(380)
        const top = random(170)
        return box([left, top, left + 60 + random(300), top + 24 + random(60)])
      }
      const avoid = [panel(), panel(), panel()]
      const size = { width: 120 + random(240), height: 30 + random(50) }
      const left = random(380)
      const top = random(150)
      const selection = box([left, top, left + 100, top + 40])
      const clear = (area: Box): boolean =>
        avoid.every(
          (k) =>
            !covers(
              area,
              box([k.left - margin, k.top - margin, k.right + margin, k.bottom + margin])
            )
        )
      let found = false
      for (let x = margin; x + size.width <= bounds.right - margin && !found; x += 4) {
        for (let y = margin; y + size.height <= bounds.bottom - margin && !found; y += 4) {
          found = clear(box([x, y, x + size.width, y + size.height]))
        }
      }
      if (!found) {
        continue
      }
      solvable++
      const area = placedArea({ bounds, avoid, selection, size, margin, gap: 12 })
      expect(clear(area) && inside(area, bounds, margin), `scene ${scene}`).toBe(true)
    }
    expect(solvable).toBeGreaterThan(50)
  })
})
