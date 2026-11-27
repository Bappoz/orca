import type {
  CanvasApplyReceipt,
  CanvasOp,
  CanvasItemPatch
} from '../../../../../shared/canvas/canvas-ops'
import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'
import {
  aliasKey,
  resolve,
  type Pending,
  type Completion,
  type CanvasUndoStep,
  type CanvasAliases,
  type Materialized,
  remapPatch,
  remapRefs,
  dependentPatch,
  dependentAnchor,
  unchangedDependencies
} from './invert-canvas-ops'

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
    const old = resolve(guard.id, guard.rev, pending.aliases)
    aliases.set(aliasKey(old.id, old.rev), { id: item.id, rev: item.rev })
    aliases.set(aliasKey(guard.id, guard.rev), { id: item.id, rev: item.rev })
    aliases.set(aliasKey(guard.id, null), { id: item.id, rev: item.rev })
    guard.rev = item.rev
    aliases.set(aliasKey(guard.id, guard.rev), { id: item.id, rev: item.rev })
  }
  for (const [index, op] of pending.ops.entries()) {
    switch (op.op) {
      case 'create':
      case 'pin':
        break
      case 'update': {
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
        const old = resolve(guard.id, guard.rev, pending.aliases)
        aliases.set(aliasKey(old.id, old.rev), { id: item.id, rev: item.rev })
        aliases.set(aliasKey(guard.id, guard.rev), { id: item.id, rev: item.rev })
        guard.rev = item.rev
        if (guard.id !== item.id) {
          aliases.set(aliasKey(guard.id, guard.rev), { id: item.id, rev: item.rev })
        }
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
      aliases.set(aliasKey(entry.id, guard.rev), { id: item.id, rev: item.rev })
      aliases.set(aliasKey(item.id, target.rev), { id: item.id, rev: item.rev })
      guard.rev = item.rev
      aliases.set(aliasKey(entry.id, guard.rev), { id: item.id, rev: item.rev })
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
export function completeUndoPhaseOne(
  pending: Pending,
  receipt: CanvasApplyReceipt
): Completion | null {
  if (pending.direction !== 'undo' || !pending.phaseOneOps) {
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
export function completeUndo(
  pending: Pending,
  receipt: CanvasApplyReceipt,
  followupReceipt?: CanvasApplyReceipt
): Completion | null {
  if (pending.direction !== 'undo') {
    return null
  }
  if (pending.phaseOneOps && !followupReceipt) {
    const first = completeUndoPhaseOne(pending, receipt)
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
export function completeRedo(pending: Pending, receipt: CanvasApplyReceipt): Completion | null {
  return pending.direction === 'redo' ? complete(pending, receipt) : null
}

export function prepareMaterialization(
  step: CanvasUndoStep,
  ops: CanvasOp[],
  board: CanvasBoard,
  aliases: CanvasAliases,
  direction: 'undo' | 'redo'
): Materialized {
  const pending: Pending = { step, ops, board, aliases, direction }
  const deletes = step.redo.toReversed().filter((op) => op.op === 'delete')
  const ids = new Set(direction === 'undo' ? deletes.map((op) => op.id) : [])
  const deferred: CanvasOp[] = []
  const createdFollowups: { id: string; patch: CanvasItemPatch }[] = []
  const phase: CanvasOp[] = []
  const phaseIndices: number[] = []
  let createIndex = 0
  for (const [index, op] of ops.entries()) {
    if (op.op === 'update' && dependentPatch(op.patch, ids)) {
      deferred.push(op)
      continue
    }
    phaseIndices.push(index)
    if (op.op === 'create') {
      const target = deletes[createIndex++]
      if (target && direction === 'undo') {
        if (op.item.kind === 'arrow') {
          const from = dependentAnchor(op.item.from, ids)
          const to = dependentAnchor(op.item.to, ids)
          if (from || to) {
            createdFollowups.push({
              id: target.id,
              patch: { ...(from ? { from: op.item.from } : {}), ...(to ? { to: op.item.to } : {}) }
            })
            phase.push(
              remapRefs(
                {
                  ...op,
                  item: {
                    ...op.item,
                    from: from ? { x: 0, y: 0 } : op.item.from,
                    to: to ? { x: 0, y: 0 } : op.item.to
                  }
                },
                aliases
              )
            )
            continue
          }
        } else if (op.item.frameId && ids.has(op.item.frameId)) {
          createdFollowups.push({ id: target.id, patch: { frameId: op.item.frameId } })
          phase.push(remapRefs({ ...op, item: { ...op.item, frameId: null } }, aliases))
          continue
        }
      }
    }
    phase.push(remapRefs(op, aliases))
  }
  if (!deferred.length && !createdFollowups.length) {
    pending.ops = phase
    return { ops: phase, pending }
  }
  pending.phaseOneOps = phase
  pending.phaseOneIndices = phaseIndices
  pending.createdFollowups = createdFollowups
  return {
    ops: phase,
    pending,
    followup(nextAliases) {
      const followupOps: CanvasOp[] = []
      for (const op of deferred) {
        if (op.op !== 'update') {
          return { skipped: true }
        }
        const patch = remapPatch(op.patch, nextAliases)
        if (
          dependentPatch(patch, ids) ||
          unchangedDependencies(op.patch, ids, aliases, nextAliases)
        ) {
          return { skipped: true }
        }
        followupOps.push({ ...op, patch })
      }
      for (const entry of createdFollowups) {
        const target = nextAliases.get(aliasKey(entry.id, null))
        const patch = remapPatch(entry.patch, nextAliases)
        if (
          !target ||
          dependentPatch(patch, ids) ||
          unchangedDependencies(entry.patch, ids, aliases, nextAliases)
        ) {
          return { skipped: true }
        }
        followupOps.push({ op: 'update', id: target.id, expectedRev: target.rev, patch })
      }
      return { ops: followupOps }
    }
  }
}
