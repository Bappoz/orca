import type {
  CanvasBoard,
  CanvasItem,
  CanvasTarget
} from '../../../../../shared/canvas/canvas-model'
import type { RunGraph } from '../../../../../shared/orchestration/orchestration-run-graph'
import { agentNodeId, paneIdentity, runKey, taskNodeId } from './live-ids'
import type { LiveEdge, LiveNode, LiveRunState } from './live-node-types'
import { AGENT_CARD, RUN_FRAME_MIN, TASK_CARD, layoutRun } from './run-layout'
import { buildRunEdges } from './run-graph-edges'
import { summarizeRun } from './run-summary'

const FRAME_GAP = 80
const LOADING: LiveRunState = { status: 'loading', graph: null, pulses: [] }

export type LiveLayerInput = {
  board: Pick<CanvasBoard, 'items' | 'pins' | 'runs'>
  runs: Readonly<Record<string, LiveRunState>>
  /** paneIdentity(target, paneKey) of every pane whose card shows as ended. */
  endedPaneKeys: ReadonlySet<string>
  collapsedRunKeys: ReadonlySet<string>
}

type PaneItem = Extract<CanvasItem, { kind: 'pane' }>
type BoundRun = { key: string; binding: CanvasBoard['runs'][number]; state: LiveRunState }

function panesOf(graph: RunGraph): string[] {
  const panes = graph.run.coordinatorPaneKey ? [graph.run.coordinatorPaneKey] : []
  for (const d of graph.dispatches) {
    if (d.assigneePaneKey) {
      panes.push(d.assigneePaneKey)
    }
  }
  return panes
}

/** Oldest Run first; Runs without a graph yet keep binding order after them. */
function boundRuns(input: LiveLayerInput): BoundRun[] {
  return input.board.runs
    .filter((binding) => binding.state === 'bound')
    .map((binding) => {
      const key = runKey(binding.target, binding.runId)
      return { key, binding, state: input.runs[key] ?? LOADING }
    })
    .map((run, index) => ({ run, index }))
    .sort((a, b) => {
      const x = a.run.state.graph?.run.createdAt
      const y = b.run.state.graph?.run.createdAt
      return x && y
        ? x < y
          ? -1
          : x > y
            ? 1
            : a.index - b.index
        : x
          ? -1
          : y
            ? 1
            : a.index - b.index
    })
    .map(({ run }) => run)
}

/** The derived live layer: one frame per bound Run with its agents and tasks, plus free pane
 *  items. Never persisted; positions come from pins, a coordinator's pane item, or the layout. */
