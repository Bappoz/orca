import { describe, expect, it } from 'vitest'
import { parseCanvasAnchor, resolveCanvasBoardId } from './canvas-board-resolution'

describe('canvas board resolution', () => {
  it('resolves the board from flag, then env, else refuses with a hint', () => {
    expect(
      resolveCanvasBoardId(new Map([['board', 'cb_f']]), { ORCA_CANVAS_BOARD_ID: 'cb_e' })
    ).toBe('cb_f')
    expect(resolveCanvasBoardId(new Map(), { ORCA_CANVAS_BOARD_ID: 'cb_e' })).toBe('cb_e')
    expect(() => resolveCanvasBoardId(new Map(), {})).toThrow(/orca canvas boards/)
  })

  it('parses anchors', () => {
    expect(parseCanvasAnchor('ci_9')).toEqual({ itemId: 'ci_9' })
    expect(parseCanvasAnchor('120,-40')).toEqual({ x: 120, y: -40 })
    expect(() => parseCanvasAnchor('nowhere')).toThrow()
    expect(() => parseCanvasAnchor('1,2,3')).toThrow()
  })
})
