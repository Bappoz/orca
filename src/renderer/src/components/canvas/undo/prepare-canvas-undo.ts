import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'
import type { CanvasOp, CanvasItemPatch } from '../../../../../shared/canvas/canvas-ops'
import {
  aliasKey,
  remapPatch,
  remapRefs,
  dependentPatch,
  dependentAnchor,
  unchangedDependencies,
  type Pending,
  type CanvasUndoStep,
  type CanvasAliases,
  type Materialized
} from './invert-canvas-ops'
import { canvasReferenceRecovery } from './recover-canvas-references'

export function prepareMaterialization(
  step: CanvasUndoStep,
  ops: CanvasOp[],
  board: CanvasBoard,
  aliases: CanvasAliases,
  direction: 'undo' | 'redo'
): Materialized {
  const pending: Pending = { step, ops, board, aliases, direction }
  const deletes = step[direction === 'undo' ? 'redo' : 'undo']
    .toReversed()
    .filter((op) => op.op === 'delete')
  const ids = new Set(deletes.map((op) => op.id))
  const drafts = ops.filter((op) => op.op === 'create')
  const restored = new Map(
    deletes.flatMap((op, index) => (drafts[index] ? [[op.id, drafts[index].item] as const] : []))
  )
  let partial = false
  const recovery = canvasReferenceRecovery(board, restored, aliases, () => {
    partial = true
  })
  const deferred: CanvasOp[] = []
  const createdFollowups: { id: string; patch: CanvasItemPatch }[] = []
  const phase: CanvasOp[] = []
  const phaseIndices: number[] = []
  let createIndex = 0
  for (const [index, original] of ops.entries()) {
    const op = recovery.recover(original)
    if (op.op === 'update' && dependentPatch(op.patch, ids)) {
      deferred.push(op)
      continue
    }
    phaseIndices.push(index)
    if (op.op === 'create') {
      const target = deletes[createIndex++]
      if (target) {
        if (op.item.kind === 'arrow') {
          const from = dependentAnchor(op.item.from, ids)
          const to = dependentAnchor(op.item.to, ids)
          const framed = !!op.item.frameId && ids.has(op.item.frameId)
          if (from || to || framed) {
            const frozen = recovery.points(op.item.from, op.item.to)
            createdFollowups.push({
              id: target.id,
              patch: {
                ...(from ? { from: op.item.from } : {}),
                ...(to ? { to: op.item.to } : {}),
                ...(framed ? { frameId: op.item.frameId } : {})
              }
            })
            phase.push(
              remapRefs(
                {
                  ...op,
                  item: {
                    ...op.item,
                    from: from ? frozen.from : op.item.from,
                    to: to ? frozen.to : op.item.to,
                    ...(framed ? { frameId: null } : {})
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
    return { ops: phase, pending, partial }
  }
  pending.phaseOneOps = phase
  pending.phaseOneIndices = phaseIndices
  pending.createdFollowups = createdFollowups
  return {
    ops: phase,
    pending,
    partial,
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
