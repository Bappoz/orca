import type { XYPosition } from '@xyflow/react'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import type { CanvasOp } from '../../../../../shared/canvas/canvas-ops'

type Frame = Extract<CanvasItem, { kind: 'frame' }>
type Rect = { x: number; y: number; w: number; h: number }

/** The smallest board frame containing the point. Run frames are derived nodes, never items, so
 *  they can never be returned. `excluded` frames (a dragged frame and its descendants) are skipped. */
export function containingFrameId(
  items: readonly CanvasItem[],
  point: XYPosition,
  excluded?: ReadonlySet<string>
): string | undefined {
  let smallest: Frame | undefined
  for (const item of items) {
    if (
      item.kind === 'frame' &&
      !excluded?.has(item.id) &&
      point.x >= item.x &&
      point.x <= item.x + item.w &&
      point.y >= item.y &&
      point.y <= item.y + item.h &&
      (!smallest || item.w * item.h < smallest.w * smallest.h)
    ) {
      smallest = item
    }
  }
  return smallest?.id
}

type Move = { id: string; rev: number; position: XYPosition; w?: number; h?: number }

/** Parent and children indexes of the frame graph, built once per drop. Only frames can be
 *  parents; any item kind may be a child. */
function indexFrames(items: readonly CanvasItem[]): {
  parents: Map<string, string | null>
  children: Map<string, string[]>
} {
  const frameIds = new Set(items.flatMap((item) => (item.kind === 'frame' ? [item.id] : [])))
  const parents = new Map<string, string | null>()
  const children = new Map<string, string[]>()
  for (const item of items) {
    const parent = item.frameId && frameIds.has(item.frameId) ? item.frameId : null
    parents.set(item.id, parent)
    if (parent) {
      children.set(parent, [...(children.get(parent) ?? []), item.id])
    }
  }
  return { parents, children }
}

function descendantIds(root: string, children: ReadonlyMap<string, string[]>): Set<string> {
  const seen = new Set([root])
  const stack = [root]
  for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
    for (const child of children.get(id) ?? []) {
      if (!seen.has(child)) {
        seen.add(child)
        stack.push(child)
      }
    }
  }
  return seen
}

function reaches(
  start: string | null,
  target: string,
  parents: ReadonlyMap<string, string | null>
): boolean {
  const seen = new Set<string>()
  for (let id = start; id !== null && !seen.has(id); id = parents.get(id) ?? null) {
    if (id === target) {
      return true
    }
    seen.add(id)
  }
  return false
}

/** Updates for a finished drag of whiteboard items, from the board snapshot the gesture started on.
 *  Each move carries the revision of the dragged node. Every item in a dragged frame's subtree,
 *  whatever its kind, shifts with it as one update per item, except those in `alreadyUpdated`
 *  (the live path moves them). A dragged item joins the smallest frame containing its centre (or
 *  none); a frame never joins itself, its descendants, or a frame that would close a loop once the
 *  whole batch is applied. */
export function whiteboardDragOps(
  moves: readonly Move[],
  items: readonly CanvasItem[],
  alreadyUpdated: ReadonlySet<string> = new Set()
): CanvasOp[] {
  if (moves.length === 0) {
    return []
  }
  const byId = new Map(items.map((item) => [item.id, item]))
  const { parents, children } = indexFrames(items)
  const moved = new Map(moves.flatMap((move) => (byId.has(move.id) ? [[move.id, move]] : [])))

  const delta = new Map<string, XYPosition>()
  const shifted = new Set<string>()
  for (const move of moved.values()) {
    const item = byId.get(move.id)
    if (item) {
      delta.set(move.id, { x: move.position.x - item.x, y: move.position.y - item.y })
    }
  }
  const visited = new Set<string>()
  const visit = (id: string, inherited: XYPosition | null): void => {
    if (visited.has(id)) {
      return
    }
    visited.add(id)
    const own = delta.get(id)
    const current = own ?? inherited
    if (!own && inherited && !alreadyUpdated.has(id)) {
      delta.set(id, inherited)
      shifted.add(id)
    }
    for (const child of children.get(id) ?? []) {
      visit(child, current)
    }
  }
  for (const id of moved.keys()) {
    if (byId.get(id)?.kind === 'frame') {
      visit(id, null)
    }
  }

  const rectOf = (item: CanvasItem): Rect => {
    const shift = delta.get(item.id)
    return shift ? { ...item, x: item.x + shift.x, y: item.y + shift.y } : item
  }
  const frames = items.flatMap((item) =>
    item.kind === 'frame' ? [{ ...item, ...rectOf(item) }] : []
  )

  const parentNow = new Map(parents)
  const proposed = new Map<string, string | null>()
  for (const item of items) {
    const move = moved.get(item.id)
    if (!move) {
      continue
    }
    const rect = rectOf(item)
    const excluded = item.kind === 'frame' ? descendantIds(item.id, children) : new Set([item.id])
    const choice =
      containingFrameId(
        frames,
        { x: rect.x + (move.w ?? rect.w) / 2, y: rect.y + (move.h ?? rect.h) / 2 },
        excluded
      ) ?? null
    const safe = choice === null || !reaches(choice, item.id, parentNow)
    const parent = safe ? choice : (parents.get(item.id) ?? null)
    parentNow.set(item.id, parent)
    proposed.set(item.id, parent)
  }

  const ops: CanvasOp[] = []
  for (const item of items) {
    const move = moved.get(item.id)
    if (!move) {
      continue
    }
    const rect = rectOf(item)
    const parent = proposed.get(item.id) ?? null
    ops.push({
      op: 'update',
      id: item.id,
      expectedRev: move.rev,
      patch: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        ...(parent === (item.frameId ?? null) ? {} : { frameId: parent })
      }
    })
  }
  for (const item of items) {
    if (shifted.has(item.id)) {
      const rect = rectOf(item)
      ops.push({
        op: 'update',
        id: item.id,
        expectedRev: item.rev,
        patch: { x: Math.round(rect.x), y: Math.round(rect.y) }
      })
    }
  }
  return ops
}
