import { describe, expect, it } from 'vitest'
import type { CanvasAuthor, CanvasItem } from '../../../../../shared/canvas/canvas-model'
import {
  colorOps,
  fontSizeStepOps,
  lockOps,
  orderOps,
  strokeOps,
  type ZOrderAction
} from './properties-bar-actions'

type Base = {
  x: number
  y: number
  w: number
  h: number
  z: number
  frameId: string | null
  author: CanvasAuthor
  createdAt: number
  updatedAt: number
}
const base: Base = {
  x: 0,
  y: 0,
  w: 100,
  h: 50,
  z: 0,
  frameId: null,
  author: { kind: 'user' },
  createdAt: 1,
  updatedAt: 1
}

const note = (
  id: string,
  over: Partial<Extract<CanvasItem, { kind: 'note' }>> = {}
): CanvasItem => ({
  ...base,
  id,
  rev: 2,
  kind: 'note',
  markdown: '',
  color: 'yellow',
  ...over
})
const text = (
  id: string,
  over: Partial<Extract<CanvasItem, { kind: 'text' }>> = {}
): CanvasItem => ({
  ...base,
  id,
  rev: 3,
  kind: 'text',
  text: 'a',
  fontSize: 16,
  ...over
})
const shape = (
  id: string,
  over: Partial<Extract<CanvasItem, { kind: 'shape' }>> = {}
): CanvasItem => ({
  ...base,
  id,
  rev: 4,
  kind: 'shape',
  shape: 'rectangle',
  label: '',
  color: 'blue',
  ...over
})
const frame = (
  id: string,
  over: Partial<Extract<CanvasItem, { kind: 'frame' }>> = {}
): CanvasItem => ({
  ...base,
  id,
  rev: 5,
  kind: 'frame',
  title: '',
  ...over
})
const pane: CanvasItem = {
  ...base,
  id: 'p',
  rev: 6,
  kind: 'pane',
  pane: {
    target: { kind: 'local' },
    worktreeId: 'w',
    tabId: 't',
    paneKey: 'k'
  },
  endedAt: null
}

describe('colorOps', () => {
  it('sends one update per whiteboard item with its own expectedRev and skips panes', () => {
    expect(colorOps([note('n'), text('t'), shape('s'), frame('f'), pane], 'green')).toEqual([
      { op: 'update', id: 'n', expectedRev: 2, patch: { color: 'green' } },
      { op: 'update', id: 't', expectedRev: 3, patch: { color: 'green' } },
      { op: 'update', id: 's', expectedRev: 4, patch: { color: 'green' } },
      { op: 'update', id: 'f', expectedRev: 5, patch: { color: 'green' } }
    ])
  })

  it('skips locked items', () => {
    expect(colorOps([note('n', { locked: true }), shape('s')], 'red')).toEqual([
      { op: 'update', id: 's', expectedRev: 4, patch: { color: 'red' } }
    ])
  })
})

describe('ink', () => {
  const ink: CanvasItem = { ...base, id: 'i', rev: 7, kind: 'ink', points: [[0, 0]] }

  it('locks like other whiteboard items but takes no fill colour', () => {
    expect(colorOps([ink], 'green')).toEqual([])
    expect(lockOps([ink])).toEqual([
      { op: 'update', id: 'i', expectedRev: 7, patch: { locked: true } }
    ])
  })
})

describe('strokeOps', () => {
  it('applies to shapes and frames only', () => {
    expect(strokeOps([note('n'), text('t'), shape('s'), frame('f')], 'purple')).toEqual([
      { op: 'update', id: 's', expectedRev: 4, patch: { stroke: 'purple' } },
      { op: 'update', id: 'f', expectedRev: 5, patch: { stroke: 'purple' } }
    ])
  })

  it('skips a locked shape', () => {
    expect(strokeOps([shape('s', { locked: true })], 'purple')).toEqual([])
  })
})

describe('fontSizeStepOps', () => {
  it('steps each unlocked text item from its own size within the limits', () => {
    expect(
      fontSizeStepOps(
        [
          text('t', { fontSize: 16 }),
          text('u', { fontSize: 96 }),
          text('v', { locked: true }),
          note('n')
        ],
        2
      )
    ).toEqual([
      { op: 'update', id: 't', expectedRev: 3, patch: { fontSize: 18 } },
      { op: 'update', id: 'u', expectedRev: 3, patch: { fontSize: 96 } }
    ])
    expect(fontSizeStepOps([text('t', { fontSize: 9 })], -2)).toEqual([
      { op: 'update', id: 't', expectedRev: 3, patch: { fontSize: 8 } }
    ])
  })
})

