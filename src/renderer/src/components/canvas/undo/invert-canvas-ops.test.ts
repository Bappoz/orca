import { describe, expect, it } from 'vitest'
import type { CanvasBoard, CanvasItem } from '../../../../../shared/canvas/canvas-model'
import {
  invertCanvasOps,
  materializeUndo,
  materializeRedo,
  completeUndo,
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

describe('canvas undo', () => {
  it('restores updated fields including z, and redoes them', () => {
    const step = invertCanvasOps(
      [{ op: 'update', id: 'n', expectedRev: 1, patch: { markdown: 'new', z: 9 } }],
      board,
      { rev: 2, upserted: [{ ...note, rev: 2, markdown: 'new', z: 9 }], removed: [] }
    )
    expect(
      step && materializeUndo(step, { ...board, items: [{ ...note, rev: 2 }] }, new Map())
    ).toMatchObject({
      ops: [{ op: 'update', id: 'n', expectedRev: 2, patch: { markdown: 'old', z: 5 } }]
    })
    expect(step && materializeRedo(step, board, new Map())).toMatchObject({
      ops: [{ op: 'update', id: 'n', expectedRev: 1, patch: { markdown: 'new', z: 9 } }]
    })
  })
  it('recreates deletes and resolves aliases for older updates', () => {
    const deleted = invertCanvasOps([{ op: 'delete', id: 'n', expectedRev: 1 }], board, {
      rev: 2,
      upserted: [],
      removed: ['n']
    })
    expect(deleted && materializeUndo(deleted, { ...board, items: [] }, new Map())).toMatchObject({
      ops: [
        {
          op: 'create',
          item: {
            kind: 'note',
            x: 1,
            y: 2,
            w: 3,
            h: 4,
            frameId: null,
            markdown: 'old',
            color: 'yellow'
          }
        }
      ]
    })
    const update = invertCanvasOps(
      [{ op: 'update', id: 'n', expectedRev: 1, patch: { markdown: 'new' } }],
      board,
      { rev: 2, upserted: [{ ...note, rev: 2 }], removed: [] }
    )
    expect(
      update &&
        materializeUndo(
          update,
          { ...board, items: [{ ...note, id: 'replacement', rev: 2 }] },
          new Map([[JSON.stringify(['n', 2]), { id: 'replacement', rev: 2 }]])
        )
    ).toMatchObject({
      ops: [{ op: 'update', id: 'replacement', expectedRev: 2, patch: { markdown: 'old' } }]
    })
  })
  it('deletes the created id and skips stale edits', () => {
    const step = invertCanvasOps(
      [{ op: 'create', item: { kind: 'note', markdown: 'old' } }],
      { ...board, items: [] },
      { rev: 2, upserted: [note], removed: [] }
    )
    expect(step && materializeUndo(step, board, new Map())).toMatchObject({
      ops: [{ op: 'delete', id: 'n', expectedRev: 1 }]
    })
    expect(
      step && materializeUndo(step, { ...board, items: [{ ...note, rev: 2 }] }, new Map())
    ).toEqual({ skipped: true })
  })
  it('does not record comment batches and restores a pin', () => {
    expect(
      invertCanvasOps(
        [
          { op: 'comment-reply', id: 'n', body: 'x' },
          { op: 'comment-resolve', id: 'n', resolved: true }
        ],
        board,
        { rev: 2, upserted: [], removed: [] }
      )
    ).toBeNull()
    const step = invertCanvasOps([{ op: 'pin', nodeId: 'run', position: null }], board, {
      rev: 2,
      upserted: [],
      removed: []
    })
    expect(step && materializeUndo(step, board, new Map())).toMatchObject({
      ops: [{ op: 'pin', nodeId: 'run', position: { x: 2, y: 3 } }]
    })
  })
})

it('reconciles a recreated id and its revision for redo and older history', () => {
  const old = { ...note, rev: 2 }
  const previous = invertCanvasOps(
    [{ op: 'update', id: 'n', expectedRev: 1, patch: { markdown: 'new' } }],
    board,
    { rev: 2, upserted: [old], removed: [] }
  )
  const deleted = invertCanvasOps(
    [{ op: 'delete', id: 'n', expectedRev: 2 }],
    { ...board, items: [old] },
    { rev: 3, upserted: [], removed: ['n'] }
  )
  if (!deleted || !previous) {
    throw new Error('missing step')
  }
  const result = materializeUndo(deleted, { ...board, items: [] }, new Map())
  if ('skipped' in result) {
    throw new Error('skipped')
  }
  const completed = completeUndo(result.pending, {
    rev: 4,
    upserted: [{ ...old, id: 'new-id', rev: 1 }],
    removed: []
  })
  if (!completed || completed.failed) {
    throw new Error('missing completion')
  }
  const aliases = new Map(completed.aliases)
  expect(
    materializeRedo(
      completed.step,
      { ...board, items: [{ ...old, id: 'new-id', rev: 1 }] },
      aliases
    )
  ).toMatchObject({ ops: [{ op: 'delete', id: 'new-id', expectedRev: 1 }] })
  const earlier = materializeUndo(
    previous,
    { ...board, items: [{ ...old, id: 'new-id', rev: 1 }] },
    aliases
  )
  expect(earlier).toMatchObject({
    ops: [{ op: 'update', id: 'new-id', expectedRev: 1, patch: { markdown: 'old' } }]
  })
  if ('skipped' in earlier) {
    throw new Error('skipped')
  }
  const earlierDone = completeUndo(earlier.pending, {
    rev: 5,
    upserted: [{ ...old, id: 'new-id', rev: 2 }],
    removed: []
  })
  if (!earlierDone || earlierDone.failed) {
    throw new Error('missing completion')
  }
  expect(
    materializeRedo(
      earlierDone.step,
      { ...board, items: [{ ...old, id: 'new-id', rev: 2 }] },
      new Map([...aliases, ...earlierDone.aliases])
    )
  ).toMatchObject({
    ops: [{ op: 'update', id: 'new-id', expectedRev: 2, patch: { markdown: 'new' } }]
  })
})

it('reconciles revisions over update undo redo undo and rejects incomplete receipts', () => {
  const step = invertCanvasOps(
    [{ op: 'update', id: 'n', expectedRev: 1, patch: { markdown: 'new' } }],
    board,
    { rev: 2, upserted: [{ ...note, rev: 2 }], removed: [] }
  )
  if (!step) {
    throw new Error('missing step')
  }
  const undo = materializeUndo(step, { ...board, items: [{ ...note, rev: 2 }] }, new Map())
  if ('skipped' in undo) {
    throw new Error('skipped')
  }
  expect(completeUndo(undo.pending, { rev: 3, upserted: [], removed: [] })).toMatchObject({
    failed: true,
    aliases: new Map()
  })
  const undone = completeUndo(undo.pending, {
    rev: 3,
    upserted: [{ ...note, rev: 3 }],
    removed: []
  })
  if (!undone || undone.failed) {
    throw new Error('missing completion')
  }
  const redo = materializeRedo(
    undone.step,
    { ...board, items: [{ ...note, rev: 3 }] },
    new Map(undone.aliases)
  )
  expect(redo).toMatchObject({
    ops: [{ op: 'update', id: 'n', expectedRev: 3, patch: { markdown: 'new' } }]
  })
  if ('skipped' in redo) {
    throw new Error('skipped')
  }
  const redone = completeRedo(redo.pending, {
    rev: 4,
    upserted: [{ ...note, rev: 4 }],
    removed: []
  })
  if (!redone || redone.failed) {
    throw new Error('missing completion')
  }
  expect(
    materializeUndo(
      redone.step,
      { ...board, items: [{ ...note, rev: 4 }] },
      new Map([...undone.aliases, ...redone.aliases])
    )
  ).toMatchObject({ ops: [{ op: 'update', id: 'n', expectedRev: 4, patch: { markdown: 'old' } }] })
})

it('does not record creation or deletion of comments', () => {
  const comment: CanvasItem = {
    ...note,
    kind: 'comment',
    resolved: false,
    thread: [{ id: 'message', author: { kind: 'user' }, body: 'hello', createdAt: 1 }]
  }
  expect(
    invertCanvasOps(
      [{ op: 'create', item: { kind: 'comment', body: 'hello' } }],
      { ...board, items: [] },
      { rev: 2, upserted: [comment], removed: [] }
    )
  ).toBeNull()
  expect(
    invertCanvasOps(
      [{ op: 'delete', id: 'n', expectedRev: 1 }],
      { ...board, items: [comment] },
      { rev: 2, upserted: [], removed: ['n'] }
    )
  ).toBeNull()
})

it('undoes a newly set optional stroke to its explicit default', () => {
  const shape: CanvasItem = {
    ...note,
    kind: 'shape',
    shape: 'rectangle',
    label: '',
    color: 'yellow'
  }
  const step = invertCanvasOps(
    [{ op: 'update', id: 'n', expectedRev: 1, patch: { stroke: 'red' } }],
    { ...board, items: [shape] },
    { rev: 2, upserted: [{ ...shape, stroke: 'red', rev: 2 }], removed: [] }
  )
  expect(
    step &&
      materializeUndo(step, { ...board, items: [{ ...shape, stroke: 'red', rev: 2 }] }, new Map())
  ).toMatchObject({
    ops: [{ op: 'update', id: 'n', expectedRev: 2, patch: { stroke: 'default' } }]
  })
})
