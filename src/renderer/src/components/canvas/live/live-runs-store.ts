import { create } from 'zustand'
import type { RunGraphFrame } from '../../../../../shared/orchestration/orchestration-run-graph'
import type { LiveRunState, LiveRunStatus } from './live-node-types'
import { PULSE_MS, diffMessagePulses } from './message-pulses'

type LiveRunsState = {
  /** Keyed by `runKey(target, runId)`; session-only, never persisted. */
  runs: Record<string, LiveRunState>
  collapsed: Record<string, true>
}

type LiveRunsActions = {
  applyRunFrame: (key: string, frame: RunGraphFrame, now: number) => void
  markRun: (key: string, status: Exclude<LiveRunStatus, 'live'>) => void
  dropRun: (key: string) => void
  expirePulses: (key: string, now: number) => void
  toggleCollapsed: (key: string) => void
}

const EMPTY: LiveRunState = { status: 'loading', graph: null, pulses: [] }

export const useLiveRunsStore = create<LiveRunsState & LiveRunsActions>()((set) => {
  const update = (key: string, next: (current: LiveRunState) => LiveRunState): void =>
    set((state) => ({ runs: { ...state.runs, [key]: next(state.runs[key] ?? EMPTY) } }))
  return {
    runs: {},
    collapsed: {},
    applyRunFrame: (key, frame, now) =>
      update(key, (current) => {
        if (frame.type === 'end') {
          return { ...current, status: 'reconnecting' }
        }
        if (!frame.graph) {
          return { status: 'missing', graph: null, pulses: [] }
        }
        const kept = current.pulses.filter((pulse) => now - pulse.at < PULSE_MS)
        return {
          status: 'live',
          graph: frame.graph,
          pulses: [...kept, ...diffMessagePulses(current.graph, frame.graph, now)]
        }
      }),
    markRun: (key, status) =>
      update(key, (current) =>
        status === 'missing' || status === 'unsupported'
          ? { status, graph: null, pulses: [] }
          : { ...current, status }
      ),
    dropRun: (key) =>
      set((state) => {
        const { [key]: _gone, ...runs } = state.runs
        return { runs }
      }),
    expirePulses: (key, now) =>
      set((state) => {
        const current = state.runs[key]
        const pulses = current?.pulses.filter((pulse) => now - pulse.at < PULSE_MS)
        return current && pulses && pulses.length !== current.pulses.length
          ? { runs: { ...state.runs, [key]: { ...current, pulses } } }
          : state
      }),
    toggleCollapsed: (key) =>
      set((state) => {
        const { [key]: open, ...rest } = state.collapsed
        return { collapsed: open ? rest : { ...rest, [key]: true } }
      })
  }
})
