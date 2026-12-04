import React, { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { MessageSquare, Pause, Trash2, Unplug } from 'lucide-react'
import {
  Handle,
  Position,
  useReactFlow,
  useViewportStore,
  type Node,
  type NodeProps
} from '@xyflow/react'
import { AgentStateDot } from '@/components/agent/status/AgentStateDot'
import { AttentionDot } from '@/components/bots/AttentionDot'
import { BotAvatar } from '@/components/bots/BotAvatar'
import {
  BotAvatarStatusBadge,
  botAvatarBadgeCutout,
  useBotAvatarBadgeSleeping
} from '@/components/bots/bot-avatar-status-badge'
import { BotRowLineText, useBotRowLine } from '@/components/bots/BotRowActivityLine'
import { useBotActivityRead } from '@/components/bots/use-bot-activity'
import { refreshBotPurposes, useKnownBotPurposes } from '@/components/bots/use-bot-purposes'
import { useWorktreeActivityStatus } from '@/components/sidebar/workspace-card/activity/use-worktree-activity-status'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import {
  openBotHomeTab,
  useBotHomeWorkspaces,
  useBotsEnabled,
  useListedBotItemsNeedingOwner
} from '@/lib/bot-catalog'
import {
  readBotHostListed,
  readBotHostState,
  readHostBots,
  subscribeToBotChanges
} from '@/lib/bot-catalog-snapshot'
import { botRefKey } from '@/lib/bot-hosts'
import { getWorktreeStatusLabel } from '@/lib/workspace/activity/worktree-status'
import {
  botCanvasWorkers,
  type BotCanvasPane
} from '../../../../../shared/bots/bot-canvas-activity'
import { foldBotStatus, type BotRowStatus } from '../../../../../shared/bots/bot-row-status'
import type { Bot } from '../../../../../shared/bot-types'
import type { CanvasTarget } from '../../../../../shared/canvas/canvas-model'
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { useCanvasBoardId } from '../focus/canvas-board-id'
import { deleteCanvasItemSelection } from '../whiteboard/delete-whiteboard-selection'
import { publishBotLinks } from './BotNodeEdges'
import { useBotMotionCue, useBotWindowHidden, type BotMotionFacts } from './BotNodeMotion'
import { useKeepEventsFromFlow } from './nodes/keep-events-from-flow'
import { isCompactZoom } from './semantic-zoom'
import { observeOffscreenAnimation } from '@/lib/window-activity/offscreen-animation-pause'
import './bot-node.css'

const MAX_WORKER_CHIPS = 3

export type BotNodeData = {
  kind: 'bot'
  itemId: string
  rev: number
  locked: boolean
  target: CanvasTarget
  botId: string
  display: 'avatar' | 'card'
  /** The board's live terminal nodes, shared by every bot node. */
  panes: readonly BotCanvasPane[]
}
export type BotNodeType = Node<BotNodeData, 'canvasBot'>

/** Only a host's own loaded list can say a bot is gone. */
type BotPresence = 'ready' | 'offline' | 'pending' | 'disabled' | 'ended'

function useCanvasBot(
  hostId: ExecutionHostId,
  botId: string
): { bot: Bot | null; presence: BotPresence } {
  const enabled = useBotsEnabled()
  const readBot = useCallback(
    () => readHostBots(hostId).find((bot) => bot.id === botId) ?? null,
    [hostId, botId]
  )
  const readPresence = useCallback((): BotPresence => {
    const state = readBotHostState(hostId)
    if (state !== 'live') {
      return 'offline'
    }
    if (readBot()) {
      return 'ready'
    }
    return readBotHostListed(hostId) ? 'ended' : 'pending'
  }, [hostId, readBot])
  const bot = useSyncExternalStore(subscribeToBotChanges, readBot, readBot)
  const presence = useSyncExternalStore(subscribeToBotChanges, readPresence, readPresence)
  return { bot, presence: enabled ? presence : 'disabled' }
}

const askedPurposeHosts = new Set<ExecutionHostId>()

function useSpecialty(hostId: ExecutionHostId, botId: string): string | null {
  const purposes = useKnownBotPurposes()
  useEffect(() => {
    // Once per host: a node remounts on every pan back into view.
    if (!askedPurposeHosts.has(hostId)) {
      askedPurposeHosts.add(hostId)
      void refreshBotPurposes()
    }
  }, [hostId])
  return purposes.get(botRefKey({ hostId, id: botId })) ?? null
}

function statusLabel(status: BotRowStatus, t: ReturnType<typeof useTranslate>): string {
  return status === 'active' ? t('bots.row.idle', 'Idle') : getWorktreeStatusLabel(status)
}

function ActivityLine({ bot, home }: { bot: Bot; home: FolderWorkspace }): React.JSX.Element {
  const { line, limit, now } = useBotRowLine(bot, home)
  return (
    <p className="truncate text-muted-foreground">
      <BotRowLineText line={line} limit={limit} now={now} />
    </p>
  )
}

function UnavailableBot({
  data,
  presence
}: {
  data: BotNodeData
  presence: Exclude<BotPresence, 'ready'>
}): React.JSX.Element {
  const t = useTranslate()
  const boardId = useCanvasBoardId()
  const flow = useReactFlow()
  const label = {
    offline: t('canvas.bot.offline', 'Bot’s computer is not connected'),
    pending: t('canvas.bot.pending', 'Loading bot…'),
    disabled: t('canvas.bot.disabled', 'Bots are turned off'),
    ended: t('canvas.bot.ended', 'This bot was deleted')
  }[presence]
  const small = data.display === 'avatar'
  const removeLabel = t('canvas.live.remove', 'Remove')
  return (
    <div
      role="group"
      aria-label={label}
      title={small ? label : undefined}
      className="flex h-full flex-col items-center justify-center gap-1.5 overflow-hidden rounded-lg border border-dashed border-border bg-card/60 p-2 text-center text-2xs text-muted-foreground"
    >
      {small && presence === 'ended' ? null : <Unplug className="size-4 shrink-0" aria-hidden />}
      {small ? null : <span>{label}</span>}
      {presence === 'ended' ? (
        <Button
          size={small ? 'icon-xs' : 'xs'}
          variant="ghost"
          className="nodrag nopan"
          aria-label={removeLabel}
          onClick={() => {
            if (boardId) {
              void deleteCanvasItemSelection(boardId, [data.itemId], flow.getNodes())
            }
          }}
        >
          <Trash2 />
          {small ? null : removeLabel}
        </Button>
      ) : null}
    </div>
  )
}

function ReadyBot({ data, bot }: { data: BotNodeData; bot: Bot }): React.JSX.Element {
  const t = useTranslate()
  const boardId = useCanvasBoardId()
  // Only crossing the threshold re-renders the node.
  const compact = useViewportStore((s) => isCompactZoom(s.transform[2]))
  const expanded = data.display === 'card' && !compact
  const owners = useMemo(() => [bot], [bot])
  const home = useBotHomeWorkspaces(owners, NO_GROUPS).find(
    (folder) => folder.id === bot.folderWorkspaceId
  )
  const workspaceId = folderWorkspaceKey(bot.folderWorkspaceId)
  const homeStatus = foldBotStatus(useWorktreeActivityStatus(workspaceId), bot.paused)
  const activity = useBotActivityRead(bot)
  const workers = useMemo(
    () => (activity ? botCanvasWorkers(data.target, activity, data.panes) : []),
    [activity, data.target, data.panes]
  )
  const asking = workers.some((w) => w.dot === 'blocked' || w.dot === 'waiting')
  const status: BotRowStatus = bot.paused
    ? homeStatus
    : asking
      ? 'permission'
      : homeStatus === 'active' && workers.some((w) => w.dot === 'working')
        ? 'working'
        : homeStatus
  useEffect(() => {
    if (boardId && activity) {
      publishBotLinks(
        boardId,
        data.itemId,
        workers.flatMap((w) => (w.nodeId ? [w.nodeId] : []))
      )
    }
  }, [boardId, activity, data.itemId, workers])
  const facts = useMemo(
    (): BotMotionFacts | null =>
      activity
        ? {
            needsYou: status === 'permission',
            running: activity.workers.flatMap((row) => (row.dispatchId ? [row.dispatchId] : [])),
            done: activity.completed.flatMap((row) =>
              row.kind === 'worker' && row.dot === 'done' && row.dispatchId ? [row.dispatchId] : []
            )
          }
        : null,
    [activity, status]
  )
  const { cue, clearCue } = useBotMotionCue(facts)
  const hidden = useBotWindowHidden()
  const badge = {
    status: status === 'inactive' ? null : status,
    sleeping: useBotAvatarBadgeSleeping(workspaceId, status)
  }
  const stateText = bot.paused ? t('bots.row.paused', 'Paused') : statusLabel(status, t)
  const picture = (
    <span className="canvas-bot-picture relative flex shrink-0" onAnimationEnd={clearCue}>
      <BotAvatar
        bot={bot}
        className="size-8 rounded-md text-sm"
        style={botAvatarBadgeCutout(badge)}
      />
      <BotAvatarStatusBadge {...badge} />
    </span>
  )
  return (
    <div
      ref={observeOffscreenAnimation}
      role="group"
      aria-label={`${bot.name}, ${stateText}`}
      className={[
        'h-full',
        bot.paused ? 'canvas-bot-paused' : '',
        status === 'working' ? 'canvas-bot-working' : '',
        cue ? `canvas-bot-cue-${cue}` : '',
        hidden ? 'canvas-bot-hidden' : ''
      ].join(' ')}
    >
      {data.display === 'card' ? (
        <div className="canvas-bot-surface flex h-full flex-col gap-1.5 overflow-hidden rounded-lg border border-border bg-card p-3 text-xs text-card-foreground shadow-xs">
          <div className="flex min-w-0 items-center gap-2">
            {picture}
            <span className="min-w-0 flex-1 truncate font-medium">{bot.name}</span>
            {status === 'permission' ? <AttentionDot /> : null}
            {bot.paused ? <Pause className="size-3.5 text-muted-foreground" aria-hidden /> : null}
          </div>
          {expanded ? (
            <BotCardDetails bot={bot} home={home ?? null} data={data} workers={workers} />
          ) : (
            <p className="text-muted-foreground">{stateText}</p>
          )}
        </div>
      ) : (
        <div className="flex h-full items-center justify-center gap-1" title={bot.name}>
          {picture}
          {status === 'permission' ? <AttentionDot /> : null}
        </div>
      )}
    </div>
  )
}

const NO_GROUPS: Parameters<typeof useBotHomeWorkspaces>[1] = []

function BotCardDetails({
  bot,
  home,
  data,
  workers
}: {
  bot: Bot
  home: FolderWorkspace | null
  data: BotNodeData
  workers: ReturnType<typeof botCanvasWorkers>
}): React.JSX.Element {
  const t = useTranslate()
  const specialty = useSpecialty(bot.hostId, data.botId)
  const items = useListedBotItemsNeedingOwner(bot)
  const [actions, setActions] = React.useState<HTMLDivElement | null>(null)
  useKeepEventsFromFlow(actions)
  const chips = workers.filter((w) => !w.nodeId)
  return (
    <>
      {specialty ? <p className="line-clamp-2 text-muted-foreground">{specialty}</p> : null}
      {home ? <ActivityLine bot={bot} home={home} /> : null}
      {workers.length > 0 ? (
        <div className="flex min-w-0 flex-wrap items-center gap-1 text-2xs">
          <span className="text-muted-foreground">
            {t('canvas.bot.workers', 'Workers: {{count}}', { count: workers.length })}
          </span>
          {chips.slice(0, MAX_WORKER_CHIPS).map((worker) => (
            <span
              key={worker.key}
              className="flex max-w-32 items-center gap-1 rounded-sm border border-border px-1"
            >
              <AgentStateDot state={worker.dot} />
              <span className="truncate">{worker.title}</span>
            </span>
          ))}
          {chips.length > MAX_WORKER_CHIPS ? (
            <span className="text-muted-foreground">+{chips.length - MAX_WORKER_CHIPS}</span>
          ) : null}
        </div>
      ) : null}
      <div
        ref={setActions}
        className="nodrag nopan mt-auto flex items-center justify-between gap-2"
      >
        <span className="text-2xs text-muted-foreground">
          {items ? t('canvas.bot.items', 'Items needing you: {{count}}', { count: items }) : null}
        </span>
        <Button size="xs" variant="ghost" onClick={() => void openBotHomeTab(bot)}>
          <MessageSquare />
          {t('canvas.bot.openChat', 'Open chat')}
        </Button>
      </div>
    </>
  )
}

export const BotNode = React.memo(function BotNode({
  data
}: NodeProps<BotNodeType>): React.JSX.Element {
  const hostId =
    data.target.kind === 'local'
      ? LOCAL_EXECUTION_HOST_ID
      : toRuntimeExecutionHostId(data.target.environmentId)
  const { bot, presence } = useCanvasBot(hostId, data.botId)
  return (
    <>
      {bot && presence === 'ready' ? (
        <ReadyBot data={data} bot={bot} />
      ) : (
        <UnavailableBot data={data} presence={presence === 'ready' ? 'pending' : presence} />
      )}
      <Handle type="source" position={Position.Right} isConnectable={false} className="opacity-0" />
    </>
  )
})
