import { isBrowserPinDetach } from '../../../../../shared/canvas/canvas-browser-source'
import { materializeCanvasUndo } from './materialize-canvas-undo'
import type { Node } from '@xyflow/react'
import { absentFieldDefault } from './absent-field-defaults'
import type { UndoContinuation } from './resume-canvas-undo'
import type {
  CanvasAnchor,
  CanvasBoard,
  CanvasItem
} from '../../../../../shared/canvas/canvas-model'
import {
  CanvasItemDraftSchema,
  CanvasItemPatchSchema,
  type CanvasApplyReceipt,
  type CanvasOp,
  type CanvasItemPatch
} from '../../../../../shared/canvas/canvas-ops'

// A recreated item has its own revisions, separate from the original op's id.
type Guard = { id: string; rev: number | null; itemId?: string }
export type CanvasUndoStep = {
  undo: CanvasOp[]
  redo: CanvasOp[]
  rev: number
  undoGuards?: Guard[]
  redoGuards?: Guard[]
  continuation?: UndoContinuation
  retry?: { attempt: CanvasUndoAttempt; knownIds: Set<string> }
}
export type CanvasAliases = ReadonlyMap<string, { id: string; rev: number }>
export type Pending = {
  step: CanvasUndoStep
  ops: CanvasOp[]
  board: CanvasBoard
  aliases: CanvasAliases
  direction: 'undo' | 'redo'
  phaseOneOps?: CanvasOp[]
  phaseOneIndices?: number[]
  originalIndices?: number[]
  createdFollowups?: { id: string; patch: CanvasItemPatch }[]
}
export type CanvasUndoAttempt = {
  editedRestores?: Set<string>
  ops: CanvasOp[]
  pending: Pending
  partial: boolean
  followup?: (aliases: CanvasAliases) => { ops: CanvasOp[] } | { skipped: true }
}
export type Materialized = CanvasUndoAttempt | { skipped: true }
export type Completion =
  | { step: CanvasUndoStep; aliases: Map<string, { id: string; rev: number }>; failed?: false }
  | { failed: true; aliases: Map<string, { id: string; rev: number }>; step?: never }

function draft(item: CanvasItem): Extract<CanvasOp, { op: 'create' }>['item'] | null {
  if (item.kind === 'comment') {
    return null
  }
  const parsed = CanvasItemDraftSchema.safeParse(item)
  return parsed.success ? parsed.data : null
}

export function invertCanvasOps(
  ops: readonly CanvasOp[],
  before: CanvasBoard,
  receipt: CanvasApplyReceipt
): CanvasUndoStep | null {
  const undo: CanvasOp[] = []
  const redo: CanvasOp[] = []
  const undoGuards: Guard[] = []
  const redoGuards: Guard[] = []
  const existing = new Map(before.items.map((item) => [item.id, item]))
  const created = receipt.upserted.filter((item) => !existing.has(item.id))
  let createIndex = 0
  const touched = new Set<string>()
  for (const op of ops) {
    switch (op.op) {
      case 'comment-reply':
      case 'comment-resolve':
        return null
      case 'create': {
        if (op.item.kind === 'comment') {
          return null
        }
        const item = created[createIndex++]
        if (!item) {
          return null
        }
        undo.unshift({ op: 'delete', id: item.id, expectedRev: item.rev })
        redo.push(op)
        undoGuards.push({ id: item.id, rev: item.rev })
        redoGuards.push({ id: item.id, rev: null })
        break
      }
      case 'update': {
        if (touched.has(op.id)) {
          return null
        }
        touched.add(op.id)
        const old = existing.get(op.id)
        const after = receipt.upserted.find((item) => item.id === op.id)
        if (!old || !after) {
          return null
        }
        if (old.kind === 'browser' && op.patch.snapshot !== undefined) {
          return null
        }
        if (old.kind === 'comment' && old.pageRef && isBrowserPinDetach(op.patch)) {
          continue
        }
        const fields = Object.fromEntries(Object.entries(old).filter(([key]) => key in op.patch))
        for (const key of Object.keys(op.patch)) {
          if (fields[key] === undefined) {
            fields[key] = absentFieldDefault(old, key)
          }
        }
        const parsed = CanvasItemPatchSchema.safeParse(fields)
        if (
          !parsed.success ||
          Object.keys(fields).length !== Object.keys(op.patch).length ||
          Object.values(fields).some((value) => value === undefined)
        ) {
          return null
        }
        undo.unshift({ op: 'update', id: op.id, expectedRev: after.rev, patch: parsed.data })
        redo.push(op)
        undoGuards.push({ id: op.id, rev: after.rev })
        redoGuards.push({ id: op.id, rev: old.rev })
        break
      }
      case 'delete': {
        if (touched.has(op.id)) {
          return null
        }
        touched.add(op.id)
        const old = existing.get(op.id)
        const item = old && draft(old)
        if (!old || !item || !receipt.removed.includes(op.id)) {
          return null
        }
        undo.unshift({ op: 'create', item })
        redo.push(op)
        undoGuards.push({ id: op.id, rev: null })
        redoGuards.push({ id: op.id, rev: old.rev })
        break
      }
      case 'pin':
        undo.unshift({ op: 'pin', nodeId: op.nodeId, position: before.pins[op.nodeId] ?? null })
        redo.push(op)
        break
    }
  }
  return undo.length ? { undo, redo, rev: receipt.rev, undoGuards, redoGuards } : null
}

