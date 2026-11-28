import { expect, it } from 'vitest'
import type { CanvasBoard, CanvasItem } from '../../../../../shared/canvas/canvas-model'
import {
  invertCanvasOps,
  materializeUndo,
  materializeRedo,
  completeUndo,
  completeUndoPhaseOne,
  completeRedo
} from './invert-canvas-ops'

const note: CanvasItem = {
  kind: 'note',
  id: 'n',
  x: 1,
  y: 2,
  w: 3,
  h: 4,
  z: 5,
  frameId: null,
  author: { kind: 'user' },
  createdAt: 1,
  updatedAt: 1,
  rev: 1,
  markdown: 'old',
  color: 'yellow'
}
const board: CanvasBoard = {
  schemaVersion: 1,
  id: 'b',
  name: 'Board',
  createdAt: 1,
  updatedAt: 1,
  rev: 1,
  defaultWorkspace: null,
  agentsMayEditUserItems: false,
  pins: { run: { x: 2, y: 3 } },
  runs: [],
  items: [note]
}

it('restores a deleted frame before reattaching its members and redoes as one step', () => {
  const frame: CanvasItem = { ...note, id: 'frame', kind: 'frame', title: 'Group' }
  const a = { ...note, id: 'a', frameId: 'frame' }
  const b = { ...note, id: 'b', frameId: 'frame' }
  const before = { ...board, items: [frame, a, b] }
  const freeA = { ...a, frameId: null, rev: 2 }
  const freeB = { ...b, frameId: null, rev: 2 }
  const step = invertCanvasOps(
    [
      { op: 'update', id: 'a', expectedRev: 1, patch: { frameId: null } },
      { op: 'update', id: 'b', expectedRev: 1, patch: { frameId: null } },
      { op: 'delete', id: 'frame', expectedRev: 1 }
    ],
    before,
    { rev: 2, upserted: [freeA, freeB], removed: ['frame'] }
  )
  if (!step) {
    throw new Error('missing step')
  }
  const result = materializeUndo(step, { ...board, items: [freeA, freeB] }, new Map())
  if ('skipped' in result || !result.followup) {
    throw new Error('missing followup')
  }
  expect(result.ops).toEqual([
    {
      op: 'create',
      item: {
        kind: 'frame',
        title: 'Group',
        x: 1,
        y: 2,
        w: 3,
        h: 4,
        frameId: null,
        color: 'yellow'
      }
    }
  ])
  const firstReceipt = { rev: 3, upserted: [{ ...frame, id: 'new-frame' }], removed: [] }
  const first = completeUndoPhaseOne(result.pending, firstReceipt)
  if (!first || first.failed) {
    throw new Error('missing first receipt')
  }
  expect(result.followup(new Map())).toEqual({ skipped: true })
  expect(completeUndo(result.pending, firstReceipt)).toEqual({
    failed: true,
    aliases: new Map([
      [JSON.stringify(['frame', 1]), { id: 'new-frame', rev: 1 }],
      [JSON.stringify(['frame', null]), { id: 'new-frame', rev: 1 }]
    ])
  })
  const followup = result.followup(first.aliases)
  expect(followup).toEqual({
    ops: [
      { op: 'update', id: 'b', expectedRev: 2, patch: { frameId: 'new-frame' } },
      { op: 'update', id: 'a', expectedRev: 2, patch: { frameId: 'new-frame' } }
    ]
  })
  const completed = completeUndo(result.pending, firstReceipt, {
    rev: 4,
    upserted: [
      { ...freeB, frameId: 'new-frame', rev: 3 },
      { ...freeA, frameId: 'new-frame', rev: 3 }
    ],
    removed: []
  })
  if (!completed || completed.failed) {
    throw new Error('missing completion')
  }
  expect(
    materializeRedo(
      completed.step,
      {
        ...board,
        items: [
          { ...frame, id: 'new-frame' },
          { ...freeA, rev: 3, frameId: 'new-frame' },
          { ...freeB, rev: 3, frameId: 'new-frame' }
        ]
      },
      completed.aliases
    )
  ).toMatchObject({
    ops: [
      { op: 'update', id: 'a', expectedRev: 3, patch: { frameId: null } },
      { op: 'update', id: 'b', expectedRev: 3, patch: { frameId: null } },
      { op: 'delete', id: 'new-frame', expectedRev: 1 }
    ]
  })
})

it('resolves cross-step frame references in undo patches', () => {
  const inside = { ...note, frameId: 'frame' }
  const frame: CanvasItem = { ...note, id: 'new-frame', kind: 'frame', title: 'Frame' }
  const step = invertCanvasOps(
    [{ op: 'update', id: 'n', expectedRev: 1, patch: { frameId: null } }],
    { ...board, items: [inside] },
    { rev: 2, upserted: [{ ...inside, frameId: null, rev: 2 }], removed: [] }
  )
  expect(
    step &&
      materializeUndo(
        step,
        { ...board, items: [{ ...inside, frameId: null, rev: 2 }, frame] },
        new Map([[JSON.stringify(['frame', null]), { id: 'new-frame', rev: 1 }]])
      )
  ).toMatchObject({
    ops: [{ op: 'update', id: 'n', expectedRev: 2, patch: { frameId: 'new-frame' } }]
  })
})

