// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as XyflowReact from '@xyflow/react'
import { ReactFlowProvider } from '@xyflow/react'
import { cleanup, render, screen } from '@testing-library/react'
import { AppStateViewContext } from '@/store/retained-views/app-state-view'
import { TooltipProvider } from '@/components/ui/tooltip'
import { CanvasBoardIdContext } from '../../focus/canvas-board-id'
import { useCanvasLivePane } from '../../focus/canvas-live-pane'
import type { AgentCardData } from '../live-node-types'
import { fakeAppStateView, statusEntry } from '../live-view.test-fixture'

vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof XyflowReact>()
  return {
    ...actual,
    Handle: () => null,
    useViewportStore: <T,>(select: (s: { transform: [number, number, number] }) => T) =>
      select({ transform: [0, 0, 1] })
  }
})
vi.mock('./AgentCardMirror', () => ({ AgentCardMirror: () => null }))

const { AgentCardLive } = await import('./AgentCardLive')
const { EndedAgentCard } = await import('./EndedAgentCard')

afterEach(cleanup)

const PANE = 'tz:00000000-0000-4000-8000-0000000000aa'
const data: AgentCardData = {
  kind: 'agent',
  paneKey: PANE,
  runKey: null,
  itemId: null,
  itemRev: null,
  ended: false,
  endedAt: null,
  fallbackTitle: 'fallback',
  anchorsFrame: false,
  target: { kind: 'local' }
}

describe('last seen status', () => {
  it('records a status seen only while the card was live', () => {
    const row = statusEntry(PANE, { terminalTitle: 'Seen while live', agentType: 'claude' })
    const view = fakeAppStateView({
      agentStatusByPaneKey: { get: () => row, subscribe: () => () => {} },
      tabsByWorktree: { wt: [{ id: 'tz' }] },
      terminalLayoutsByTabId: {}
    })
    useCanvasLivePane.getState().open('b1', PANE)
    const live = render(
      <TooltipProvider>
        <AppStateViewContext.Provider value={view}>
          <CanvasBoardIdContext.Provider value="b1">
            <AgentCardLive nodeId={PANE} data={data} />
          </CanvasBoardIdContext.Provider>
        </AppStateViewContext.Provider>
      </TooltipProvider>
    )
    live.unmount()
    render(
      <ReactFlowProvider>
        <EndedAgentCard data={{ ...data, ended: true, endedAt: 0 }} />
      </ReactFlowProvider>
    )
    expect(screen.getByText('Seen while live')).toBeTruthy()
  })
})
