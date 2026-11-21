import { beforeEach, describe, expect, it } from 'vitest'
import { useLiveRunsStore } from './live-runs-store'
import { PULSE_MS } from './message-pulses'
import { dispatch, graph, message } from './run-graph.test-fixture'

const K = 'run:local:r1'
const base = {
  run: { coordinatorPaneKey: 'tc:c', coordinatorHandle: 'h-c' },
  dispatches: [dispatch('d1', { assigneePaneKey: 'tw:1', assigneeHandle: 'h-1' })]
}
const g1 = graph(base)
const gSeq3 = graph({ ...base, messages: [message('m3', { sequence: 3 })] })
const gSeq5 = graph({
  ...base,
  messages: [
    message('m3', { sequence: 3 }),
    message('m5', { sequence: 5, type: 'worker_done', from: 'h-1', to: 'h-c' })
  ]
})

const s = () => useLiveRunsStore.getState()

beforeEach(() => useLiveRunsStore.setState(useLiveRunsStore.getInitialState(), true))

describe('live runs store', () => {
  it('keeps the last graph while reconnecting', () => {
    s().applyRunFrame(K, { type: 'snapshot', graph: g1 }, 0)
    s().markRun(K, 'reconnecting')
    expect(s().runs[K]).toMatchObject({ status: 'reconnecting', graph: g1 })
  })

  it('treats an ended stream as reconnecting with the graph kept', () => {
    s().applyRunFrame(K, { type: 'snapshot', graph: g1 }, 0)
    s().applyRunFrame(K, { type: 'end' }, 1)
    expect(s().runs[K]).toMatchObject({ status: 'reconnecting', graph: g1 })
  })

  it('marks a Run missing on a null snapshot', () => {
    s().applyRunFrame(K, { type: 'snapshot', graph: g1 }, 0)
    s().applyRunFrame(K, { type: 'snapshot', graph: null }, 1)
    expect(s().runs[K]).toMatchObject({ status: 'missing', graph: null })
  })

  it('adds pulses from the second snapshot on and expires them', () => {
    s().applyRunFrame(K, { type: 'snapshot', graph: gSeq3 }, 0)
    expect(s().runs[K].pulses).toHaveLength(0)
    s().applyRunFrame(K, { type: 'snapshot', graph: gSeq5 }, 10)
    expect(s().runs[K].pulses).toHaveLength(1)
    s().expirePulses(K, 10 + PULSE_MS - 1)
    expect(s().runs[K].pulses).toHaveLength(1)
    s().expirePulses(K, 10 + PULSE_MS)
    expect(s().runs[K].pulses).toHaveLength(0)
  })

  it('does not pulse again after a reconnect replays the same messages', () => {
    s().applyRunFrame(K, { type: 'snapshot', graph: gSeq3 }, 0)
    s().markRun(K, 'reconnecting')
    s().applyRunFrame(K, { type: 'snapshot', graph: gSeq3 }, 5)
    expect(s().runs[K].pulses).toHaveLength(0)
  })

  it('forgets a dropped Run and toggles collapse per Run', () => {
    s().applyRunFrame(K, { type: 'snapshot', graph: g1 }, 0)
    s().dropRun(K)
    expect(s().runs[K]).toBeUndefined()
    s().toggleCollapsed(K)
    expect(s().collapsed[K]).toBe(true)
    s().toggleCollapsed(K)
    expect(s().collapsed[K]).toBeUndefined()
  })
})