export function aliasKey(id: string, rev: number | null): string {
  return JSON.stringify([id, rev])
}

export function resolve(
  id: string,
  rev: number | null,
  aliases: CanvasAliases
): { id: string; rev: number | null } {
  const seen = new Set<string>()
  while (true) {
    const key = aliasKey(id, rev)
    const next = aliases.get(key)
    if (!next || seen.has(key)) {
      return { id, rev }
    }
    seen.add(key)
    id = next.id
    if (rev !== null) {
      rev = next.rev
    }
  }
}

export function resolveGuard(guard: Guard, aliases: CanvasAliases) {
  return resolve(guard.itemId ?? guard.id, guard.rev, aliases)
}

export function materializeUndo(
  step: CanvasUndoStep,
  board: CanvasBoard,
  aliases: CanvasAliases,
  live: readonly Node[] = []
): Materialized {
  return materializeCanvasUndo(step, 'undo', board, aliases, live)
}
export function materializeRedo(
  step: CanvasUndoStep,
  board: CanvasBoard,
  aliases: CanvasAliases,
  live: readonly Node[] = []
): Materialized {
  return materializeCanvasUndo(step, 'redo', board, aliases, live)
}

export { prepareMaterialization } from './complete-canvas-undo'
export { completeUndoPhaseOne, completeUndo, completeRedo } from './complete-canvas-undo'

function remapAnchor(anchor: CanvasAnchor, aliases: CanvasAliases): CanvasAnchor {
  return 'itemId' in anchor ? { itemId: resolve(anchor.itemId, null, aliases).id } : anchor
}
export function remapPatch(patch: CanvasItemPatch, aliases: CanvasAliases): CanvasItemPatch {
  return {
    ...patch,
    ...(patch.attachedTo ? { attachedTo: resolve(patch.attachedTo, null, aliases).id } : {}),
    ...(patch.frameId ? { frameId: resolve(patch.frameId, null, aliases).id } : {}),
    ...(patch.from ? { from: remapAnchor(patch.from, aliases) } : {}),
    ...(patch.to ? { to: remapAnchor(patch.to, aliases) } : {})
  }
}
export function remapRefs(op: CanvasOp, aliases: CanvasAliases): CanvasOp {
  switch (op.op) {
    case 'update':
      return { ...op, patch: remapPatch(op.patch, aliases) }
    case 'create': {
      if (op.item.kind === 'arrow') {
        return {
          ...op,
          item: {
            ...op.item,
            ...(op.item.frameId ? { frameId: resolve(op.item.frameId, null, aliases).id } : {}),
            from: remapAnchor(op.item.from, aliases),
            to: remapAnchor(op.item.to, aliases)
          }
        }
      }
      return {
        ...op,
        item: {
          ...op.item,
          ...(op.item.frameId ? { frameId: resolve(op.item.frameId, null, aliases).id } : {})
        }
      }
    }
    case 'delete':
    case 'pin':
    case 'comment-reply':
    case 'comment-resolve':
      return op
  }
}
export function dependentAnchor(
  anchor: CanvasAnchor | undefined,
  ids: ReadonlySet<string>
): boolean {
  return !!anchor && 'itemId' in anchor && ids.has(anchor.itemId)
}
export function unchangedDependencies(
  patch: CanvasItemPatch,
  ids: ReadonlySet<string>,
  previous: CanvasAliases,
  next: CanvasAliases
): boolean {
  const refs = [
    patch.frameId,
    patch.attachedTo,
    patch.from && 'itemId' in patch.from ? patch.from.itemId : null,
    patch.to && 'itemId' in patch.to ? patch.to.itemId : null
  ]
  return refs.some(
    (id) => !!id && ids.has(id) && resolve(id, null, previous).id === resolve(id, null, next).id
  )
}
export function dependentPatch(patch: CanvasItemPatch, ids: ReadonlySet<string>): boolean {
  return (
    (typeof patch.frameId === 'string' && ids.has(patch.frameId)) ||
    (typeof patch.attachedTo === 'string' && ids.has(patch.attachedTo)) ||
    dependentAnchor(patch.from, ids) ||
    dependentAnchor(patch.to, ids)
  )
}
