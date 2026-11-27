import { describe, expect, it } from 'vitest'
import { CANVAS_ZOOM, formatZoomPercent, panModeForTool } from './canvas-zoom'

describe('canvas zoom', () => {
  it('formats zoom as a rounded percentage', () => {
    expect(formatZoomPercent(1)).toBe('100%')
    expect(formatZoomPercent(0.333)).toBe('33%')
    expect(formatZoomPercent(CANVAS_ZOOM.max)).toBe('400%')
  })

  it('pans with any button under the hand tool and keeps left-drag for selection otherwise', () => {
    expect(panModeForTool('hand')).toEqual({ panOnDrag: true, selectionOnDrag: false })
    expect(panModeForTool('select')).toEqual({ panOnDrag: [1, 2], selectionOnDrag: true })
    expect(panModeForTool('note')).toEqual({ panOnDrag: [1, 2], selectionOnDrag: true })
    expect(panModeForTool('eraser')).toEqual({ panOnDrag: [1, 2], selectionOnDrag: false })
  })
})