export function buildLiveLayer(
  input: LiveLayerInput,
  now: number
): { nodes: LiveNode[]; edges: LiveEdge[] } {
  const { pins, items } = input.board
  // Panes match by host and stable leaf (paneIdentity): a tab move keeps the match, another host never does.
  const paneItems = new Map<string, PaneItem>()
  for (const item of items) {
    if (item.kind === 'pane') {
      const identity = paneIdentity(item.pane.target, item.pane.paneKey)
      if (!paneItems.has(identity)) {
        paneItems.set(identity, item)
      }
    }
  }
  const runs = boundRuns(input)
  const owner = new Map<string, { runKey: string; paneKey: string }>()
  for (const run of runs) {
    for (const pane of run.state.graph ? panesOf(run.state.graph) : []) {
      const identity = paneIdentity(run.binding.target, pane)
      if (!owner.has(identity)) {
        owner.set(identity, { runKey: run.key, paneKey: pane })
      }
    }
  }
  const agentData = (
    target: CanvasTarget,
    paneKey: string,
    key: string | null,
    fallbackTitle: string,
    anchorsFrame = false
  ) => {
    const identity = paneIdentity(target, paneKey)
    const item = paneItems.get(identity)
    return {
      kind: 'agent' as const,
      target,
      paneKey,
      runKey: key,
      itemId: item?.id ?? null,
      itemRev: item?.rev ?? null,
      ended: input.endedPaneKeys.has(identity),
      endedAt: item?.endedAt ?? null,
      fallbackTitle,
      anchorsFrame
    }
  }

  const nodes: LiveNode[] = []
  let freeBottom = 0
  for (const [identity, item] of paneItems) {
    const paneKey = item.pane.paneKey
    if (!owner.has(identity)) {
      freeBottom = Math.max(freeBottom, item.y + item.h)
      nodes.push({
        id: agentNodeId(item.pane.target, paneKey),
        type: 'canvasAgent',
        position: { x: item.x, y: item.y },
        width: AGENT_CARD.w,
        height: AGENT_CARD.h,
        data: agentData(item.pane.target, paneKey, null, paneKey)
      })
    }
  }

  const edges: LiveEdge[] = []
  let stackY = nodes.length > 0 ? freeBottom + FRAME_GAP : 0
  const nodeIds = new Set(nodes.map((n) => n.id))
  for (const { key, binding, state } of runs) {
    const graph = state.graph
    const owned = new Set([...owner.values()].filter((o) => o.runKey === key).map((o) => o.paneKey))
    const layout = graph ? layoutRun(graph, owned) : null
    const size = layout?.size ?? RUN_FRAME_MIN
    const coordinatorKey = layout?.coordinatorPaneKey ?? null
    const coordinatorItem = coordinatorKey
      ? paneItems.get(paneIdentity(binding.target, coordinatorKey))
      : undefined
    const coordinatorSlot = coordinatorKey ? layout?.agents.get(coordinatorKey) : undefined
    let position = pins[key]
    if (!position && coordinatorKey && coordinatorItem && coordinatorSlot) {
      const slot = pins[agentNodeId(binding.target, coordinatorKey)] ?? coordinatorSlot
      position = { x: coordinatorItem.x - slot.x, y: coordinatorItem.y - slot.y }
    }
    const anchored = !pins[key] && Boolean(position)
    if (!position) {
      position = { x: 0, y: stackY }
      stackY += size.h + FRAME_GAP
    }
    const collapsed = input.collapsedRunKeys.has(key)
    nodes.push({
      id: key,
      type: 'canvasRun',
      position,
      width: size.w,
      // A collapsed frame shrinks to its header row; its children stay laid out for expand.
      height: collapsed ? RUN_FRAME_MIN.h : size.h,
      data: {
        kind: 'run',
        runKey: key,
        target: binding.target,
        runId: binding.runId,
        objective: graph?.run.objective ?? null,
        status: state.status,
        summary: graph ? summarizeRun(graph, now) : null,
        collapsed
      }
    })
    if (!graph || !layout) {
      continue
    }
    const titleOf = new Map<string, string>()
    for (const d of graph.dispatches) {
      const title = graph.tasks.find((t) => t.id === d.taskId)?.title
      if (d.assigneePaneKey && title && !titleOf.has(d.assigneePaneKey)) {
        titleOf.set(d.assigneePaneKey, title)
      }
    }
    for (const [paneKey, slot] of layout.agents) {
      const id = agentNodeId(binding.target, paneKey)
      nodeIds.add(id)
      nodes.push({
        id,
        type: 'canvasAgent',
        parentId: key,
        hidden: collapsed,
        position: pins[id] ?? slot,
        width: AGENT_CARD.w,
        height: AGENT_CARD.h,
        data: agentData(
          binding.target,
          paneKey,
          key,
          titleOf.get(paneKey) ?? paneKey,
          anchored && paneKey === layout.coordinatorPaneKey
        )
      })
    }
    const latestAssignee = new Map<string, string>()
    for (const d of [...graph.dispatches].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))) {
      if (d.assigneePaneKey) {
        latestAssignee.set(d.taskId, d.assigneePaneKey)
      }
    }
    for (const t of graph.tasks) {
      const id = taskNodeId(binding.target, binding.runId, t.id)
      nodeIds.add(id)
      nodes.push({
        id,
        type: 'canvasTask',
        parentId: key,
        hidden: collapsed,
        position: pins[id] ?? layout.tasks.get(t.id) ?? { x: 0, y: 0 },
        width: TASK_CARD.w,
        height: TASK_CARD.h,
        data: {
          kind: 'task',
          runKey: key,
          taskId: t.id,
          title: t.title ?? t.id,
          status: t.status,
          assigneePaneKey: latestAssignee.get(t.id) ?? null
        }
      })
    }
    edges.push(
      ...buildRunEdges({
        key,
        target: binding.target,
        graph,
        hasNode: (id) => nodeIds.has(id),
        hidden: collapsed,
        pulses: state.pulses
      })
    )
  }
  return { nodes, edges }
}
