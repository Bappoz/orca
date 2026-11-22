import { describe, expect, it } from 'vitest'
import type {
  CanvasBoard,
  CanvasItem,
  CanvasTarget
} from '../../../../../shared/canvas/canvas-model'
import type { RunGraph } from '../../../../../shared/orchestration/orchestration-run-graph'
import { buildLiveLayer, type LiveLayerInput } from './run-graph-adapter'
import type { LiveRunState } from './live-node-types'
import { dispatch, graph, task } from './run-graph.test-fixture'
import { RUN_FRAME_MIN } from './run-layout'

const NOW = Date.parse('2026-11-20T10:05:00.000Z')
const R1 = 'run:local:r1'

function live(g: RunGraph, pulses: LiveRunState['pulses'] = []): LiveRunState {
  return { status: 'live', graph: g, pulses }
}

function paneItem(
  paneKey: string,
  at: { x: number; y: number } = { x: 0, y: 0 },
  target: CanvasTarget = { kind: 'local' }
): CanvasItem {
  return {
    id: `ci_${paneKey}`,
    kind: 'pane',
    ...at,
    w: 320,
    h: 260,
    z: 0,
    frameId: null,
    author: { kind: 'user' },
    createdAt: 1,
    updatedAt: 1,
    rev: 2,
    pane: { target, worktreeId: 'wt', tabId: paneKey.split(':')[0], paneKey },
    endedAt: null
  }
}

function binding(
  runId: string,
  state: 'bound' | 'detached' = 'bound'
): CanvasBoard['runs'][number] {
  return { target: { kind: 'local' }, runId, state, source: 'manual' }
}

function input(parts: {
  items?: CanvasItem[]
  pins?: CanvasBoard['pins']
  runs?: Record<string, LiveRunState>
  bindings?: CanvasBoard['runs']
  ended?: string[]
  collapsed?: string[]
}): LiveLayerInput {
  const runs = parts.runs ?? {}
  return {
    board: {
      items: parts.items ?? [],
      pins: parts.pins ?? {},
      runs: parts.bindings ?? Object.keys(runs).map((key) => binding(key.split(':').at(-1)!))
    },
    runs,
    endedPaneKeys: new Set(parts.ended ?? []),
    collapsedRunKeys: new Set(parts.collapsed ?? [])
  }
}

const g1 = graph({
  run: { coordinatorPaneKey: 'tc:c', coordinatorHandle: 'h-c' },
  tasks: [task('t1')],
  dispatches: [dispatch('d1', { taskId: 't1', assigneePaneKey: 'tw:1', assigneeHandle: 'h-1' })]
})

function byId<T extends { id: string }>(list: T[], id: string): T {
  const found = list.find((entry) => entry.id === id)
  if (!found) {
    throw new Error(`missing ${id}: ${list.map((entry) => entry.id).join(', ')}`)
  }
  return found
}

