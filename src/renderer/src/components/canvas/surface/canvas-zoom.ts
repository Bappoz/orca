import type { CanvasTool } from '../state/canvas-tools'

export const CANVAS_ZOOM = { min: 0.1, max: 4 } as const

export function formatZoomPercent(zoom: number): string {
  return `${Math.round(zoom * 100)}%`
}

/** Hand pans with every button; other tools keep left-drag for box selection and pan with middle/right. */
export function panModeForTool(tool: CanvasTool): {
  panOnDrag: boolean | number[]
  selectionOnDrag: boolean
} {
  return tool === 'hand'
    ? { panOnDrag: true, selectionOnDrag: false }
    : { panOnDrag: [1, 2], selectionOnDrag: tool !== 'pen' && tool !== 'eraser' }
}
