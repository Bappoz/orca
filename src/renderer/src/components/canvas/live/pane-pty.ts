import type { TerminalPaneLayoutNode } from '../../../../../shared/workspace-layout/terminal-tab-types'
import { parsePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { currentPaneKey, type PaneLivenessState } from './pane-liveness'

export type PanePtyState = Pick<PaneLivenessState, 'tabsByWorktree'> & {
  terminalLayoutsByTabId: Record<
    string,
    { root?: TerminalPaneLayoutNode | null; ptyIdsByLeafId?: Record<string, string> } | undefined
  >
}

export type LivePaneLocation = {
  worktreeId: string
  tabId: string
  paneKey: string
  ptyId: string
}

export type PaneTabLocation = Omit<LivePaneLocation, 'ptyId'>

/** The tab holding a board pane in this window now (a moved pane answers under its new tab); null when no tab is open. */
export function paneTabLocation(paneKey: string, state: PanePtyState): PaneTabLocation | null {
  const key = currentPaneKey(paneKey, state)
  const parsed = parsePaneKey(key)
  if (!parsed) {
    return null
  }
  const worktreeId = Object.entries(state.tabsByWorktree ?? {}).find(([, tabs]) =>
    tabs.some((tab) => tab.id === parsed.tabId)
  )?.[0]
  return worktreeId ? { worktreeId, tabId: parsed.tabId, paneKey: key } : null
}

/** Like paneTabLocation, but null until the pane has a pty to mirror. */
export function livePaneLocation(paneKey: string, state: PanePtyState): LivePaneLocation | null {
  const tab = paneTabLocation(paneKey, state)
  const parsed = tab ? parsePaneKey(tab.paneKey) : null
  const ptyId = parsed
    ? (state.terminalLayoutsByTabId ?? {})[parsed.tabId]?.ptyIdsByLeafId?.[parsed.leafId]
    : undefined
  return tab && ptyId ? { ...tab, ptyId } : null
}
