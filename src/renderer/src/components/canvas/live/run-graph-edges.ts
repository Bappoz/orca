import type { CanvasTarget } from '../../../../../shared/canvas/canvas-model'
import type { RunGraph } from '../../../../../shared/orchestration/orchestration-run-graph'
import { agentNodeId, taskNodeId } from './live-ids'
import type { LiveEdge, LiveEdgeType, MessagePulse } from './live-node-types'

type RunEdgeInput = {
  key: string
  target: CanvasTarget
  graph: RunGraph
  hasNode: (id: string) => boolean
  hidden: boolean
  pulses: MessagePulse[]
}

function edge(
  id: string,
  type: LiveEdgeType,
  source: string,
  target: string,
  hidden: boolean
): LiveEdge {
  return { id, type, source, target, hidden, data: { pulse: null } }
}

/** Dependency (task → task), dispatch (creator pane → assignee pane, first dispatch per pair),
 *  assignment (task → latest assignee pane) and message pulses for one Run. */
export function buildRunEdges({
  key,
  target,
  graph,
  hasNode,
  hidden,
  pulses
}: RunEdgeInput): LiveEdge[] {
  const edges: LiveEdge[] = []
  const taskIds = new Set(graph.tasks.map((t) => t.id))
  const node = (taskId: string): string => taskNodeId(target, graph.run.id, taskId)
  // Graph pane keys are the host's own; on the board they are node ids scoped to that host.
  const pane = (paneKey: string): string => agentNodeId(target, paneKey)
  for (const t of graph.tasks) {
    for (const dep of new Set(t.deps)) {
      if (dep !== t.id && taskIds.has(dep)) {
        edges.push(
          edge(`dep:${node(dep)}->${node(t.id)}`, 'canvasDependency', node(dep), node(t.id), hidden)
        )
      }
    }
  }

  const paneOfDispatch = new Map(graph.dispatches.map((d) => [d.id, d.assigneePaneKey]))
  const pairs = new Set<string>()
  for (const d of graph.dispatches) {
    const to = d.assigneePaneKey ? pane(d.assigneePaneKey) : null
    const fromKey = d.creatorDispatchId
      ? paneOfDispatch.get(d.creatorDispatchId)
      : graph.run.coordinatorPaneKey
    const from = fromKey ? pane(fromKey) : null
    if (
      !to ||
      !from ||
      from === to ||
      !hasNode(from) ||
      !hasNode(to) ||
      pairs.has(`${from}>${to}`)
    ) {
      continue
    }
    pairs.add(`${from}>${to}`)
    edges.push(edge(`dispatch:${key}:${d.id}`, 'canvasDispatch', from, to, hidden))
  }

  const assignee = new Map<string, { pane: string; createdAt: string }>()
  for (const d of graph.dispatches) {
    const seen = assignee.get(d.taskId)
    if (
      d.assigneePaneKey &&
      hasNode(pane(d.assigneePaneKey)) &&
      (!seen || seen.createdAt <= d.createdAt)
    ) {
      assignee.set(d.taskId, { pane: pane(d.assigneePaneKey), createdAt: d.createdAt })
    }
  }
  for (const [taskId, { pane: to }] of assignee) {
    if (taskIds.has(taskId)) {
      edges.push(edge(`assign:${node(taskId)}->${to}`, 'canvasAssign', node(taskId), to, hidden))
    }
  }

  for (const pulse of pulses) {
    const label = { id: pulse.id, label: pulse.type }
    const from = pane(pulse.fromPaneKey)
    const to = pane(pulse.toPaneKey)
    const carrier = edges.find(
      (e) =>
        e.type === 'canvasDispatch' &&
        ((e.source === from && e.target === to) || (e.source === to && e.target === from))
    )
    if (carrier) {
      carrier.data = { pulse: label }
    } else if (hasNode(from) && hasNode(to)) {
      const transient = edge(`pulse:${key}:${pulse.id}`, 'canvasMessage', from, to, hidden)
      transient.data = { pulse: label }
      edges.push(transient)
    }
  }
  return edges
}
