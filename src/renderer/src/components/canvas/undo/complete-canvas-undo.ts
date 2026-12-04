import type { CanvasApplyReceipt } from '../../../../../shared/canvas/canvas-ops'
import { isBrowserPinDetach } from '../../../../../shared/canvas/canvas-browser-source'
import { CANVAS_INITIAL_ITEM_REV } from '../../../../../shared/canvas/canvas-model'
import { rememberCanvasCreates, wasCreatedInCanvasWindow } from '../state/canvas-created-items'
import { canvasUndoHistory } from './canvas-undo-history'
import { aliasKey, resolveGuard, type Pending, type Completion } from './invert-canvas-ops'

function complete(pending: Pending, receipt: CanvasApplyReceipt): Completion {
  const opposite = pending.direction === 'undo' ? 'redo' : 'undo'
  const guards = (opposite === 'undo' ? pending.step.undoGuards : pending.step.redoGuards) ?? []
  const nextGuards = guards.map((guard) => ({ ...guard }))
  const aliases = new Map<string, { id: string; rev: number }>()
  const existing = new Set(pending.board.items.map((item) => item.id))
  const created = receipt.upserted.filter(
    (item, index, all) =>
      !existing.has(item.id) && all.findIndex((entry) => entry.id === item.id) === index
  )
  const targets = pending.step[opposite].toReversed().filter((op) => op.op === 'delete')
  let createIndex = 0
  let failed = false
  for (const op of pending.ops) {
    if (op.op !== 'create') {
      continue
    }
    const item = created[createIndex]
    const target = targets[createIndex++]
    const guard = target && nextGuards.find((entry) => entry.id === target.id)
    if (!item || !guard || guard.rev === null) {
      failed = true
      continue
    }
    const old = resolveGuard(guard, pending.aliases)
    const boardId = pending.board.id
    if (wasCreatedInCanvasWindow(boardId, old.id)) {
      rememberCanvasCreates(boardId, [item])
    }
    const edited = old.rev !== null && old.rev > CANVAS_INITIAL_ITEM_REV
    canvasUndoHistory.replaceRetryId(boardId, old.id, item.id, edited)
    aliases.set(aliasKey(old.id, old.rev), { id: item.id, rev: item.rev })
    aliases.set(aliasKey(guard.id, null), { id: item.id, rev: item.rev })
    guard.itemId = item.id
    guard.rev = item.rev
  }
  for (const [index, op] of pending.ops.entries()) {
    switch (op.op) {
      case 'create':
      case 'pin':
        break
      case 'update': {
        if (isBrowserPinDetach(op.patch)) {
          break
        }
        const item = receipt.upserted.find((entry) => entry.id === op.id)
        const original = pending.step[pending.direction][pending.originalIndices?.[index] ?? index]
        const guard =
          original && (original.op === 'update' || original.op === 'delete')
            ? nextGuards.find((entry) => entry.id === original.id)
            : undefined
        if (!item || !guard || guard.rev === null) {
          failed = true
          break
        }
        const old = resolveGuard(guard, pending.aliases)
        aliases.set(aliasKey(old.id, old.rev), { id: item.id, rev: item.rev })
        guard.itemId = item.id
        guard.rev = item.rev
        break
      }
      case 'delete':
        if (!receipt.removed.includes(op.id)) {
          failed = true
        }
        break
      case 'comment-reply':
      case 'comment-resolve':
        failed = true
        break
    }
  }
  if (createIndex !== created.length) {
    failed = true
  }
  if (!pending.originalIndices) {
    for (const entry of pending.createdFollowups ?? []) {
      const target = aliases.get(aliasKey(entry.id, null))
      const item = target && receipt.upserted.findLast((row) => row.id === target.id)
      const guard = nextGuards.find((row) => row.id === entry.id)
      if (!target || !item || !guard || item.rev === target.rev) {
        failed = true
        continue
      }
      aliases.set(aliasKey(entry.id, null), { id: item.id, rev: item.rev })
      aliases.set(aliasKey(item.id, target.rev), { id: item.id, rev: item.rev })
      guard.rev = item.rev
    }
  }
  if (failed) {
    return { failed: true, aliases }
  }
  const step =
    opposite === 'undo'
      ? { ...pending.step, undoGuards: nextGuards }
      : { ...pending.step, redoGuards: nextGuards }
  return { step, aliases }
}
export function completeCanvasPhaseOne(
  pending: Pending,
  receipt: CanvasApplyReceipt
): Completion | null {
  if (!pending.phaseOneOps) {
    return null
  }
  return complete(
    {
      ...pending,
      originalIndices: pending.phaseOneIndices,
      ops: pending.phaseOneOps
    },
    receipt
  )
}
function completeCanvasStep(
  pending: Pending,
  receipt: CanvasApplyReceipt,
  followupReceipt?: CanvasApplyReceipt
): Completion | null {
  if (pending.phaseOneOps && !followupReceipt) {
    const first = completeCanvasPhaseOne(pending, receipt)
    return { failed: true, aliases: first?.aliases ?? new Map() }
  }
  const combined = followupReceipt
    ? {
        rev: followupReceipt.rev,
        upserted: [...receipt.upserted, ...followupReceipt.upserted],
        removed: [...receipt.removed, ...followupReceipt.removed]
      }
    : receipt
  return complete(pending, combined)
}
export function completeUndoPhaseOne(
  pending: Pending,
  receipt: CanvasApplyReceipt
): Completion | null {
  return pending.direction === 'undo' ? completeCanvasPhaseOne(pending, receipt) : null
}
export function completeUndo(
  pending: Pending,
  receipt: CanvasApplyReceipt,
  followupReceipt?: CanvasApplyReceipt
): Completion | null {
  return pending.direction === 'undo' ? completeCanvasStep(pending, receipt, followupReceipt) : null
}
export function completeRedo(
  pending: Pending,
  receipt: CanvasApplyReceipt,
  followupReceipt?: CanvasApplyReceipt
): Completion | null {
  return pending.direction === 'redo' ? completeCanvasStep(pending, receipt, followupReceipt) : null
}

export { prepareMaterialization } from './prepare-canvas-undo'
