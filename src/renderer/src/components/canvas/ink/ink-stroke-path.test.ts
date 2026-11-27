import { describe, expect, it } from 'vitest'
import { inkCentreLinePath, inkHitWidth, inkOutlinePath } from './ink-stroke-path'

/** Largest distance from the x axis among the outline's coordinates. */
function halfThickness(path: string): number {
  const numbers = (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)
  return Math.max(...numbers.filter((_, index) => index % 2 === 1).map(Math.abs))
}

const along = (pressure?: number): [number, number][] | [number, number, number][] =>
  pressure === undefined
    ? Array.from({ length: 21 }, (_, i): [number, number] => [i * 10, 0])
    : Array.from({ length: 21 }, (_, i): [number, number, number] => [i * 10, 0, pressure])

describe('inkOutlinePath', () => {
  it('closes one outline about as thick as the stroke width', () => {
    const path = inkOutlinePath(along(0.5), 10)
    expect(path.startsWith('M')).toBe(true)
    expect(path.endsWith('Z')).toBe(true)
    expect(halfThickness(path)).toBeGreaterThan(4)
    expect(halfThickness(path)).toBeLessThan(6)
  })

  it('draws stored pen pressure instead of simulating it', () => {
    expect(halfThickness(inkOutlinePath(along(1), 10))).toBeGreaterThan(7)
    expect(halfThickness(inkOutlinePath(along(0.1), 10))).toBeLessThan(4)
  })

  it('gives a single-point stroke a visible outline', () => {
    expect(inkOutlinePath([[0, 0]], 8)).toMatch(/^M.+Z$/)
  })
})

describe('inkCentreLinePath', () => {
  it('follows the stored points and ignores pressure', () => {
    expect(
      inkCentreLinePath([
        [0, 0, 0.2],
        [10, 20, 0.9],
        [30, 5]
      ])
    ).toBe('M0,0 L10,20 L30,5')
  })

  it('keeps a zero-length segment so a dot can be hit', () => {
    expect(inkCentreLinePath([[3, 4]])).toBe('M3,4 L3,4')
  })
})

describe('inkHitWidth', () => {
  it('is at least 12 screen px at every zoom', () => {
    expect(inkHitWidth(4, 1)).toBe(12)
    expect(inkHitWidth(4, 0.25)).toBe(48)
    expect(inkHitWidth(4, 0.3) * 0.3).toBeGreaterThanOrEqual(12)
  })

  it('never gets narrower than the stroke itself', () => {
    expect(inkHitWidth(4, 4)).toBe(4)
    expect(inkHitWidth(64, 1)).toBe(64)
  })
})
