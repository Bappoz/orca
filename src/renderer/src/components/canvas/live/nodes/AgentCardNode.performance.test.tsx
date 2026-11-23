// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act, cleanup, render } from '@testing-library/react'
import type * as XyflowReact from '@xyflow/react'
import type * as AgentCardActions from '../session/agent-card-actions'
import type { AgentStatusEntry } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import { AppStateViewContext } from '@/store/retained-views/app-state-view'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { AgentCardData, LiveRunState } from '../live-node-types'
import { agentNodeProps, fakeAppStateView, statusEntry } from '../live-view.test-fixture'

type Transform = [number, number, number]
type ViewportSetter = { setState: (state: { transform: Transform }) => void }
const viewport = vi.hoisted((): { store: ViewportSetter | null } => ({ store: null }))
vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof XyflowReact>()
  const { create: createStore } = await import('zustand')
  const initial: [number, number, number] = [0, 0, 1]
  const store = createStore(() => ({ transform: initial }))
  viewport.store = store
  return {
    ...actual,
    Handle: () => null,
    useViewportStore: <T,>(select: (s: { transform: [number, number, number] }) => T) =>
      store(select)
  }
})

const worker = vi.hoisted(() => ({ ticks: new Set<(n: number) => void>(), footerRenders: 0 }))
vi.mock('@/runtime/agent-orchestration/worker-auto-close', async () => {
  const react = await import('react')
  return {
    setWorkerKeptOpen: vi.fn(),
    useWorkerAutoClose: () => {
      const [nowMs, setNowMs] = react.useState(0)
      worker.ticks.add(setNowMs)
      return { state: { kept: false, closesAt: 1 }, nowMs, keepOpen: vi.fn() }
    }
  }
})
vi.mock('../session/agent-card-actions', async (importOriginal) => {
  const actual = await importOriginal<typeof AgentCardActions>()
  return {
    ...actual,
    agentCardActions: (input: Parameters<typeof actual.agentCardActions>[0]) => {
      worker.footerRenders += 1
      return actual.agentCardActions(input)
    }
  }
})

const mirrorRenders = vi.hoisted(() => new Map<string, number>())
vi.mock('@/components/dashboard/terminal-preview/AgentTerminalPreview', () => ({
  AgentTerminalPreview: ({ ptyId }: { ptyId: string }) => {
    mirrorRenders.set(ptyId, (mirrorRenders.get(ptyId) ?? 0) + 1)
    return null
  }
}))

const gateCalls = vi.hoisted(() => vi.fn(async () => ({ gates: [] })))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: gateCalls }))
const { AgentCardGate } = await import('./AgentCardGate')
const { AgentCardNode } = await import('./AgentCardNode')
const { buildLiveLayer } = await import('../run-graph-adapter')
const { reuseStableNodes } = await import('../reuse-stable-nodes')
const { dispatch, graph, task } = await import('../run-graph.test-fixture')

afterEach(() => {
  cleanup()
  worker.ticks.clear()
  worker.footerRenders = 0
  mirrorRenders.clear()
})

const A = 'ta:00000000-0000-4000-8000-00000000000a'
const B = 'tb:00000000-0000-4000-8000-00000000000b'
const PTY_A = 'pty-a'
const PTY_B = 'pty-b'

function layoutOf(paneKey: string, ptyId: string) {
  const [, leafId] = paneKey.split(/:(.*)/s)
  return { root: { type: 'leaf' as const, leafId }, ptyIdsByLeafId: { [leafId]: ptyId } }
}

/** A status map with per-key listeners, the contract AcceptedAgentStatuses gives the cards. */
function statusMap(rows: Record<string, Partial<AgentStatusEntry>>) {
  const listeners = new Map<string, Set<() => void>>()
  const entries = new Map(
    Object.entries(rows).map(([key, patch]) => [key, statusEntry(key, patch)])
  )
  return {
    get: (key: string) => entries.get(key),
    subscribe: (key: string, listener: () => void) => {
      const set = listeners.get(key) ?? new Set()
      set.add(listener)
      listeners.set(key, set)
      return () => set.delete(listener)
    },
    notify: (key: string) => {
      for (const listener of listeners.get(key) ?? []) {
        listener()
      }
    },
    update: (key: string, patch: Partial<AgentStatusEntry>) => {
      entries.set(key, { ...(entries.get(key) ?? statusEntry(key)), ...patch })
      for (const listener of listeners.get(key) ?? []) {
        listener()
      }
    }
  }
}

function cardData(paneKey: string): AgentCardData {
  return {
    kind: 'agent',
    paneKey,
    runKey: null,
    itemId: null,
    itemRev: null,
    ended: false,
    endedAt: null,
    fallbackTitle: paneKey,
    anchorsFrame: false,
    target: { kind: 'local' }
  }
}

