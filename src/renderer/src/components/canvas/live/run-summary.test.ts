import { describe, expect, it } from 'vitest'
import { summarizeRun } from './run-summary'
import { T0, graph, task } from './run-graph.test-fixture'

const NOW = Date.parse(T0) + 90_000

describe('summarizeRun', () => {
  it('counts tasks by status while running', () => {
    const s = summarizeRun(
      graph({
        tasks: [
          task('a', { status: 'completed' }),
          task('b', { status: 'dispatched' }),
          task('c', { status: 'blocked' })
        ]
      }),
      NOW
    )
    expect(s).toMatchObject({ state: 'running', working: 1, waiting: 1, done: 1, failed: 0 })
    expect(s.elapsedMs).toBe(90_000)
  })

  it('is failed when any task failed and done when every task completed', () => {
    expect(summarizeRun(graph({ tasks: [task('a', { status: 'failed' })] }), NOW).state).toBe(
      'failed'
    )
    const done = summarizeRun(
      graph({
        run: { updatedAt: '2026-11-20T10:00:30.000Z' },
        tasks: [task('a', { status: 'completed' })]
      }),
      NOW
    )
    expect(done).toMatchObject({ state: 'done', elapsedMs: 30_000 })
  })

  it('is running with no tasks yet', () => {
    expect(summarizeRun(graph(), NOW).state).toBe('running')
  })
})
