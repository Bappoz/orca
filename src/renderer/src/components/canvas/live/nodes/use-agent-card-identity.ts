import React from 'react'
import { useAgentStatus } from '@/runtime/agent-status/use-agent-status'
import { useAppStateValue } from '@/store/retained-views/app-state-view'
import type { AgentCardData } from '../live-node-types'
import { currentPaneKey } from '../pane-liveness'
import { rememberLastSeenStatus } from './EndedAgentCard'

type TabTitles = Record<
  string,
  readonly { id: string; title?: string; customTitle?: string | null }[]
>

/** The terminal tab's own title, for a pane whose status names nothing (a plain shell, or before
 *  its agent reports). Pane keys are `${tabId}:${leafId}`. */
export function tabTitleOf(tabsByWorktree: TabTitles | undefined, paneKey: string): string | null {
  const tabId = paneKey.slice(0, paneKey.indexOf(':'))
  for (const tabs of Object.values(tabsByWorktree ?? {})) {
    const tab = tabs.find((candidate) => candidate.id === tabId)
    if (tab) {
      return tab.customTitle || tab.title || null
    }
  }
  return null
}

/** The status row and display name of a card's pane. */
export function useAgentCardIdentity(data: AgentCardData) {
  // Status rows and tabs of this window are its own panes: a remote pane with the same key is
  // another terminal, so a remote card reads none of them.
  const local = data.target.kind === 'local'
  // A pane moved to another tab keeps its board key; its status and title live under the new one.
  const statusKey = useAppStateValue((s) =>
    local
      ? currentPaneKey(data.paneKey, {
          tabsByWorktree: s.tabsByWorktree,
          terminalLayoutsByTabId: s.terminalLayoutsByTabId
        })
      : null
  )
  const entry = useAgentStatus(statusKey)
  // Both card bodies record it, so an ended card shows what was last seen live or as a preview.
  React.useEffect(() => {
    if (entry && local) {
      rememberLastSeenStatus(data.paneKey, entry)
    }
  }, [data.paneKey, entry, local])
  const tabTitle = useAppStateValue((s) =>
    statusKey ? tabTitleOf(s.tabsByWorktree, statusKey) : null
  )
  const name =
    entry?.orchestration?.displayName ??
    entry?.orchestration?.taskTitle ??
    entry?.terminalTitle ??
    (data.fallbackTitle !== data.paneKey ? data.fallbackTitle : (tabTitle ?? data.paneKey))
  return { local, statusKey, entry, name }
}
