import { expect, it } from 'vitest'
import type { CanvasBoard, CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { invertCanvasOps, materializeUndo, completeUndoPhaseOne } from './invert-canvas-ops'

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
  pins: {},
  runs: [],
  items: [note]
}

it('skips an entire update batch when its second item is stale', () => {
  const b = { ...note, id: 'b' }
  const step = invertCanvasOps(
    [
      { op: 'update', id: 'n', expectedRev: 1, patch: { x: 7 } },
      { op: 'update', id: 'b', expectedRev: 1, patch: { x: 8 } }
    ],
    { ...board, items: [note, b] },
    {
      rev: 2,
      upserted: [
        { ...note, x: 7, rev: 2 },
        { ...b, x: 8, rev: 2 }
      ],
      removed: []
    }
  )
  expect(
    step &&
      materializeUndo(
        step,
        {
          ...board,
          items: [
            { ...note, rev: 2 },
            { ...b, rev: 3 }
          ]
        },
        new Map()
      )
  ).toEqual({ skipped: true })
})
it('skips undoing a delete when the deleted id reappears', () => {
  const step = invertCanvasOps([{ op: 'delete', id: 'n', expectedRev: 1 }], board, {
    rev: 2,
    upserted: [],
    removed: ['n']
  })
  expect(step && materializeUndo(step, board, new Map())).toEqual({ skipped: true })
})
it('undoes a new pin by removing it', () => {
  const step = invertCanvasOps([{ op: 'pin', nodeId: 'new', position: { x: 4, y: 5 } }], board, {
    rev: 2,
    upserted: [],
    removed: []
  })
  expect(step && materializeUndo(step, board, new Map())).toMatchObject({
    ops: [{ op: 'pin', nodeId: 'new', position: null }]
  })
})
it('remaps arrow anchor references in an undo update', () => {
  const arrow: CanvasItem = {
    ...note,
    kind: 'arrow',
    from: { itemId: 'old' },
    to: { x: 4, y: 5 },
    label: ''
  }
  const step = invertCanvasOps(
    [{ op: 'update', id: 'n', expectedRev: 1, patch: { from: { x: 2, y: 3 } } }],
    { ...board, items: [arrow] },
    { rev: 2, upserted: [{ ...arrow, from: { x: 2, y: 3 }, rev: 2 }], removed: [] }
  )
  expect(
    step &&
      materializeUndo(
        step,
        { ...board, items: [{ ...arrow, rev: 2 }] },
        new Map([[JSON.stringify(['old', null]), { id: 'new', rev: 1 }]])
      )
  ).toMatchObject({
    ops: [{ op: 'update', id: 'n', expectedRev: 2, patch: { from: { itemId: 'new' } } }]
  })
})

it('recreates an arrow with a temporary anchor before reconnecting it', () => {
  const arrow: CanvasItem = {
    ...note,
    id: 'arrow',
    kind: 'arrow',
    from: { itemId: 'n' },
    to: { x: 4, y: 5 },
    label: ''
  }
  const step = invertCanvasOps(
    [
      { op: 'delete', id: 'arrow', expectedRev: 1 },
      { op: 'delete', id: 'n', expectedRev: 1 }
    ],
    { ...board, items: [note, arrow] },
    { rev: 2, upserted: [], removed: ['arrow', 'n'] }
  )
  if (!step) {
    throw new Error('missing')
  }
  const undo = materializeUndo(step, { ...board, items: [] }, new Map())
  if ('skipped' in undo || !undo.followup) {
    throw new Error('missing followup')
  }
  expect(undo.ops).toMatchObject([
    { op: 'create', item: { kind: 'note' } },
    { op: 'create', item: { kind: 'arrow', from: { x: 0, y: 0 } } }
  ])
  const first = completeUndoPhaseOne(undo.pending, {
    rev: 3,
    upserted: [
      { ...note, id: 'new-note' },
      { ...arrow, id: 'new-arrow', from: { x: 0, y: 0 } }
    ],
    removed: []
  })
  if (!first || first.failed) {
    throw new Error('failed')
  }
  expect(undo.followup(first.aliases)).toEqual({
    ops: [
      { op: 'update', id: 'new-arrow', expectedRev: 1, patch: { from: { itemId: 'new-note' } } }
    ]
  })
})
