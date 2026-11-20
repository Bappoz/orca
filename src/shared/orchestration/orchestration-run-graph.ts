/** A Run's live shape for views that draw it (Agents Canvas): read by `orchestration.runGraph`,
 *  pushed by `orchestration.runGraphSubscribe`. Bodies and payloads stay out so a long Run stays small. */

/** Newest messages a graph carries; older traffic is reachable through `orchestration check`. */
export const RUN_GRAPH_MESSAGE_LIMIT = 100

// Mirrors the orchestration database's CHECK constraints; the reader assigns its rows to these.
export type RunGraphTaskStatus =
  | 'pending'
  | 'ready'
  | 'dispatched'
  | 'completed'
  | 'failed'
  | 'blocked'
export type RunGraphMessageType =
  | 'status'
  | 'dispatch'
  | 'worker_done'
  | 'merge_ready'
  | 'escalation'
  | 'handoff'
  | 'decision_gate'
  | 'question'
  | 'heartbeat'

export type RunGraphRun = {
  id: string
  objective: string
  coordinatorHandle: string | null
  coordinatorPaneKey: string | null
  createdAt: string
  updatedAt: string
}

export type RunGraphTask = {
  id: string
  parentId: string | null
  title: string | null
  status: RunGraphTaskStatus
  deps: string[]
  createdAt: string
  completedAt: string | null
}

export type RunGraphDispatch = {
  id: string
  taskId: string
  status: string
  depth: number
  creatorDispatchId: string | null
  assigneeHandle: string | null
  assigneePaneKey: string | null
  createdAt: string
}

export type RunGraphMessage = {
  id: string
  sequence: number
  type: RunGraphMessageType
  from: string
  to: string
  subject: string
  threadId: string | null
  createdAt: string
}

export type RunGraph = {
  run: RunGraphRun
  tasks: RunGraphTask[]
  dispatches: RunGraphDispatch[]
  messages: RunGraphMessage[]
}

/** `graph: null` once the Run is gone; `end` when the stream closes. */
export type RunGraphFrame = { type: 'snapshot'; graph: RunGraph | null } | { type: 'end' }
