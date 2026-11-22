// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { AgentStatusEntry } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import { AppStateViewContext, type AppStateView } from '@/store/retained-views/app-state-view'
import { fakeAppStateView, statusEntry } from '../live-view.test-fixture'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AgentCardBody } from './AgentCardNode'

vi.mock('./AgentCardMirror', () => ({
  AgentCardMirror: ({ ptyId }: { ptyId: string }) => <div data-testid="mirror">{ptyId}</div>
}))
import type { AgentCardData } from '../live-node-types'

afterEach(cleanup)

const LEAF = '00000000-0000-4000-8000-000000000001'
const PANE = `ta:${LEAF}`

function statusView(rows: Record<string, Partial<AgentStatusEntry>>): AppStateView {
  // Built once: a status read must return the same row object until it changes.
  const entries = new Map(
    Object.entries(rows).map(([key, patch]) => [key, statusEntry(key, patch)])
  )
  const map = { get: (key: string) => entries.get(key), subscribe: () => () => {} }
  return fakeAppStateView({
    agentStatusByPaneKey: map,
    tabsByWorktree: { wt: [{ id: 'ta', title: 'zsh', customTitle: 'coordinator' }] },
    terminalLayoutsByTabId: {
      ta: { root: { type: 'leaf', leafId: LEAF }, ptyIdsByLeafId: { [LEAF]: 'pty-a' } }
    }
  })
}

const data: AgentCardData = {
  kind: 'agent',
  paneKey: PANE,
  runKey: null,
  itemId: null,
  itemRev: null,
  ended: false,
  endedAt: null,
  fallbackTitle: 'Parser task',
  anchorsFrame: false,
  target: { kind: 'local' }
}

function renderCard(
  rows: Record<string, Partial<AgentStatusEntry>>,
  compact: boolean,
  card: AgentCardData = data
): void {
  const view = statusView(rows)
  render(
    <TooltipProvider>
      <AppStateViewContext.Provider value={view}>
        <AgentCardBody data={card} compact={compact} />
      </AppStateViewContext.Provider>
    </TooltipProvider>
  )
}

const working: Partial<AgentStatusEntry> = {
  state: 'working',
  agentType: 'claude',
  toolName: 'Edit',
  toolInput: 'a.ts',
  lastAssistantMessage: 'Done with a.ts',
  stateHistory: []
}

describe('AgentCardBody', () => {
  it('shows the tool line and the last message at normal zoom', () => {
    renderCard({ [PANE]: working }, false)
    expect(screen.getByText('Edit: a.ts')).toBeTruthy()
    expect(screen.getByText('Done with a.ts')).toBeTruthy()
    expect(screen.getByText('Parser task')).toBeTruthy()
  })

  it('shows only the name and state when compact', () => {
    renderCard({ [PANE]: working }, true)
    expect(screen.queryByText('Edit: a.ts')).toBeNull()
    expect(screen.queryByText('Done with a.ts')).toBeNull()
    expect(screen.getByText('Parser task')).toBeTruthy()
  })

  it('never shows the local status of a pane key on a remote card', () => {
    // This window's status rows are its own panes; a remote pane with the same key is another terminal.
    renderCard({ [PANE]: working }, false, {
      ...data,
      target: { kind: 'environment', environmentId: 'e1' }
    })
    expect(screen.queryByText('Edit: a.ts')).toBeNull()
    expect(screen.queryByText('Done with a.ts')).toBeNull()
    expect(screen.queryByText('coordinator')).toBeNull()
    expect(screen.getByText('No status yet')).toBeTruthy()
    expect(screen.getByText('Parser task')).toBeTruthy()
  })

  it('says "No status yet" when the pane has no status row', () => {
    renderCard({}, false)
    expect(screen.getByText('No status yet')).toBeTruthy()
  })

  it('names a pane without status by its terminal tab title, not its pane key', () => {
    const view = statusView({})
    render(
      <TooltipProvider>
        <AppStateViewContext.Provider value={view}>
          <AgentCardBody data={{ ...data, fallbackTitle: PANE }} compact={false} />
        </AppStateViewContext.Provider>
      </TooltipProvider>
    )
    expect(screen.getByText('coordinator')).toBeTruthy()
    expect(screen.queryByText(PANE)).toBeNull()
  })

  it('mirrors the terminal of a local card with a pty when not compact', () => {
    renderCard({ [PANE]: working }, false)
    expect(screen.getByTestId('mirror').textContent).toBe('pty-a')
  })

  it('shows no mirror when compact', () => {
    renderCard({ [PANE]: working }, true)
    expect(screen.queryByTestId('mirror')).toBeNull()
  })

  it('says a remote card has no preview instead of mirroring', () => {
    renderCard({ [PANE]: working }, false, {
      ...data,
      target: { kind: 'environment', environmentId: 'e1' }
    })
    expect(screen.queryByTestId('mirror')).toBeNull()
    expect(
      screen.getByText('Terminal preview is only available for terminals on this computer.')
    ).toBeTruthy()
  })
})
