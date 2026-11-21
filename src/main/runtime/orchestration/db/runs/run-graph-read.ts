import type { OrchestrationDb } from '../orchestration-db'
import type { DispatchContextRow, MessageRow, TaskRow } from '../orchestration-records'
import { exposeUtcTimestamp } from '../utc-timestamp'
import {
  RUN_GRAPH_MESSAGE_LIMIT,
  type RunGraph,
  type RunGraphDispatch,
  type RunGraphMessage,
  type RunGraphTask
} from '../../../../../shared/orchestration/orchestration-run-graph'

type TaskGraphRow = Pick<
  TaskRow,
  'id' | 'parent_id' | 'task_title' | 'status' | 'deps' | 'created_at' | 'completed_at'
>
type DispatchGraphRow = Pick<
  DispatchContextRow,
  | 'id'
  | 'task_id'
  | 'status'
  | 'depth'
  | 'creator_dispatch_id'
  | 'assignee_handle'
  | 'assignee_pane_key'
  | 'created_at'
>
type MessageGraphRow = Pick<
  MessageRow,
  'id' | 'sequence' | 'type' | 'from_handle' | 'to_handle' | 'subject' | 'thread_id' | 'created_at'
>

// SQLite's datetime('now') has no offset; RPC readers get explicit UTC like every other reader.
function utc(timestamp: string): string {
  return exposeUtcTimestamp(timestamp) ?? timestamp
}

function parseDeps(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

// Served by idx_messages_run_visible_sequence, which holds no heartbeats.
export const RUN_GRAPH_MESSAGES_SQL = `SELECT id, sequence, type, from_handle, to_handle, subject, thread_id, created_at
  FROM messages WHERE run_id = ? AND type <> 'heartbeat'
  ORDER BY sequence DESC LIMIT ?`

/** One Run's tasks, dispatches and newest mail (no bodies), or null once the Run is gone. */
export function readRunGraph(db: OrchestrationDb, runId: string): RunGraph | null {
  const run = db.getRun(runId)
  if (!run) {
    return null
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the SELECT names exactly TaskGraphRow's columns.
  const taskRows = db.db
    .prepare(
      `SELECT id, parent_id, task_title, status, deps, created_at, completed_at
       FROM tasks WHERE run_id = ? ORDER BY created_at, rowid`
    )
    .all(runId) as TaskGraphRow[]
  const tasks: RunGraphTask[] = taskRows.map((row) => ({
    id: row.id,
    parentId: row.parent_id,
    title: row.task_title,
    status: row.status,
    deps: parseDeps(row.deps),
    createdAt: utc(row.created_at),
    completedAt: exposeUtcTimestamp(row.completed_at)
  }))
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the SELECT names exactly DispatchGraphRow's columns.
  const dispatchRows = db.db
    .prepare(
      `SELECT id, task_id, status, depth, creator_dispatch_id, assignee_handle, assignee_pane_key, created_at
       FROM dispatch_contexts WHERE run_id = ? ORDER BY created_at, rowid`
    )
    .all(runId) as DispatchGraphRow[]
  const dispatches: RunGraphDispatch[] = dispatchRows.map((row) => ({
    id: row.id,
    taskId: row.task_id,
    status: row.status,
    depth: row.depth,
    creatorDispatchId: row.creator_dispatch_id,
    assigneeHandle: row.assignee_handle,
    assigneePaneKey: row.assignee_pane_key,
    createdAt: utc(row.created_at)
  }))
  // Newest first, then oldest first for readers.
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the SELECT names exactly MessageGraphRow's columns.
  const messageRows = db.db
    .prepare(RUN_GRAPH_MESSAGES_SQL)
    .all(runId, RUN_GRAPH_MESSAGE_LIMIT) as MessageGraphRow[]
  const messages: RunGraphMessage[] = messageRows.toReversed().map((row) => ({
    id: row.id,
    sequence: row.sequence,
    type: row.type,
    from: row.from_handle,
    to: row.to_handle,
    subject: row.subject,
    threadId: row.thread_id,
    createdAt: utc(row.created_at)
  }))
  return {
    run: {
      id: run.id,
      objective: run.objective,
      coordinatorHandle: run.coordinator_handle,
      coordinatorPaneKey: run.coordinator_pane_key,
      createdAt: utc(run.created_at),
      updatedAt: utc(run.updated_at)
    },
    tasks,
    dispatches,
    messages
  }
}
