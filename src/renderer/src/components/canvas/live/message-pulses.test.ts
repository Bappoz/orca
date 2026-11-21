import { describe, expect, it } from 'vitest'
import { diffMessagePulses } from './message-pulses'
import { dispatch, graph, message } from './run-graph.test-fixture'

const NOW = 1000
const base = {
  run: { coordinatorPaneKey: 'tc:c', coordinatorHandle: 'h-c' },
  dispatches: [dispatch('d1', { assigneePaneKey: 'tw:1', assigneeHandle: 'h-1' })]
}
const seq3 = graph({ ...base, messages: [message('m3', { sequence: 3, type: 'dispatch' })] })

describe('diffMessagePulses', () => {
  it('pulses nothing on the first snapshot', () => {
    expect(diffMessagePulses(null, seq3, NOW)).toEqual([])
  })

  it('pulses new dispatch/worker_done/question/escalation/handoff messages between known panes', () => {
    const seq5 = graph({
      ...base,
      messages: [
        message('m3', { sequence: 3, type: 'dispatch' }),
        message('m4', { sequence: 4, type: 'heartbeat', from: 'h-1', to: 'h-c' }),
        message('m5', { sequence: 5, type: 'worker_done', from: 'h-1', to: 'h-c' }),
        message('m6', { sequence: 6, type: 'question', from: 'h-unknown', to: 'h-c' })
      ]
    })
    expect(diffMessagePulses(seq3, seq5, NOW)).toEqual([
      { id: 'm5', fromPaneKey: 'tw:1', toPaneKey: 'tc:c', type: 'worker_done', at: NOW }
    ])
  })

  it('resolves run: and dispatch: addresses, the forms the CLI sends', () => {
    const next = graph({
      ...base,
      messages: [
        message('m3', { sequence: 3, type: 'dispatch' }),
        message('m4', { sequence: 4, type: 'worker_done', from: 'h-1', to: 'run:r1' }),
        message('m5', { sequence: 5, type: 'question', from: 'run:r1', to: 'dispatch:d1' })
      ]
    })
    expect(
      diffMessagePulses(seq3, next, NOW).map((p) => [p.id, p.fromPaneKey, p.toPaneKey])
    ).toEqual([
      ['m4', 'tw:1', 'tc:c'],
      ['m5', 'tc:c', 'tw:1']
    ])
  })
})
