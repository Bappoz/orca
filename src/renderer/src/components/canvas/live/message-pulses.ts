import type {
  RunGraph,
  RunGraphMessageType
} from '../../../../../shared/orchestration/orchestration-run-graph'
import type { MessagePulse } from './live-node-types'

export const PULSE_MESSAGE_TYPES: ReadonlySet<RunGraphMessageType> = new Set([
  'dispatch',
  'worker_done',
  'question',
  'escalation',
  'handoff'
])
export const PULSE_MS = 1200

/** Message address → pane key, from what the graph itself knows. Senders and recipients are terminal
 *  handles or the CLI's addresses: `run:<id>` is the Run's coordinator, `dispatch:<id>` its assignee. */
function paneByAddress(graph: RunGraph): Map<string, string> {
  const map = new Map<string, string>()
  const { id, coordinatorHandle, coordinatorPaneKey } = graph.run
  if (coordinatorPaneKey) {
    map.set(`run:${id}`, coordinatorPaneKey)
    if (coordinatorHandle) {
      map.set(coordinatorHandle, coordinatorPaneKey)
    }
  }
  for (const d of graph.dispatches) {
    if (d.assigneePaneKey) {
      map.set(`dispatch:${d.id}`, d.assigneePaneKey)
      if (d.assigneeHandle) {
        map.set(d.assigneeHandle, d.assigneePaneKey)
      }
    }
  }
  return map
}

/** Messages that landed since `previous`; the first snapshot of a stream is a baseline, never a pulse. */
export function diffMessagePulses(
  previous: RunGraph | null,
  next: RunGraph,
  now: number
): MessagePulse[] {
  if (!previous) {
    return []
  }
  const baseline = previous.messages.reduce((max, m) => Math.max(max, m.sequence), 0)
  const panes = paneByAddress(next)
  const pulses: MessagePulse[] = []
  for (const m of next.messages) {
    const fromPaneKey = panes.get(m.from)
    const toPaneKey = panes.get(m.to)
    if (m.sequence > baseline && PULSE_MESSAGE_TYPES.has(m.type) && fromPaneKey && toPaneKey) {
      pulses.push({ id: m.id, fromPaneKey, toPaneKey, type: m.type, at: now })
    }
  }
  return pulses
}
