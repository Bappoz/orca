import { useMemo } from 'react'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import { newAgentPromptOutcome } from '@/lib/agent-session/launch/prompt/new-agent-prompt-outcome'
import { useAgentDetectionTargetForWorktree } from '@/lib/agent-session/launch/inventory/useAgentDetectionTarget'
import { getResolvedExecutionHostIdForWorktree } from '@/lib/workspace/ownership/resolved-worktree-execution-host'
import { requestBackgroundTerminalWorktreeMount } from '@/components/terminal/workspace-mounting/background-terminal-worktree-mount'
import { hasRegisteredRuntimeTerminalTab } from '@/runtime/hosted-terminals/mounted-surfaces/mounted-terminal-tab-registry'
import { useAgentLaunchPickerInventory } from '@/components/agent/use-agent-launch-picker-inventory'
import { useNewTabAgentMenuRows } from '@/components/agent/launch-menu/use-new-tab-agent-menu-rows'
import {
  buildTabAgentLaunchOptionsFromRows,
  matchingAgentLaunchOptions,
  type TabAgentLaunchOption
} from '@/components/tab-bar/create-entry/tab-agent-launch-options'
import { agentPickerFreshLaunchInputs } from '../../../../../shared/agent-launch/picker/agent-launch-picker'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { makePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { collectLeafIds } from '../../../../../shared/workspace-layout/terminal-topology/terminal-pane-layout-tree'
import {
  folderWorkspaceKey,
  getActiveSidebarWorkspaceId
} from '../../../../../shared/workspace/identity/workspace-scope'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type { CanvasPaneRef } from '../../../../../shared/canvas/canvas-model'
import { reportCanvasFailure } from '../state/canvas-store'
import { placeCanvasPane } from './place-canvas-pane'

export type CanvasCreateWorkspace = { id: string; name: string }
export type CanvasCreateWhat =
  | { kind: 'agent'; option: TabAgentLaunchOption }
  /** The workspace's default agent, started with the first prompt Ask AI built for it. */
  | {
      kind: 'default-agent'
      agent: TuiAgent
      prompt: string
      /** Receives whether the prompt reached the agent, apart from the pane being placed. */
      onDelivery?: (delivered: Promise<boolean>) => void
    }
  | { kind: 'terminal' }

/** The board's identity for the agent: the CLI reads it to target `canvas.*` calls. */
function boardEnv(boardId: string): Record<string, string> {
  return { ORCA_CANVAS_BOARD_ID: boardId }
}

type OwnerState = Parameters<typeof getResolvedExecutionHostIdForWorktree>[0]
type OwnerWorktree = NonNullable<OwnerState['worktreesByRepo']>[string][number]
type OwnerFolder = NonNullable<OwnerState['folderWorkspaces']>[number]
type WorkspaceOwnerState = Omit<OwnerState, 'worktreesByRepo' | 'folderWorkspaces'> & {
  worktreesByRepo?: Record<
    string,
    readonly (OwnerWorktree & Pick<Worktree, 'displayName' | 'isArchived'>)[]
  >
  folderWorkspaces?: readonly (OwnerFolder & Pick<FolderWorkspace, 'name' | 'isArchived'>)[]
}

/** Non-archived workspaces whose owner is proven local: board and launch are local-window only. */
export function localCanvasWorkspaces(state: WorkspaceOwnerState): CanvasCreateWorkspace[] {
  const isLocal = (id: string): boolean =>
    getResolvedExecutionHostIdForWorktree(state, id) === LOCAL_EXECUTION_HOST_ID
  const workspaces: CanvasCreateWorkspace[] = []
  for (const worktrees of Object.values(selectWorktreesByRepo(state) ?? {})) {
    for (const worktree of worktrees) {
      if (!worktree.isArchived && isLocal(worktree.id)) {
        workspaces.push({ id: worktree.id, name: worktree.displayName })
      }
    }
  }
  for (const folder of selectFolderWorkspaces(state) ?? []) {
    const id = folderWorkspaceKey(folder.id)
    if (!folder.isArchived && isLocal(id)) {
      workspaces.push({ id, name: folder.name })
    }
  }
  return workspaces
}

/** Picked, else the board's default, else the active workspace; null when none is a known local one. */
export function resolveCanvasWorkspaceId(args: {
  workspaces: readonly CanvasCreateWorkspace[]
  activeId: string | null
  boardDefaultId: string | null | undefined
  picked: string | null
}): string | null {
  const known = (id: string | null | undefined): string | null =>
    id && args.workspaces.some((workspace) => workspace.id === id) ? id : null
  return known(args.picked) ?? known(args.boardDefaultId) ?? known(args.activeId) ?? null
}

export function useCanvasWorkspaces(open: boolean): {
  workspaces: CanvasCreateWorkspace[]
  activeId: string | null
} {
  // A primitive selector result: the ownership resolve runs per store write, only while open.
  const snapshot = useAppStore((s) =>
    open
      ? JSON.stringify({
          workspaces: localCanvasWorkspaces(s),
          activeId: getActiveSidebarWorkspaceId(s.activeWorkspaceKey, s.activeWorktreeId)
        })
      : ''
  )
  return useMemo(() => {
    const parsed: { workspaces: CanvasCreateWorkspace[]; activeId: string | null } = snapshot
      ? JSON.parse(snapshot)
      : { workspaces: [], activeId: null }
    return parsed
  }, [snapshot])
}

/** Terminal agents and, once a query is typed, the saved setups the tab launcher offers. */
export function useCanvasAgentOptions(
  worktreeId: string,
  open: boolean,
  query: string
): TabAgentLaunchOption[] {
  const detectionTarget = useAgentDetectionTargetForWorktree(worktreeId)
  const model = useNewTabAgentMenuRows(worktreeId, open, detectionTarget)
  const entries = useAgentLaunchPickerInventory(worktreeId, model, open)
  const base = useMemo(
    () =>
      model.state === 'settled'
        ? buildTabAgentLaunchOptionsFromRows(
            model.rows.filter((row) => row.kind === 'terminal' || row.kind === 'cli')
          )
        : [],
    [model]
  )
  return useMemo(
    () =>
      query.trim()
        ? matchingAgentLaunchOptions(entries, base, query, undefined).filter(
            // A pane is a terminal: a setup whose surface is chat cannot become one.
            (option) => !option.setup || option.setup.surface === 'terminal'
          )
        : base,
    [base, entries, query]
  )
}

function failed(message: string): false {
  toast.error(message)
  return false
}

function firstPaneRef(worktreeId: string, tabId: string): CanvasPaneRef | null {
  const root = useAppStore.getState().terminalLayoutsByTabId[tabId]?.root
  const leafId = collectLeafIds(root)[0]
  return leafId
    ? { target: { kind: 'local' }, worktreeId, tabId, paneKey: makePaneKey(tabId, leafId) }
    : null
}

/** Starts the tab, then records its pane on the board; no item is written unless a tab exists. */
export async function createCanvasPane(args: {
  boardId: string
  worktreeId: string
  point: { x: number; y: number }
  what: CanvasCreateWhat
}): Promise<boolean> {
  const { boardId, worktreeId, point, what } = args
  const startupEnv = boardEnv(boardId)
  let tabId: string
  if (what.kind !== 'terminal') {
    const option = what.kind === 'agent' ? what.option : null
    const agent = what.kind === 'agent' ? what.option.agent : what.agent
    const outcome = launchAgentInNewTabWithOutcome({
      requestId: createNonSecureContextUuid(),
      agent,
      worktreeId,
      requestedSurface: 'terminal',
      ...(option?.row?.executionHostId
        ? { selectedExecutionHostId: option.row.executionHostId }
        : {}),
      ...(option?.setup
        ? agentPickerFreshLaunchInputs(
            option.setup,
            { surface: 'terminal', executionHostId: option.row?.executionHostId },
            option.pickerEntry
          )
        : {}),
      ...(what.kind === 'default-agent'
        ? {
            prompt: what.prompt,
            promptDelivery: 'submit-after-ready' as const,
            onPromptDeliveryUnconfirmed: () =>
              toast.warning(
                translate(
                  'canvas.ask.agentPromptUnconfirmed',
                  'The agent opened, but the prompt may not have reached it. Check its terminal.'
                )
              )
          }
        : {}),
      startupEnv,
      activate: false
    })
    // The launch already told the user why it was refused or cancelled.
    if (!outcome || 'refused' in outcome) {
      return false
    }
    if (outcome.surface.kind !== 'local-terminal') {
      return failed(translate('canvas.create.notTerminal', 'This agent did not open a terminal.'))
    }
    tabId = outcome.surface.tabId
    if (what.kind === 'default-agent') {
      // No delivery promise means the prompt's fate is unknown, never delivered.
      what.onDelivery?.(
        outcome.promptDeliveryResult
          ? newAgentPromptOutcome({ delivery: outcome.promptDeliveryResult }).then(
              (result) => result.delivered
            )
          : Promise.resolve(false)
      )
    }
  } else {
    try {
      tabId = useAppStore.getState().createTab(worktreeId, undefined, undefined, {
        pendingStartup: { env: startupEnv },
        activate: false
      }).id
    } catch {
      return failed(translate('canvas.create.terminalFailed', 'Could not open a terminal.'))
    }
  }
  // activate:false leaves the tab unmounted when its workspace was never shown.
  if (!hasRegisteredRuntimeTerminalTab(tabId, worktreeId)) {
    requestBackgroundTerminalWorktreeMount({ worktreeId, tabIds: [tabId] })
  }
  const ref = firstPaneRef(worktreeId, tabId)
  if (!ref) {
    return failed(translate('canvas.create.noPane', 'The terminal opened but has no pane to show.'))
  }
  try {
    await placeCanvasPane({ boardId, ref, point })
    return true
  } catch (error) {
    reportCanvasFailure(
      error,
      translate('canvas.create.placeFailed', 'The tab opened but could not be added to the board.')
    )
    return false
  }
}
