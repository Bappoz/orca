import { translate } from '@/i18n/i18n'
import type { CanvasColor, CanvasItem } from '../../../../../shared/canvas/canvas-model'
import type { CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import { applyUserOps } from '../undo/apply-user-ops'
import { reportCanvasFailure } from '../state/canvas-store'

export type ZOrderAction = 'front' | 'forward' | 'backward' | 'back'

type PatchOp = Extract<CanvasOp, { op: 'update' }>

function update(item: CanvasItem, patch: PatchOp['patch']): PatchOp {
  return { op: 'update', id: item.id, expectedRev: item.rev, patch }
}

export function isWhiteboardItem(item: CanvasItem): boolean {
  switch (item.kind) {
    case 'note':
    case 'text':
    case 'shape':
    case 'frame':
    case 'ink':
    case 'arrow':
    case 'file':
    case 'browser':
      return true
    case 'comment':
    case 'pane':
    case 'bot':
      return false
  }
}

export function hasColor(item: CanvasItem): boolean {
  return (
    item.kind !== 'ink' &&
    item.kind !== 'arrow' &&
    item.kind !== 'file' &&
    item.kind !== 'browser' &&
    isWhiteboardItem(item)
  )
}

export function hasStroke(
  item: CanvasItem
): item is Extract<CanvasItem, { kind: 'shape' | 'frame' | 'ink' | 'arrow' }> {
  return (
    item.kind === 'shape' || item.kind === 'frame' || item.kind === 'ink' || item.kind === 'arrow'
  )
}

const editable = (items: readonly CanvasItem[], applies: (item: CanvasItem) => boolean) =>
  items.filter((item) => applies(item) && item.locked !== true)

export function colorOps(items: readonly CanvasItem[], color: CanvasColor): CanvasOp[] {
  return editable(items, hasColor).map((item) => update(item, { color }))
}

export function strokeOps(items: readonly CanvasItem[], stroke: CanvasColor): CanvasOp[] {
  return editable(items, hasStroke).map((item) => update(item, { stroke }))
}

export function strokeWidthOps(items: readonly CanvasItem[], strokeWidth: number): CanvasOp[] {
  return editable(items, (item) => item.kind === 'ink' || item.kind === 'arrow').map((item) =>
    update(item, { strokeWidth })
  )
}

export function headOps(
  items: readonly CanvasItem[],
  key: 'startHead' | 'endHead',
  head: 'none' | 'arrow'
): CanvasOp[] {
  return editable(items, (item) => item.kind === 'arrow').map((item) =>
    update(item, { [key]: head })
  )
}

const FONT_SIZE_MIN = 8
const FONT_SIZE_MAX = 96

export function fontSizeStepOps(items: readonly CanvasItem[], delta: number): CanvasOp[] {
  const ops: CanvasOp[] = []
  for (const item of editable(items, (candidate) => candidate.kind === 'text')) {
    if (item.kind === 'text') {
      const fontSize = Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, item.fontSize + delta))
      ops.push(update(item, { fontSize }))
    }
  }
  return ops
}

/** The one control a locked item still answers to: all locked → unlock, otherwise lock all. */
export function lockOps(items: readonly CanvasItem[]): CanvasOp[] {
  const targets = items.filter(isWhiteboardItem)
  const locked = !targets.every((item) => item.locked === true)
  return targets.map((item) => update(item, { locked }))
}

/** Z is a plain number on the item. Front/back move the selection past every other item and keep
 *  its internal order; forward/backward hop one other item. Items already at the end are left. */
export function orderOps(
  items: readonly CanvasItem[],
  board: readonly CanvasItem[],
  action: ZOrderAction
): CanvasOp[] {
  const moving = editable(items, isWhiteboardItem).sort((a, b) => a.z - b.z)
  const movingIds = new Set(moving.map((item) => item.id))
  const others = board.filter((item) => !movingIds.has(item.id)).map((item) => item.z)
  const sorted = [...new Set(others)].sort((a, b) => a - b)
  if (sorted.length === 0) {
    return []
  }
  if (action === 'front' || action === 'back') {
    const edge = action === 'front' ? sorted.at(-1) : sorted.at(0)
    if (edge === undefined) {
      return []
    }
    const atEnd = moving.every((item) => (action === 'front' ? item.z > edge : item.z < edge))
    if (atEnd) {
      return []
    }
    const ops: CanvasOp[] = []
    moving.forEach((item, index) => {
      const z = action === 'front' ? edge + 1 + index : edge - moving.length + index
      ops.push(update(item, { z }))
    })
    return ops
  }
  const forward = action === 'forward'
  const anchor = forward ? moving.at(-1)?.z : moving.at(0)?.z
  if (anchor === undefined) {
    return []
  }
  const ahead = forward
    ? sorted.filter((z) => z > anchor)
    : sorted.filter((z) => z < anchor).toReversed()
  const [first, second] = ahead
  if (first === undefined) {
    return []
  }
  // The group hops past one other item as a block: distinct values, same relative order.
  const count = moving.length
  return moving.map((item, index) => {
    if (forward) {
      const z =
        second === undefined
          ? first + index + 1
          : first + ((second - first) * (index + 1)) / (count + 1)
      return update(item, { z })
    }
    const z =
      second === undefined
        ? first - count + index
        : second + ((first - second) * (index + 1)) / (count + 1)
    return update(item, { z })
  })
}

/** Every properties-bar write goes through here: one batch, failures toasted. */
export async function applyPropertyOps(boardId: string, ops: CanvasOp[]): Promise<void> {
  if (ops.length === 0) {
    return
  }
  await applyUserOps(boardId, ops).catch((error: unknown) =>
    reportCanvasFailure(
      error,
      translate('canvas.properties.saveFailed', 'Could not update the item')
    )
  )
}
