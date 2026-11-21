import type { CanvasTarget } from '../../../../../shared/canvas/canvas-model'
import type { TerminalPaneLayoutNode } from '../../../../../shared/workspace-layout/terminal-tab-types'
import { collectLeafIds } from '../../../../../shared/workspace-layout/terminal-topology/terminal-pane-layout-tree'
import { parsePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'

export type PaneLivenessState = {
  workspaceSessionReady: boolean
  hydrationSucceeded: boolean
  tabsByWorktree: Record<string, readonly { id: string }[]>
  terminalLayoutsByTabId: Record<string, { root?: TerminalPaneLayoutNode | null } | undefined>
}

/** Open tabs and the terminal leaves they hold; build once per store change, query per pane. */
export type OpenPanes = {
  tabs: ReadonlySet<string>
  leaves: ReadonlySet<string>
  laidOutTabs: ReadonlySet<string>
}

export function openPanesOf(state: PaneLivenessState): OpenPanes {
  const tabs = new Set<string>()
  const leaves = new Set<string>()
  const laidOutTabs = new Set<string>()
  for (const list of Object.values(state.tabsByWorktree)) {
    for (const tab of list) {
      tabs.add(tab.id)
      const root = state.terminalLayoutsByTabId[tab.id]?.root
      if (root) {
        laidOutTabs.add(tab.id)
        for (const leaf of collectLeafIds(root)) {
          leaves.add(leaf)
        }
      }
    }
  }
  return { tabs, leaves, laidOutTabs }
}

/** Whether a pane still has its terminal, matched by its stable leaf so a pane moved to another tab
 *  stays live. `unknown` before tabs hydrate, after a degraded restore (tabs are still on disk) and
 *  for remote panes, whose tabs this window does not own: none of those may end a card. */
export function paneLiveness(
  ref: { target: CanvasTarget; paneKey: string },
  state: PaneLivenessState,
  open: OpenPanes = openPanesOf(state)
): 'live' | 'gone' | 'unknown' {
  const parsed = parsePaneKey(ref.paneKey)
  if (
    !state.workspaceSessionReady ||
    state.hydrationSucceeded === false ||
    ref.target.kind !== 'local' ||
    !parsed
  ) {
    return 'unknown'
  }
  if (open.leaves.has(parsed.leafId)) {
    return 'live'
  }
  // A tab without a layout snapshot yet is a single pane under its own id.
  return open.tabs.has(parsed.tabId) && !open.laidOutTabs.has(parsed.tabId) ? 'live' : 'gone'
}

/** The key a pane answers to now: a pane moved to another tab keeps its leaf but its status and
 *  title follow the new tab. Unchanged when its own tab still holds it or no open tab does. */
export function currentPaneKey(
  paneKey: string,
  state: Pick<PaneLivenessState, 'tabsByWorktree' | 'terminalLayoutsByTabId'>
): string {
  const parsed = parsePaneKey(paneKey)
  if (!parsed) {
    return paneKey
  }
  const layouts = state.terminalLayoutsByTabId ?? {}
  const tabs = Object.values(state.tabsByWorktree ?? {}).flat()
  const open = new Set(tabs.map((tab) => tab.id))
  const holds = (tabId: string): boolean => {
    const root = layouts[tabId]?.root
    return (
      open.has(tabId) &&
      (root ? collectLeafIds(root).includes(parsed.leafId) : tabId === parsed.tabId)
    )
  }
  if (holds(parsed.tabId)) {
    return paneKey
  }
  const tab = tabs.find((candidate) => holds(candidate.id))
  return tab ? `${tab.id}:${parsed.leafId}` : paneKey
}
