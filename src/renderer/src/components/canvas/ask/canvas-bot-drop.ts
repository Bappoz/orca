// A terminal dropped on a bot opens Hand to bot, only where the workspace menu would offer it.
import type { Node, ReactFlowInstance } from '@xyflow/react'
import { openHandToBot } from '@/components/bots/hand-to-bot/hand-to-bot-open'
import { getDeleteStateForWorktreeHost } from '@/components/sidebar/workspace-actions/deletion/worktree-delete-state-host-match'
import { readHostBots } from '@/lib/bot-catalog'
import { botRefKey } from '@/lib/bot-hosts'
import { selectBotsEnabled } from '@/lib/bots-enabled'
import { getExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { useAppStore } from '@/store'
import { findWorktreeById } from '@/store/github/refresh/worktree-refresh'
import {
  CanvasTargetSchema,
  type CanvasItem,
  type CanvasTarget
} from '../../../../../shared/canvas/canvas-model'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { projectGroupIdFromRepoId } from '../../../../../shared/folder-workspaces/folder-workspace-worktree'
import type { Worktree } from '../../../../../shared/worktree/types'
import { currentPaneKey } from '../live/pane-liveness'
import { canvasBoardHost, canvasHostOfTarget } from '../state/canvas-board-host'

type Point = { clientX: number; clientY: number }
type BotDrop = { worktree: Worktree; botKey: string }

function targetOf(node: Node): CanvasTarget | null {
  return CanvasTargetSchema.safeParse(node.data.target).data ?? null
}

function terminalWorktreeId(node: Node, items: readonly CanvasItem[]): string | null {
  const { itemId, paneKey } = node.data
  const item = items.find((entry) => entry.id === itemId)
  if (item?.kind === 'pane') {
    return item.pane.worktreeId
  }
  // A Run agent has no item; only this window's own tabs can say where its pane is.
  if (typeof paneKey !== 'string' || targetOf(node)?.kind !== 'local') {
    return null
  }
  const state = useAppStore.getState()
  const key = currentPaneKey(paneKey, state)
  const tabId = key?.slice(0, key.indexOf(':'))
  const entry = Object.entries(state.tabsByWorktree).find(([, tabs]) =>
    tabs.some((tab) => tab.id === tabId)
  )
  return entry?.[0] ?? null
}

function worktreeOnHost(worktreeId: string, cardHost: ExecutionHostId): Worktree | null {
  const state = useAppStore.getState()
  const owned = findWorktreeById(state, worktreeId, cardHost)
  if (owned) {
    return owned
  }
  // An SSH workspace's terminals are served by this computer.
  const only = findWorktreeById(state, worktreeId)
  const onSsh =
    only && parseExecutionHostId(getExecutionHostIdForWorktree(state, only.id))?.kind === 'ssh'
  return cardHost === LOCAL_EXECUTION_HOST_ID && onSsh ? only : null
}

/** What a finished drag hands over: one terminal card released on a bot the flow would list. */
export function canvasBotDrop(
  dragged: readonly Node[],
  under: readonly Node[],
  items: readonly CanvasItem[]
): BotDrop | null {
  const state = useAppStore.getState()
  const [terminal] = dragged
  const bot = under.findLast((node) => node.data.kind === 'bot')
  if (dragged.length !== 1 || terminal.data.kind !== 'agent' || !bot) {
    return null
  }
  const boardHost = canvasBoardHost(state)
  const cardTarget = targetOf(terminal)
  const botTarget = targetOf(bot)
  const cardHost = cardTarget && canvasHostOfTarget(cardTarget, boardHost)
  const botHost = botTarget && canvasHostOfTarget(botTarget, boardHost)
  const worktreeId = terminalWorktreeId(terminal, items)
  const { botId } = bot.data
  if (!selectBotsEnabled(state) || !cardHost || !botHost || !worktreeId) {
    return null
  }
  const worktree = worktreeOnHost(worktreeId, cardHost)
  if (
    typeof botId !== 'string' ||
    // The card of a removed bot still renders, and the picker would open with nothing chosen.
    !readHostBots(botHost).some((entry) => entry.id === botId) ||
    !worktree ||
    projectGroupIdFromRepoId(worktree.repoId) !== null ||
    getDeleteStateForWorktreeHost(worktree, state.deleteStateByWorktreeId)?.isDeleting
  ) {
    return null
  }
  if (
    botHost !== LOCAL_EXECUTION_HOST_ID &&
    botHost !== getExecutionHostIdForWorktree(state, worktree.id)
  ) {
    return null
  }
  return { worktree, botKey: botRefKey({ hostId: botHost, id: botId }) }
}

/** Opens the confirmation for a drop on a bot; true means the card goes back where it was. */
export function openCanvasBotDrop(
  event: Point | { changedTouches: ArrayLike<Point> },
  dragged: readonly Node[],
  flow: Pick<ReactFlowInstance, 'screenToFlowPosition' | 'getIntersectingNodes'>,
  items: readonly CanvasItem[]
): boolean {
  const at = 'changedTouches' in event ? event.changedTouches[0] : event
  const point = flow.screenToFlowPosition({ x: at.clientX, y: at.clientY })
  const under = flow.getIntersectingNodes({ ...point, width: 1, height: 1 })
  const drop = canvasBotDrop(dragged, under, items)
  if (drop) {
    openHandToBot(drop.worktree, drop.botKey)
  }
  return drop !== null
}
