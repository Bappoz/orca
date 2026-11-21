import type { RunGraph } from '../../../../../shared/orchestration/orchestration-run-graph'

export type RunSummary = {
  state: 'running' | 'done' | 'failed'
  working: number
  waiting: number
  done: number
  failed: number
  elapsedMs: number
}

/** A Run has no status of its own in the graph; it is read from its tasks. */
export function summarizeRun(graph: RunGraph, now: number): RunSummary {
  const counts = { working: 0, waiting: 0, done: 0, failed: 0 }
  for (const task of graph.tasks) {
    switch (task.status) {
      case 'dispatched':
        counts.working += 1
        break
      case 'completed':
        counts.done += 1
        break
      case 'failed':
        counts.failed += 1
        break
      case 'pending':
      case 'ready':
      case 'blocked':
        counts.waiting += 1
        break
    }
  }
  const state =
    counts.failed > 0
      ? 'failed'
      : graph.tasks.length > 0 && counts.done === graph.tasks.length
        ? 'done'
        : 'running'
  const start = Date.parse(graph.run.createdAt)
  const end = state === 'running' ? now : Date.parse(graph.run.updatedAt)
  return { state, ...counts, elapsedMs: Math.max(0, end - start) }
}