describe('buildLiveLayer', () => {
  it('draws a frame, agent and task nodes for a bound Run', () => {
    const { nodes } = buildLiveLayer(input({ runs: { [R1]: live(g1) } }), NOW)
    expect(nodes.map((n) => n.id).sort()).toEqual(['local:r1:t1', R1, 'tc:c', 'tw:1'].sort())
    expect(byId(nodes, 'tw:1').parentId).toBe(R1)
    expect(nodes.findIndex((n) => n.id === R1)).toBe(0)
  })

  it('keeps one node per pane when a pane item is also a worker or coordinates two Runs', () => {
    const g2 = graph({
      run: { id: 'r2', coordinatorPaneKey: 'tw:1', createdAt: '2026-11-20T11:00:00.000Z' },
      tasks: [task('t9')]
    })
    const { nodes } = buildLiveLayer(
      input({
        items: [paneItem('tw:1')],
        runs: { [R1]: live(g1), 'run:local:r2': live(g2) }
      }),
      NOW
    )
    const ids = nodes.map((n) => n.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(byId(nodes, 'tw:1').parentId).toBe(R1)
  })

  it('applies pins relative to the frame and falls back to the layout without them', () => {
    const pinned = buildLiveLayer(
      input({ pins: { 'local:r1:t1': { x: 5, y: 7 } }, runs: { [R1]: live(g1) } }),
      NOW
    )
    expect(byId(pinned.nodes, 'local:r1:t1').position).toEqual({ x: 5, y: 7 })
    const unpinned = buildLiveLayer(input({ runs: { [R1]: live(g1) } }), NOW)
    expect(byId(unpinned.nodes, 'local:r1:t1').position).not.toEqual({ x: 5, y: 7 })
  })

  it("anchors the frame on the coordinator's pane item", () => {
    const { nodes } = buildLiveLayer(
      input({ items: [paneItem('tc:c', { x: 400, y: 300 })], runs: { [R1]: live(g1) } }),
      NOW
    )
    const frame = byId(nodes, R1)
    const coordinator = byId(nodes, 'tc:c')
    expect({
      x: frame.position.x + coordinator.position.x,
      y: frame.position.y + coordinator.position.y
    }).toEqual({ x: 400, y: 300 })
  })

  it('stacks frames below free items', () => {
    const { nodes } = buildLiveLayer(
      input({ items: [paneItem('tf:free', { x: 0, y: 100 })], runs: { [R1]: live(g1) } }),
      NOW
    )
    expect(byId(nodes, R1).position.y).toBeGreaterThanOrEqual(100 + 260)
    expect(byId(nodes, 'tf:free').position).toEqual({ x: 0, y: 100 })
    expect(byId(nodes, 'tf:free').parentId).toBeUndefined()
  })

  it('renders a frame alone for an unsupported or missing Run', () => {
    const { nodes } = buildLiveLayer(
      input({ runs: { [R1]: { status: 'unsupported', graph: null, pulses: [] } } }),
      NOW
    )
    expect(nodes).toHaveLength(1)
    expect(nodes[0].data).toMatchObject({ kind: 'run', status: 'unsupported', summary: null })
  })

  it('renders a loading frame for a bound Run with no state yet', () => {
    const { nodes } = buildLiveLayer(input({ bindings: [binding('r1')] }), NOW)
    expect(nodes[0].data).toMatchObject({ kind: 'run', status: 'loading' })
  })

  it('skips detached bindings and adds no agent for a dispatch without a pane', () => {
    const headless = graph({ tasks: [task('t1')], dispatches: [dispatch('d1', { taskId: 't1' })] })
    expect(
      buildLiveLayer(
        input({ bindings: [binding('r1', 'detached')], runs: { [R1]: live(g1) } }),
        NOW
      ).nodes
    ).toEqual([])
    const ids = buildLiveLayer(input({ runs: { [R1]: live(headless) } }), NOW).nodes.map(
      (n) => n.id
    )
    expect(ids.sort()).toEqual(['local:r1:t1', R1].sort())
  })

  it('draws dependency, dispatch and assignment edges', () => {
    const g = graph({
      run: { coordinatorPaneKey: 'tc:c' },
      tasks: [task('a'), task('b', { deps: ['a', 'ghost'] })],
      dispatches: [
        dispatch('d1', { taskId: 'a', assigneePaneKey: 'tw:1' }),
        dispatch('d2', { taskId: 'b', assigneePaneKey: 'tw:2', creatorDispatchId: 'd1', depth: 2 })
      ]
    })
    const { edges } = buildLiveLayer(input({ runs: { [R1]: live(g) } }), NOW)
    expect(edges.map((e) => e.id).sort()).toEqual(
      [
        'dep:local:r1:a->local:r1:b',
        `dispatch:${R1}:d1`,
        `dispatch:${R1}:d2`,
        'assign:local:r1:a->tw:1',
        'assign:local:r1:b->tw:2'
      ].sort()
    )
    expect(byId(edges, `dispatch:${R1}:d1`)).toMatchObject({ source: 'tc:c', target: 'tw:1' })
    expect(byId(edges, `dispatch:${R1}:d2`)).toMatchObject({ source: 'tw:1', target: 'tw:2' })
  })

  it('puts a pulse on the edge between the two panes, or on a transient message edge', () => {
    const pulse = {
      id: 'm5',
      fromPaneKey: 'tw:1',
      toPaneKey: 'tc:c',
      type: 'worker_done',
      at: NOW
    } as const
    const onEdge = buildLiveLayer(input({ runs: { [R1]: live(g1, [pulse]) } }), NOW)
    expect(byId(onEdge.edges, `dispatch:${R1}:d1`).data).toEqual({
      pulse: { id: 'm5', label: 'worker_done' }
    })
    const g = graph({
      run: { coordinatorPaneKey: 'tc:c' },
      dispatches: [
        dispatch('d1', { assigneePaneKey: 'tw:1' }),
        dispatch('d2', { assigneePaneKey: 'tw:2' })
      ]
    })
    const sideways = { ...pulse, fromPaneKey: 'tw:1', toPaneKey: 'tw:2', type: 'handoff' } as const
    const transient = buildLiveLayer(input({ runs: { [R1]: live(g, [sideways]) } }), NOW)
    expect(byId(transient.edges, `pulse:${R1}:m5`)).toMatchObject({
      type: 'canvasMessage',
      source: 'tw:1',
      target: 'tw:2'
    })
  })

  it('marks ended panes from the input set', () => {
    const { nodes } = buildLiveLayer(input({ items: [paneItem('tx:1')], ended: ['local|1'] }), NOW)
    expect(nodes[0].data).toMatchObject({
      kind: 'agent',
      ended: true,
      itemId: 'ci_tx:1',
      itemRev: 2
    })
  })

  it("hides a collapsed Run's children and edges", () => {
    const { nodes, edges } = buildLiveLayer(
      input({ runs: { [R1]: live(g1) }, collapsed: [R1] }),
      NOW
    )
    expect(nodes.filter((n) => n.id !== R1).every((n) => n.hidden)).toBe(true)
    expect(edges.every((e) => e.hidden)).toBe(true)
    expect(byId(nodes, R1).height).toBe(RUN_FRAME_MIN.h)
  })

  it('matches a pane item moved to another tab to its Run agent by leaf', () => {
    const moved = graph({ run: { coordinatorPaneKey: 'tB:leaf-c' }, tasks: [task('t1')] })
    const { nodes } = buildLiveLayer(
      input({
        items: [paneItem('tA:leaf-c', { x: 400, y: 300 })],
        runs: { [R1]: live(moved) },
        ended: ['local|leaf-c']
      }),
      NOW
    )
    const ids = nodes.map((n) => n.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).not.toContain('tA:leaf-c')
    const coordinator = byId(nodes, 'tB:leaf-c')
    expect(coordinator.data).toMatchObject({
      itemId: 'ci_tA:leaf-c',
      anchorsFrame: true,
      ended: true
    })
    const frame = byId(nodes, R1)
    expect(frame.position.x + coordinator.position.x).toBe(400)
  })

  it('marks only the anchoring coordinator', () => {
    const { nodes } = buildLiveLayer(
      input({ items: [paneItem('tw:1')], runs: { [R1]: live(g1) } }),
      NOW
    )
    expect(byId(nodes, 'tw:1').data).toMatchObject({ anchorsFrame: false })
  })

  it('keeps a remote pane item and a local Run agent with the same pane key as two nodes', () => {
    const remote = paneItem('tw:1', { x: 900, y: 0 }, { kind: 'environment', environmentId: 'e1' })
    const { nodes } = buildLiveLayer(input({ items: [remote], runs: { [R1]: live(g1) } }), NOW)
    const ids = nodes.map((n) => n.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(byId(nodes, 'tw:1').parentId).toBe(R1)
    expect(byId(nodes, 'tw:1').data).toMatchObject({ itemId: null, target: { kind: 'local' } })
    const free = byId(nodes, 'env:e1|tw:1')
    expect(free.parentId).toBeUndefined()
    expect(free.position).toEqual({ x: 900, y: 0 })
    expect(free.data).toMatchObject({
      itemId: 'ci_tw:1',
      paneKey: 'tw:1',
      target: { kind: 'environment', environmentId: 'e1' }
    })
  })

  it('gives the same Run on two hosts its own agent nodes, pins and edges', () => {
    const remoteRun = 'run:env:e1:r1'
    const { nodes, edges } = buildLiveLayer(
      input({
        pins: { 'tw:1': { x: 5, y: 7 } },
        runs: { [R1]: live(g1), [remoteRun]: live(g1) },
        bindings: [
          binding('r1'),
          {
            target: { kind: 'environment', environmentId: 'e1' },
            runId: 'r1',
            state: 'bound',
            source: 'manual'
          }
        ]
      }),
      NOW
    )
    const ids = nodes.map((n) => n.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(byId(nodes, 'env:e1|tw:1').parentId).toBe(remoteRun)
    expect(byId(nodes, 'env:e1|tc:c').parentId).toBe(remoteRun)
    // a pin belongs to one host's node only
    expect(byId(nodes, 'tw:1').position).toEqual({ x: 5, y: 7 })
    expect(byId(nodes, 'env:e1|tw:1').position).not.toEqual({ x: 5, y: 7 })
    const remoteEdges = edges.filter(
      (e) => e.source.startsWith('env:e1') || e.target.startsWith('env:e1')
    )
    expect(remoteEdges.map((e) => [e.type, e.source, e.target])).toEqual(
      expect.arrayContaining([
        ['canvasDispatch', 'env:e1|tc:c', 'env:e1|tw:1'],
        ['canvasAssign', 'env:e1:r1:t1', 'env:e1|tw:1']
      ])
    )
    const edgeIds = edges.map((e) => e.id)
    expect(new Set(edgeIds).size).toBe(edgeIds.length)
  })

  it('never merges a remote pane item with a local Run agent of the same leaf', () => {
    const remote = paneItem(
      'tr:leaf-x',
      { x: 400, y: 300 },
      { kind: 'environment', environmentId: 'e1' }
    )
    const local = graph({ run: { coordinatorPaneKey: 'tl:leaf-x' }, tasks: [task('t1')] })
    const { nodes } = buildLiveLayer(
      input({ items: [remote], runs: { [R1]: live(local) }, ended: ['env:e1|leaf-x'] }),
      NOW
    )
    expect(byId(nodes, 'tl:leaf-x').data).toMatchObject({
      itemId: null,
      anchorsFrame: false,
      ended: false
    })
    expect(byId(nodes, 'env:e1|tr:leaf-x').parentId).toBeUndefined()
    expect(byId(nodes, 'env:e1|tr:leaf-x').data).toMatchObject({
      itemId: 'ci_tr:leaf-x',
      ended: true
    })
  })
})
