import type {
  RunGraph,
  RunGraphDispatch,
  RunGraphMessage,
  RunGraphRun,
  RunGraphTask
} from '../../../../../shared/orchestration/orchestration-run-graph'

export const T0 = '2026-11-20T10:00:00.000Z'

export function task(id: string, overrides: Partial<RunGraphTask> = {}): RunGraphTask {
  return {
    id,
    parentId: null,
    title: `Task ${id}`,
    status: 'pending',
    deps: [],
    createdAt: T0,
    completedAt: null,
    ...overrides
  }
}

export function dispatch(id: string, overrides: Partial<RunGraphDispatch> = {}): RunGraphDispatch {
  return {
    id,
    taskId: 't1',
    status: 'dispatched',
    depth: 1,
    creatorDispatchId: null,
    assigneeHandle: null,
    assigneePaneKey: null,
    createdAt: T0,
    ...overrides
  }
}

export function message(id: string, overrides: Partial<RunGraphMessage> = {}): RunGraphMessage {
  return {
    id,
    sequence: 1,
    type: 'status',
    from: 'h-c',
    to: 'h-1',
    subject: 's',
    threadId: null,
    createdAt: T0,
    ...overrides
  }
}

export function graph(
  parts: {
    run?: Partial<RunGraphRun>
    tasks?: RunGraphTask[]
    dispatches?: RunGraphDispatch[]
    messages?: RunGraphMessage[]
  } = {}
): RunGraph {
  return {
    run: {
      id: 'r1',
      objective: 'Ship it',
      coordinatorHandle: null,
      coordinatorPaneKey: null,
      createdAt: T0,
      updatedAt: T0,
      ...parts.run
    },
    tasks: parts.tasks ?? [],
    dispatches: parts.dispatches ?? [],
    messages: parts.messages ?? []
  }
}
