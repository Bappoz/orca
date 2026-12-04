import type { CanvasInkPoint, CanvasItem } from './canvas-model'
import type { CanvasItemDraft } from './canvas-ops'
import { normalizeInkGeometry } from './canvas-ink-geometry'

export type CanvasPlacementItem = Pick<CanvasItem, 'kind' | 'x' | 'y' | 'w' | 'h'>

const PLACEMENT_GAP = 40

const DEFAULT_SIZE: Record<CanvasItemDraft['kind'], { w: number; h: number }> = {
  ink: { w: 1, h: 1 },
  note: { w: 240, h: 160 },
  text: { w: 200, h: 40 },
  shape: { w: 160, h: 100 },
  frame: { w: 640, h: 400 },
  arrow: { w: 0, h: 0 },
  comment: { w: 32, h: 32 },
  pane: { w: 480, h: 320 },
  bot: { w: 256, h: 176 },
  file: { w: 240, h: 168 },
  browser: { w: 432, h: 320 }
}

export function canvasCreateGeometry(
  draft: CanvasItemDraft,
  items: ReadonlyMap<string | symbol, CanvasPlacementItem>
): Pick<CanvasItem, 'x' | 'y' | 'w' | 'h' | 'frameId'> & { points?: CanvasInkPoint[] } {
  if (draft.kind === 'arrow') {
    return { x: 0, y: 0, ...DEFAULT_SIZE.arrow, frameId: draft.frameId ?? null }
  }
  const frameId = draft.frameId ?? null
  if (draft.kind === 'ink') {
    return { ...normalizeInkGeometry(draft), frameId }
  }
  const target = draft.kind === 'comment' && draft.attachedTo ? items.get(draft.attachedTo) : null
  return {
    w: draft.w ?? DEFAULT_SIZE[draft.kind].w,
    h: draft.h ?? DEFAULT_SIZE[draft.kind].h,
    ...(target
      ? { x: draft.x ?? target.x + target.w, y: draft.y ?? target.y }
      : nextPosition(items.values(), draft.x, draft.y)),
    frameId: target ? null : frameId
  }
}

/** Right of everything already on the board, top-aligned with it; the origin on an empty board. */
function nextPosition(
  items: Iterable<CanvasPlacementItem>,
  x: number | undefined,
  y: number | undefined
): { x: number; y: number } {
  if (x !== undefined && y !== undefined) {
    return { x, y }
  }
  let right = -Infinity
  let top = Infinity
  for (const item of items) {
    if (item.kind !== 'arrow') {
      right = Math.max(right, item.x + item.w)
      top = Math.min(top, item.y)
    }
  }
  const empty = right === -Infinity
  return {
    x: x ?? (empty ? 0 : right + PLACEMENT_GAP),
    y: y ?? (empty ? 0 : top)
  }
}