function renderCards(map: ReturnType<typeof statusMap>): Record<string, number> {
  const renders: Record<string, number> = { [A]: 0, [B]: 0 }
  const view = fakeAppStateView({
    agentStatusByPaneKey: map,
    tabsByWorktree: { wt1: [{ id: 'ta' }, { id: 'tb' }] },
    terminalLayoutsByTabId: { ta: layoutOf(A, PTY_A), tb: layoutOf(B, PTY_B) }
  })
  const dataA = cardData(A)
  const dataB = cardData(B)
  const props = agentNodeProps
  render(
    <TooltipProvider>
      <AppStateViewContext.Provider value={view}>
        <React.Profiler id={A} onRender={() => (renders[A] += 1)}>
          <AgentCardNode {...props(dataA)} />
        </React.Profiler>
        <React.Profiler id={B} onRender={() => (renders[B] += 1)}>
          <AgentCardNode {...props(dataB)} />
        </React.Profiler>
      </AppStateViewContext.Provider>
    </TooltipProvider>
  )
  return renders
}

const working: Partial<AgentStatusEntry> = { state: 'working', stateHistory: [] }

describe('agent card render contract', () => {
  it('fetches pending gates once for multiple cards in the same Run', async () => {
    gateCalls.mockClear()
    await act(async () => {
      render(
        <>
          <AgentCardGate runId="perf-run" taskId="task-a" />
          <AgentCardGate runId="perf-run" taskId="task-b" />
        </>
      )
    })
    expect(gateCalls).toHaveBeenCalledTimes(1)
  })

  it('re-renders only the card whose pane status changed', () => {
    const map = statusMap({ [A]: { ...working }, [B]: { ...working } })
    const renders = renderCards(map)
    const before = { ...renders }
    act(() => map.update(B, { toolName: 'Bash', toolInput: 'ls' }))
    expect(renders[A]).toBe(before[A])
    expect(renders[B]).toBe(before[B] + 1)
    expect(mirrorRenders.get(PTY_A)).toBe(1)
    expect(mirrorRenders.get(PTY_B)).toBe(1)
  })

  it('status updates re-render the card each time and never the mounted mirror', () => {
    const map = statusMap({ [A]: { ...working }, [B]: { ...working } })
    const renders = renderCards(map)
    expect(mirrorRenders.get(PTY_A)).toBe(1)
    const before = { ...renders }
    const updates = 3
    for (let i = 0; i < updates; i += 1) {
      act(() => map.update(A, { toolName: 'Bash', toolInput: `ls ${i}` }))
    }
    expect(renders[A]).toBe(before[A] + updates)
    expect(renders[B]).toBe(before[B])
    expect(mirrorRenders.get(PTY_A)).toBe(1)
    expect(mirrorRenders.get(PTY_B)).toBe(1)
  })

  it('an unchanged status snapshot re-renders neither the card nor the mirror', () => {
    const map = statusMap({ [A]: { ...working }, [B]: { ...working } })
    const renders = renderCards(map)
    const before = { ...renders }
    act(() => map.notify(A))
    expect(renders).toEqual(before)
    expect(mirrorRenders.get(PTY_A)).toBe(1)
  })

  it('crossing the compact threshold re-renders each card once; zooming inside a band re-renders none', () => {
    const renders = renderCards(statusMap({ [A]: { ...working }, [B]: { ...working } }))
    const before = { ...renders }
    act(() => viewport.store!.setState({ transform: [10, 20, 0.8] }))
    expect(renders).toEqual(before)
    act(() => viewport.store!.setState({ transform: [10, 20, 0.3] }))
    expect(renders).toEqual({ [A]: before[A] + 1, [B]: before[B] + 1 })
  })

  it('a worker card’s countdown clock re-renders the keep-open button, never the footer', () => {
    act(() => viewport.store!.setState({ transform: [0, 0, 1] }))
    const view = fakeAppStateView({
      agentStatusByPaneKey: statusMap({ [A]: { ...working } }),
      tabsByWorktree: { wt1: [{ id: 'ta' }] },
      terminalLayoutsByTabId: { ta: layoutOf(A, PTY_A) },
      runtimeAgentOrchestrationByPaneKey: { [A]: { dispatchId: 'dispatch-1' } }
    })
    render(
      <TooltipProvider>
        <AppStateViewContext.Provider value={view}>
          <AgentCardNode {...agentNodeProps(cardData(A))} />
        </AppStateViewContext.Provider>
      </TooltipProvider>
    )
    expect(worker.ticks.size).toBe(1)
    const before = worker.footerRenders
    for (let n = 1; n <= 3; n += 1) {
      act(() => worker.ticks.forEach((tick) => tick(n)))
    }
    expect(worker.footerRenders).toBe(before)
  })

  it('rebuilding the layer from an identical snapshot reuses every node', () => {
    const g = graph({
      run: { coordinatorPaneKey: A },
      tasks: [task('t1'), task('t2', { deps: ['t1'] })],
      dispatches: [dispatch('d1', { taskId: 't1', assigneePaneKey: B })]
    })
    const input = (runGraph: typeof g) => ({
      board: {
        items: [],
        pins: {},
        runs: [
          {
            target: { kind: 'local' as const },
            runId: 'r1',
            state: 'bound' as const,
            source: 'manual' as const
          }
        ]
      },
      runs: {
        'run:local:r1': { status: 'live', graph: runGraph, pulses: [] } satisfies LiveRunState
      },
      endedPaneKeys: new Set<string>(),
      collapsedRunKeys: new Set<string>()
    })
    const first = buildLiveLayer(input(g), 0).nodes
    const second = buildLiveLayer(input(structuredClone(g)), 0).nodes
    expect(reuseStableNodes(first, second)).toBe(first)
  })
})
