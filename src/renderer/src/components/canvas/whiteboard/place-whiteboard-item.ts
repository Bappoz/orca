import type { XYPosition } from '@xyflow/react'
import type {
  CANVAS_SHAPES,
  CanvasColor,
  CanvasItem
} from '../../../../../shared/canvas/canvas-model'
import type { CanvasItemDraft, CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import type { CanvasTool } from '../state/canvas-tools'
import { containingFrameId } from './frame-membership'

export type CanvasShapeVariant = (typeof CANVAS_SHAPES)[number]

export function whiteboardCreateOp(
  tool: CanvasTool,
  point: XYPosition,
  shapeVariant: CanvasShapeVariant,
  items: readonly CanvasItem[],
  noteColor?: CanvasColor
): Extract<CanvasOp, { op: 'create' }> | null {
  let item: CanvasItemDraft
  switch (tool) {
    case 'note':
      item = {
        kind: 'note',
        markdown: '',
        ...(noteColor && noteColor !== 'default' ? { color: noteColor } : {})
      }
      break
    case 'text':
      item = { kind: 'text', text: '' }
      break
    case 'shape':
      item = { kind: 'shape', shape: shapeVariant }
      break
    case 'frame':
      item = { kind: 'frame', title: '' }
      break
    case 'select':
    case 'hand':
    case 'pen':
    case 'eraser':
    case 'arrow':
    case 'comment':
      return null
  }
  const frameId = containingFrameId(items, point)
  return { op: 'create', item: { ...item, ...point, ...(frameId ? { frameId } : {}) } }
}