it('recreates a deleted frame and member before restoring membership', () => {
  const frame: CanvasItem = { ...note, id: 'frame', kind: 'frame', title: 'Group' }
  const member = { ...note, id: 'member', frameId: 'frame' }
  const step = invertCanvasOps(
    [
      { op: 'delete', id: 'member', expectedRev: 1 },
      { op: 'delete', id: 'frame', expectedRev: 1 }
    ],
    { ...board, items: [frame, member] },
    { rev: 2, upserted: [], removed: ['member', 'frame'] }
  )
  if (!step) {
    throw new Error('missing step')
  }
  const undo = materializeUndo(step, { ...board, items: [] }, new Map())
  if ('skipped' in undo || !undo.followup) {
    throw new Error('missing followup')
  }
  expect(undo.ops).toMatchObject([
    { op: 'create', item: { kind: 'frame' } },
    { op: 'create', item: { kind: 'note', frameId: null } }
  ])
  const firstReceipt = {
    rev: 3,
    upserted: [
      { ...frame, id: 'frame2' },
      { ...member, id: 'member2', frameId: null }
    ],
    removed: []
  }
  const first = completeUndoPhaseOne(undo.pending, firstReceipt)
  if (!first || first.failed) {
    throw new Error('missing first')
  }
  expect(undo.followup(first.aliases)).toEqual({
    ops: [{ op: 'update', id: 'member2', expectedRev: 1, patch: { frameId: 'frame2' } }]
  })
  const completed = completeUndo(undo.pending, firstReceipt, {
    rev: 4,
    upserted: [{ ...member, id: 'member2', frameId: 'frame2', rev: 2 }],
    removed: []
  })
  if (!completed || completed.failed) {
    throw new Error('missing completion')
  }
  expect(
    materializeRedo(
      completed.step,
      {
        ...board,
        items: [
          { ...frame, id: 'frame2' },
          { ...member, id: 'member2', frameId: 'frame2', rev: 2 }
        ]
      },
      completed.aliases
    )
  ).toMatchObject({
    ops: [
      { op: 'delete', id: 'member2', expectedRev: 2 },
      { op: 'delete', id: 'frame2', expectedRev: 1 }
    ]
  })
})

it('preserves aliases over delete undo redo undo', () => {
  const step = invertCanvasOps([{ op: 'delete', id: 'n', expectedRev: 1 }], board, {
    rev: 2,
    upserted: [],
    removed: ['n']
  })
  if (!step) {
    throw new Error('missing')
  }
  const u1 = materializeUndo(step, { ...board, items: [] }, new Map())
  if ('skipped' in u1) {
    throw new Error('skipped')
  }
  const c1 = completeUndo(u1.pending, { rev: 3, upserted: [{ ...note, id: 'n2' }], removed: [] })
  if (!c1 || c1.failed) {
    throw new Error('failed')
  }
  const r1 = materializeRedo(c1.step, { ...board, items: [{ ...note, id: 'n2' }] }, c1.aliases)
  if ('skipped' in r1) {
    throw new Error('skipped')
  }
  const c2 = completeRedo(r1.pending, { rev: 4, upserted: [], removed: ['n2'] })
  if (!c2 || c2.failed) {
    throw new Error('failed')
  }
  const aliases = new Map([...c1.aliases, ...c2.aliases])
  const u2 = materializeUndo(c2.step, { ...board, items: [] }, aliases)
  if ('skipped' in u2) {
    throw new Error('skipped')
  }
  const c3 = completeUndo(u2.pending, { rev: 5, upserted: [{ ...note, id: 'n3' }], removed: [] })
  if (!c3 || c3.failed) {
    throw new Error('failed')
  }
  expect(
    materializeRedo(
      c3.step,
      { ...board, items: [{ ...note, id: 'n3' }] },
      new Map([...aliases, ...c3.aliases])
    )
  ).toMatchObject({ ops: [{ op: 'delete', id: 'n3', expectedRev: 1 }] })
})

it('preserves created aliases even if another receipt item is missing', () => {
  const step = invertCanvasOps(
    [
      { op: 'update', id: 'n', expectedRev: 1, patch: { x: 7 } },
      { op: 'delete', id: 'other', expectedRev: 1 }
    ],
    { ...board, items: [note, { ...note, id: 'other' }] },
    { rev: 2, upserted: [{ ...note, x: 7, rev: 2 }], removed: ['other'] }
  )
  if (!step) {
    throw new Error('missing')
  }
  const undo = materializeUndo(step, { ...board, items: [{ ...note, x: 7, rev: 2 }] }, new Map())
  if ('skipped' in undo) {
    throw new Error('skipped')
  }
  const completion = completeUndo(undo.pending, {
    rev: 3,
    upserted: [{ ...note, id: 'new-other' }],
    removed: []
  })
  expect(completion?.failed).toBe(true)
  expect(completion?.aliases.get(JSON.stringify(['other', null]))).toEqual({
    id: 'new-other',
    rev: 1
  })
})
