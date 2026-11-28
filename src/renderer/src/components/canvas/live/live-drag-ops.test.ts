import { describe, expect, it } from 'vitest'
import type { Node } from '@xyflow/react'
import { dragStopOps, relayoutRunOps } from './live-drag-ops'
import type { LiveNodeData } from './live-node-types'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { makeNote } from '../state/canvas-board.test-fixture'
import { buildWhiteboardNodes } from '../whiteboard/whiteboard-nodes'

function node(id: string, position: { x: number; y: number }, data: LiveNodeData): Node {
  return { id, position, data }
}
const agent = (
  overrides: Partial<Extract<LiveNodeData, { kind: 'agent' }>> = {}
): LiveNodeData => ({
  kind: 'agent',
  paneKey: 'tw:9',
  runKey: null,
  itemId: null,
  itemRev: null,
  ended: false,
  endedAt: null,
  fallbackTitle: 'tw:9',
  anchorsFrame: false,
  target: { kind: 'local' },
  ...overrides
})
const task: LiveNodeData = {
  kind: 'task',
  runKey: 'run:local:r1',
  taskId: 't1',
  title: 'T',
  status: 'pending',
  assigneePaneKey: null
}
const p = { x: 1, y: 1 }
const relative = (n: Node) => n.position

describe('dragStopOps', () => {
  it('moves a free pane item with its rev', () => {
    const free = node('tw:9', { x: 10.4, y: 20.6 }, agent({ itemId: 'ci_1', itemRev: 4 }))
    expect(dragStopOps([free], relative)).toEqual([
      { op: 'update', id: 'ci_1', expectedRev: 4, patch: { x: 10, y: 21 } }
    ])
  })

  it('pins a derived node, including a pane item inside a Run frame', () => {
    expect(dragStopOps([node('local:r1:t1', { x: 1, y: 2 }, task)], relative)).toEqual([
      { op: 'pin', nodeId: 'local:r1:t1', position: { x: 1, y: 2 } }
    ])
    const inFrame = node(
      'tw:9',
      { x: 3, y: 4 },
      agent({ itemId: 'ci_1', itemRev: 4, runKey: 'run:local:r1' })
    )
    expect(dragStopOps([inFrame], relative)).toEqual([
      { op: 'pin', nodeId: 'tw:9', position: { x: 3, y: 4 } }
    ])
  })

  it('moves the item of the coordinator that anchors its frame, in board coordinates', () => {
    const coordinator = node(
      'tc:c',
      { x: 24, y: 68 },
      agent({
        paneKey: 'tc:c',
        itemId: 'ci_c',
        itemRev: 7,
        runKey: 'run:local:r1',
        anchorsFrame: true
      })
    )
    expect(dragStopOps([coordinator], () => ({ x: 524.4, y: 368 }))).toEqual([
      { op: 'update', id: 'ci_c', expectedRev: 7, patch: { x: 524, y: 368 } }
    ])
  })

  it('persists every node of a multi-node drag in one batch', () => {
    const second = node('local:r1:t2', { x: 5, y: 6 }, { ...task, taskId: 't2' })
    expect(dragStopOps([node('local:r1:t1', { x: 1, y: 2 }, task), second], relative)).toEqual([
      { op: 'pin', nodeId: 'local:r1:t1', position: { x: 1, y: 2 } },
      { op: 'pin', nodeId: 'local:r1:t2', position: { x: 5, y: 6 } }
    ])
  })
})

describe('dragStopOps whiteboard nodes', () => {
  it('updates the item instead of pinning it', () => {
    const noteNode: Node = {
      id: 'n1',
      position: { x: 5, y: 5 },
      data: { kind: 'note', itemId: 'n1', rev: 2, markdown: '', color: 'default' }
    }
    expect(dragStopOps([noteNode], () => ({ x: 70.4, y: 80 }), [makeNote('n1', 9)])).toEqual([
      { op: 'update', id: 'n1', expectedRev: 2, patch: { x: 70, y: 80 } }
    ])
  })
})

describe('dragStopOps ink nodes', () => {
  it('updates a dragged stroke once, into the frame it lands in, and never pins it', () => {
    const stroke: Node = {
      id: 'i',
      position: { x: 0, y: 0 },
      data: { kind: 'ink', itemId: 'i', rev: 2, points: [[0, 0]] }
    }
    const items: CanvasItem[] = [
      { ...makeNote('f', 1), kind: 'frame', title: '', x: 100, y: 100, w: 400, h: 400 },
      { ...makeNote('i', 2), kind: 'ink', points: [[0, 0]], x: 0, y: 0, w: 10, h: 10 }
    ]
    expect(dragStopOps([stroke], () => ({ x: 200, y: 210 }), items)).toEqual([
      { op: 'update', id: 'i', expectedRev: 2, patch: { x: 200, y: 210, frameId: 'f' } }
    ])
  })
})

describe('dragStopOps arrow nodes', () => {
  it('translates free endpoints without geometry or pins, refusing bound and locked arrows', () => {
    const arrow: CanvasItem = {
      ...makeNote('a', 3),
      kind: 'arrow',
      label: '',
      from: { x: 100, y: 100 },
      to: { x: 0, y: 0 }
    }
    const nodes = buildWhiteboardNodes([arrow])
    expect(dragStopOps(nodes, () => ({ x: 20, y: 30 }), [{ ...arrow, rev: 9 }])).toEqual([
      {
        op: 'update',
        id: 'a',
        expectedRev: 3,
        patch: { from: { x: 120, y: 130 }, to: { x: 20, y: 30 } }
      }
    ])
    const bound: CanvasItem = { ...arrow, from: { itemId: 'n' } }
    expect(
      dragStopOps(
        buildWhiteboardNodes([bound, makeNote('n')]).filter((n) => n.id === 'a'),
        relative,
        [bound]
      )
    ).toEqual([])
    expect(dragStopOps(nodes, relative, [{ ...arrow, locked: true }])).toEqual([])
  })
})

describe('dragStopOps frame subtree', () => {
  it('does not duplicate an item the live path already moves', () => {
    const frameNode: Node = {
      id: 'f',
      position: { x: 0, y: 0 },
      data: { kind: 'frame', itemId: 'f', rev: 3, title: '' }
    }
    const pane = node('tw:9', { x: 60, y: 70 }, agent({ itemId: 'p', itemRev: 4 }))
    const items: CanvasItem[] = [
      { ...makeNote('f', 3), kind: 'frame', title: '', w: 400, h: 400 },
      {
        ...makeNote('p', 4),
        kind: 'pane',
        pane: { target: { kind: 'local' }, worktreeId: 'w', tabId: 't', paneKey: 'tw:9' },
        endedAt: null,
        frameId: 'f'
      }
    ]
    const ops = dragStopOps([frameNode, pane], (n) => n.position, items)
    expect(ops.filter((op) => op.op === 'update' && op.id === 'p')).toHaveLength(1)
  })
})

describe('relayoutRunOps', () => {
  it("clears only that Run's pins", () => {
    expect(
      relayoutRunOps({ pins: { 'run:local:r1': p, 'local:r1:t1': p, 'local:r2:t9': p } }, [
        'run:local:r1',
        'local:r1:t1',
        'tc:c'
      ])
    ).toEqual([
      { op: 'pin', nodeId: 'run:local:r1', position: null },
      { op: 'pin', nodeId: 'local:r1:t1', position: null }
    ])
  })

  it('sends nothing when the Run has no pins', () => {
    expect(relayoutRunOps({ pins: {} }, ['run:local:r1'])).toEqual([])
  })
})
