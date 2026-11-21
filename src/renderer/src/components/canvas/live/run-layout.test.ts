import { describe, expect, it } from 'vitest'
import { layoutRun } from './run-layout'
import { runKey, taskNodeId, canvasTargetKey } from './live-ids'
import { dispatch, graph, task } from './run-graph.test-fixture'

describe('layoutRun', () => {
  it('puts the coordinator in column 0 and workers by depth', () => {
    const g = graph({
      run: { coordinatorPaneKey: 'tc:c' },
      dispatches: [
        dispatch('d1', { assigneePaneKey: 'tw:1', depth: 1 }),
        dispatch('d2', { assigneePaneKey: 'tw:2', depth: 2 })
      ]
    })
    const l = layoutRun(g, new Set(['tc:c', 'tw:1', 'tw:2']))
    expect(l.agents.get('tc:c')!.x).toBeLessThan(l.agents.get('tw:1')!.x)
    expect(l.agents.get('tw:1')!.x).toBeLessThan(l.agents.get('tw:2')!.x)
    expect(l.coordinatorPaneKey).toBe('tc:c')
  })

  it('gives a slot only to the panes this Run owns', () => {
    const g = graph({ dispatches: [dispatch('d1', { assigneePaneKey: 'tw:1' })] })
    expect(layoutRun(g, new Set()).agents.size).toBe(0)
  })

  it('places tasks by dependency depth below the agent lane', () => {
    const g = graph({
      run: { coordinatorPaneKey: 'tc:c' },
      tasks: [task('a'), task('b', { deps: ['a'] }), task('c', { deps: ['b'] })]
    })
    const l = layoutRun(g, new Set(['tc:c']))
    expect(l.tasks.get('a')!.x).toBeLessThan(l.tasks.get('b')!.x)
    expect(l.tasks.get('b')!.x).toBeLessThan(l.tasks.get('c')!.x)
    expect(l.tasks.get('a')!.y).toBeGreaterThan(l.agents.get('tc:c')!.y)
  })

  it('terminates on a dependency cycle and ignores unknown deps', () => {
    const g = graph({ tasks: [task('a', { deps: ['b'] }), task('b', { deps: ['a', 'ghost'] })] })
    const l = layoutRun(g, new Set())
    expect(l.tasks.size).toBe(2)
  })

  it('orders a column by creation time, then id', () => {
    const g = graph({
      tasks: [
        task('z', { createdAt: '2026-01-01T00:00:01Z' }),
        task('y', { createdAt: '2026-01-01T00:00:01Z' }),
        task('x', { createdAt: '2026-01-01T00:00:00Z' })
      ]
    })
    const l = layoutRun(g, new Set())
    const byRow = [...l.tasks.entries()].sort((p, q) => p[1].y - q[1].y).map(([id]) => id)
    expect(byRow).toEqual(['x', 'y', 'z'])
  })

  it('sizes the frame around its content', () => {
    const l = layoutRun(graph({ tasks: [task('a')] }), new Set())
    const a = l.tasks.get('a')!
    expect(l.size.w).toBeGreaterThan(a.x)
    expect(l.size.h).toBeGreaterThan(a.y)
  })

  it('lays out a long dependency chain without recursion limits', () => {
    const tasks = Array.from({ length: 5000 }, (_, i) =>
      task(`t${i}`, { deps: i === 0 ? [] : [`t${i - 1}`] })
    )
    expect(layoutRun(graph({ tasks }), new Set()).tasks.size).toBe(5000)
  })
})

describe('live ids', () => {
  it('builds stable ids', () => {
    expect(canvasTargetKey({ kind: 'local' })).toBe('local')
    expect(runKey({ kind: 'local' }, 'r1')).toBe('run:local:r1')
    expect(taskNodeId({ kind: 'environment', environmentId: 'e1' }, 'r1', 't1')).toBe(
      'env:e1:r1:t1'
    )
  })
})
