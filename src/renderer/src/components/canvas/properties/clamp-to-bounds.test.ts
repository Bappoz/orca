import { describe, expect, it } from 'vitest'
import { availableBarWidth, placeBar } from './clamp-to-bounds'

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
  placeBar({ bounds, avoid: palette, selection, size, margin: 8, gap: 12 })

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
        avoid: null,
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
        avoid: null,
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
        avoid: palette,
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
})
