// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as XyflowReact from '@xyflow/react'
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { AppStateViewContext } from '@/store/retained-views/app-state-view'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useTerminalPortals } from '@/components/terminal/portal-host/terminal-portal-host'
import { requestBackgroundTerminalWorktreeMount } from '@/components/terminal/workspace-mounting/background-terminal-worktree-mount'
import { useCanvasLivePane } from '../../focus/canvas-live-pane'
import { CanvasBoardIdContext } from '../../focus/canvas-board-id'
import type { AgentCardData } from '../live-node-types'
import { agentNodeProps, fakeAppStateView } from '../live-view.test-fixture'

const viewportZoom = vi.hoisted(() => ({ current: 1 }))
vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof XyflowReact>()
  return {
    ...actual,
    Handle: () => null,
    useViewportStore: <T,>(select: (s: { transform: [number, number, number] }) => T) =>
      select({ transform: [0, 0, viewportZoom.current] })
  }
})
vi.mock('./AgentCardMirror', () => ({ AgentCardMirror: () => null }))
vi.mock('@/components/terminal/workspace-mounting/background-terminal-worktree-mount', () => ({
  requestBackgroundTerminalWorktreeMount: vi.fn()
}))

const { AgentCardNode } = await import('./AgentCardNode')

const LEAF_A = '00000000-0000-4000-8000-00000000000a'
const LEAF_B = '00000000-0000-4000-8000-00000000000b'

function card(tab: string, leaf: string): AgentCardData {
  return {
    kind: 'agent',
    paneKey: `${tab}:${leaf}`,
    runKey: null,
    itemId: null,
    itemRev: null,
    ended: false,
    endedAt: null,
    fallbackTitle: tab,
    anchorsFrame: false,
    target: { kind: 'local' }
  }
}
const A = card('ta', LEAF_A)
const B = card('tb', LEAF_B)

const view = fakeAppStateView({
  agentStatusByPaneKey: { get: () => undefined, subscribe: () => () => {} },
  tabsByWorktree: { wt: [{ id: 'ta' }, { id: 'tb' }] },
  terminalLayoutsByTabId: {}
})

function Board(): React.JSX.Element {
  return (
    <TooltipProvider>
      <AppStateViewContext.Provider value={view}>
        <CanvasBoardIdContext.Provider value="b1">
          <AgentCardNode {...agentNodeProps(A)} />
          <AgentCardNode {...agentNodeProps(B)} />
        </CanvasBoardIdContext.Provider>
      </AppStateViewContext.Provider>
    </TooltipProvider>
  )
}

beforeEach(() => {
  useCanvasLivePane.getState().close()
  viewportZoom.current = 1
  vi.mocked(requestBackgroundTerminalWorktreeMount).mockClear()
})
afterEach(cleanup)

function canvasTargets() {
  return renderHook(() => useTerminalPortals('canvas')).result
}

describe('live agent card', () => {
  it('publishes one canvas target for the live card and none after close', () => {
    const targets = canvasTargets()
    render(<Board />)
    expect(targets.current).toEqual([])
    act(() => useCanvasLivePane.getState().open('b1', A.paneKey))
    expect(targets.current).toHaveLength(1)
    expect(targets.current[0]).toMatchObject({
      slotId: 'canvas',
      worktreeId: 'wt',
      tabId: 'ta',
      paneKey: A.paneKey,
      active: true
    })
    act(() => useCanvasLivePane.getState().close())
    expect(targets.current).toEqual([])
  })

  it('replaces the target when another card goes live', () => {
    const targets = canvasTargets()
    render(<Board />)
    act(() => useCanvasLivePane.getState().open('b1', A.paneKey))
    act(() => useCanvasLivePane.getState().open('b1', B.paneKey))
    expect(targets.current.map((target) => target.paneKey)).toEqual([B.paneKey])
  })

  it('clears the target when the live card unmounts', () => {
    const targets = canvasTargets()
    const { unmount } = render(<Board />)
    act(() => useCanvasLivePane.getState().open('b1', A.paneKey))
    unmount()
    expect(targets.current).toEqual([])
  })

  it('asks for a background mount of a tab that is not mounted, and shows the placeholder', () => {
    render(<Board />)
    act(() => useCanvasLivePane.getState().open('b1', A.paneKey))
    expect(requestBackgroundTerminalWorktreeMount).toHaveBeenCalledWith({
      worktreeId: 'wt',
      tabIds: ['ta']
    })
    expect(screen.getByText('Opening terminal…')).toBeTruthy()
  })

  it('returns to the preview from the close button', () => {
    render(<Board />)
    act(() => useCanvasLivePane.getState().open('b1', A.paneKey))
    fireEvent.click(screen.getByRole('button', { name: 'Return to preview' }))
    expect(useCanvasLivePane.getState().live).toBeNull()
  })

  it('leaves Escape on the return button to the canvas shortcuts', () => {
    render(<Board />)
    act(() => useCanvasLivePane.getState().open('b1', A.paneKey))
    const button = screen.getByRole('button', { name: 'Return to preview' })
    expect(button.closest('[data-canvas-node-controls]')).toBeNull()
  })

  it('keeps pointer and wheel events inside the terminal body from React Flow, not the header', () => {
    const targets = canvasTargets()
    const seen: string[] = []
    const { container } = render(<Board />)
    const ancestor = container
    for (const type of ['pointerdown', 'mousedown', 'wheel', 'dblclick']) {
      ancestor.addEventListener(type, () => seen.push(type))
    }
    act(() => useCanvasLivePane.getState().open('b1', A.paneKey))
    const body = targets.current[0]?.target
    expect(body).toBeDefined()
    for (const type of ['pointerdown', 'mousedown', 'wheel', 'dblclick']) {
      body?.dispatchEvent(new Event(type, { bubbles: true }))
    }
    expect(seen).toEqual([])
    screen
      .getByRole('button', { name: 'Return to preview' })
      .dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(seen).toEqual(['pointerdown'])
  })

  it('does not go live for the same node id on another board', () => {
    const targets = canvasTargets()
    render(<Board />)
    act(() => useCanvasLivePane.getState().open('b2', A.paneKey))
    expect(targets.current).toEqual([])
    expect(screen.queryByRole('button', { name: 'Return to preview' })).toBeNull()
  })

  it('keeps the terminal surface at net scale 1 inside a zoomed viewport', () => {
    viewportZoom.current = 0.5
    const targets = canvasTargets()
    render(<Board />)
    act(() => useCanvasLivePane.getState().open('b1', A.paneKey))
    const style = targets.current[0]?.target.style
    expect(style?.transform).toBe('scale(2)')
    expect(style?.width).toBe('50%')
    expect(style?.height).toBe('50%')
    expect(style?.transformOrigin).toBe('top left')
  })

  it('applies no transform at zoom 1', () => {
    const targets = canvasTargets()
    render(<Board />)
    act(() => useCanvasLivePane.getState().open('b1', A.paneKey))
    const style = targets.current[0]?.target.style
    expect(style?.transform).toBe('')
    expect(style?.width).toBe('100%')
  })
})
