// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import React from 'react'
import { create } from 'zustand'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { AppStateViewContext, type AppStateView } from '@/store/retained-views/app-state-view'
import { makeBoard } from '../state/canvas-board.test-fixture'

const client = vi.hoisted(() => ({ applyOps: vi.fn(async () => ({})) }))
vi.mock('../state/canvas-board-client', () => client)

const { useEndedPanes } = await import('./use-ended-panes')

const UUID = '00000000-0000-4000-8000-000000000001'
const PANE = `t1:${UUID}`
const PANE_ID = `local|${UUID}`

function paneItem(endedAt: number | null = null): CanvasItem {
  return {
    id: 'ci_p',
    kind: 'pane',
    x: 0,
    y: 0,
    w: 280,
    h: 148,
    z: 0,
    frameId: null,
    author: { kind: 'user' },
    createdAt: 1,
    updatedAt: 1,
    rev: 2,
    pane: { target: { kind: 'local' }, worktreeId: 'wt', tabId: 't1', paneKey: PANE },
    endedAt
  }
}

type AppSlices = {
  workspaceSessionReady: boolean
  hydrationSucceeded: boolean
  tabsByWorktree: Record<string, { id: string }[]>
  terminalLayoutsByTabId: Record<string, unknown>
}
const app = create<AppSlices>()(() => ({
  workspaceSessionReady: false,
  hydrationSucceeded: true,
  tabsByWorktree: {},
  terminalLayoutsByTabId: {}
}))
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: useEndedPanes reads only these four slices.
const view = app as unknown as AppStateView
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <AppStateViewContext.Provider value={view}>{children}</AppStateViewContext.Provider>
)

beforeEach(() => {
  client.applyOps.mockClear()
  app.setState({
    workspaceSessionReady: false,
    hydrationSucceeded: true,
    tabsByWorktree: {},
    terminalLayoutsByTabId: {}
  })
})
afterEach(cleanup)

describe('useEndedPanes', () => {
  it('stamps endedAt once for a gone pane and not before hydration', () => {
    const board = makeBoard({ items: [paneItem()] })
    const { result, rerender } = renderHook(() => useEndedPanes(board, []), { wrapper })
    expect(result.current.size).toBe(0)
    expect(client.applyOps).not.toHaveBeenCalled()
    app.setState({ workspaceSessionReady: true, tabsByWorktree: { wt: [] } })
    rerender()
    rerender()
    expect(result.current.has(PANE_ID)).toBe(true)
    expect(client.applyOps).toHaveBeenCalledTimes(1)
    expect(client.applyOps).toHaveBeenCalledWith('b1', [
      { op: 'update', id: 'ci_p', expectedRev: 2, patch: { endedAt: expect.any(Number) } }
    ])
  })

  it('treats a stored endedAt as ended without writing', () => {
    const board = makeBoard({ items: [paneItem(123)] })
    const { result } = renderHook(() => useEndedPanes(board, []), { wrapper })
    expect(result.current.has(PANE_ID)).toBe(true)
    expect(client.applyOps).not.toHaveBeenCalled()
  })

  it('keeps a live pane off the set', () => {
    app.setState({ workspaceSessionReady: true, tabsByWorktree: { wt: [{ id: 't1' }] } })
    const { result } = renderHook(() => useEndedPanes(makeBoard({ items: [paneItem()] }), []), {
      wrapper
    })
    expect(result.current.size).toBe(0)
  })

  it('revives a card whose pane is live again, clearing the stored endedAt once', () => {
    app.setState({ workspaceSessionReady: true, tabsByWorktree: { wt: [{ id: 't1' }] } })
    const board = makeBoard({ items: [paneItem(123)] })
    const { result, rerender } = renderHook(() => useEndedPanes(board, []), { wrapper })
    rerender()
    expect(result.current.has(PANE_ID)).toBe(false)
    expect(client.applyOps).toHaveBeenCalledTimes(1)
    expect(client.applyOps).toHaveBeenCalledWith('b1', [
      { op: 'update', id: 'ci_p', expectedRev: 2, patch: { endedAt: null } }
    ])
  })

  it('writes nothing after a degraded restore that left the tabs on disk', () => {
    app.setState({ workspaceSessionReady: true, hydrationSucceeded: false, tabsByWorktree: {} })
    const { result } = renderHook(() => useEndedPanes(makeBoard({ items: [paneItem()] }), []), {
      wrapper
    })
    expect(result.current.size).toBe(0)
    expect(client.applyOps).not.toHaveBeenCalled()
  })

  it('ends a Run agent whose terminal is gone without writing anything', () => {
    app.setState({ workspaceSessionReady: true, tabsByWorktree: { wt: [] } })
    const runLeaf = UUID.replace('1', '7')
    const { result } = renderHook(() => useEndedPanes(makeBoard(), [`t7:${runLeaf}`]), { wrapper })
    expect(result.current.has(`local|${runLeaf}`)).toBe(true)
    expect(client.applyOps).not.toHaveBeenCalled()
  })

  it('retries the stamp after a transient failure, not after a stale rev', async () => {
    vi.useFakeTimers()
    client.applyOps.mockRejectedValueOnce(
      Object.assign(new Error('down'), { code: 'runtime_unavailable' })
    )
    app.setState({ workspaceSessionReady: true, tabsByWorktree: { wt: [] } })
    const board = makeBoard({ items: [paneItem()] })
    renderHook(() => useEndedPanes(board, []), { wrapper })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(client.applyOps).toHaveBeenCalledTimes(1)
    // The first retry waits the first backoff step (1 s), not a later one.
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(client.applyOps).toHaveBeenCalledTimes(2)
    client.applyOps.mockRejectedValueOnce(Object.assign(new Error('stale'), { code: 'stale_rev' }))
    vi.useRealTimers()
  })
})