describe('lockOps', () => {
  it('locks everything when any item is unlocked, locked ones included in the batch', () => {
    expect(lockOps([note('n'), frame('f', { locked: true }), pane])).toEqual([
      { op: 'update', id: 'n', expectedRev: 2, patch: { locked: true } },
      { op: 'update', id: 'f', expectedRev: 5, patch: { locked: true } }
    ])
  })

  it('unlocks when every item is already locked', () => {
    expect(lockOps([note('n', { locked: true }), frame('f', { locked: true })])).toEqual([
      { op: 'update', id: 'n', expectedRev: 2, patch: { locked: false } },
      { op: 'update', id: 'f', expectedRev: 5, patch: { locked: false } }
    ])
  })
})

describe('orderOps on a group', () => {
  const board = [
    note('a', { z: 0 }),
    note('b', { z: 3 }),
    note('c', { z: 6 }),
    shape('d', { z: 9 })
  ]
  const run = (ids: string[], action: ZOrderAction) =>
    orderOps(
      board.filter((item) => ids.includes(item.id)),
      board,
      action
    )

  it('brings a group forward as one block with distinct values in its own order', () => {
    expect(run(['a', 'b'], 'forward')).toEqual([
      { op: 'update', id: 'a', expectedRev: 2, patch: { z: 7 } },
      { op: 'update', id: 'b', expectedRev: 2, patch: { z: 8 } }
    ])
  })

  it('sends a group backward as one block with distinct values in its own order', () => {
    expect(run(['c', 'd'], 'backward')).toEqual([
      { op: 'update', id: 'c', expectedRev: 2, patch: { z: 1 } },
      { op: 'update', id: 'd', expectedRev: 4, patch: { z: 2 } }
    ])
  })
})

describe('orderOps', () => {
  const board = [
    note('a', { z: 1 }),
    note('b', { z: 2 }),
    note('c', { z: 5 }),
    shape('d', { z: 9 })
  ]
  const run = (ids: string[], action: ZOrderAction) =>
    orderOps(
      board.filter((item) => ids.includes(item.id)),
      board,
      action
    )

  it('to front goes above the highest item and keeps the selection order', () => {
    expect(run(['a', 'b'], 'front')).toEqual([
      { op: 'update', id: 'a', expectedRev: 2, patch: { z: 10 } },
      { op: 'update', id: 'b', expectedRev: 2, patch: { z: 11 } }
    ])
  })

  it('to back goes below the lowest item and keeps the selection order', () => {
    expect(run(['c', 'd'], 'back')).toEqual([
      { op: 'update', id: 'c', expectedRev: 2, patch: { z: -1 } },
      { op: 'update', id: 'd', expectedRev: 4, patch: { z: 0 } }
    ])
  })

  it('forward lands between the next two items above, or one above the last', () => {
    expect(run(['a'], 'forward')).toEqual([
      { op: 'update', id: 'a', expectedRev: 2, patch: { z: 3.5 } }
    ])
    expect(run(['c'], 'forward')).toEqual([
      { op: 'update', id: 'c', expectedRev: 2, patch: { z: 10 } }
    ])
  })

  it('backward lands between the next two items below, or one below the first', () => {
    expect(run(['c'], 'backward')).toEqual([
      { op: 'update', id: 'c', expectedRev: 2, patch: { z: 1.5 } }
    ])
    expect(run(['b'], 'backward')).toEqual([
      { op: 'update', id: 'b', expectedRev: 2, patch: { z: 0 } }
    ])
  })

  it('sends nothing for an item already at the end it is sent to', () => {
    expect(run(['d'], 'front')).toEqual([])
    expect(run(['a'], 'back')).toEqual([])
    expect(run(['a'], 'backward')).toEqual([])
  })

  it('skips locked items', () => {
    expect(
      orderOps(
        [note('a', { z: 1, locked: true })],
        [note('a', { z: 1, locked: true }), note('b', { z: 2 })],
        'front'
      )
    ).toEqual([])
  })
})
