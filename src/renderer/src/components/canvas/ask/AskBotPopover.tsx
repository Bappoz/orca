import React from 'react'
import { useReactFlow } from '@xyflow/react'
import { botErrorMessage } from '@/components/bots/bot-presentation'
import { CommentTextArea } from '@/components/canvas/comments/CommentTextArea'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslate } from '@/i18n/use-translate'
import { askCanvasBot, useBots, useBotsEnabled } from '@/lib/bot-catalog'
import { botRefKey, type BotOnHost } from '@/lib/bot-hosts'
import type { Bot } from '../../../../../shared/bot-types'
import { sortBotsBySidebarOrder } from '../../../../../shared/bots/bot-homes'
import { BOT_CANVAS_ASK_OBJECTIVE_MAX } from '../../../../../shared/bots/bot-canvas-ask'
import { useCanvasBoardHost } from '../state/canvas-board-host'
import { useCanvasStore } from '../state/canvas-store'
import { AskBotDestination } from './AskBotDestination'
import { askMayHaveArrived } from './canvas-ask-delivery'
import { openUncertainAsk } from './canvas-ask-follow-up'
import { AskBotUncertain } from './AskBotUncertain'
import type { CanvasAskSelection } from './canvas-ask-selection'
import { closeCanvasAsk, useCanvasAskStore } from './canvas-ask-store'

type Outcome =
  | { kind: 'refused'; message: string }
  | { kind: 'unknown'; bot: Bot & BotOnHost; sessionId: string | null }

export function AskChips({
  boardId,
  selection
}: {
  boardId: string
  selection: CanvasAskSelection
}): React.JSX.Element {
  const t = useTranslate()
  const items = useCanvasStore((s) => s.boardsById[boardId]?.items)
  const frames = (items ?? []).filter(
    (item) => item.kind === 'frame' && selection.itemIds.includes(item.id)
  ).length
  const others = selection.itemIds.length - frames
  return (
    <div className="flex flex-wrap gap-1">
      {others > 0 ? (
        <Badge variant="outline">
          {t('canvas.ask.items', 'Items: {{count}}', {
            count: others,
            defaultValue_one: 'Item: {{count}}'
          })}
        </Badge>
      ) : null}
      {frames > 0 ? (
        <Badge variant="outline">
          {t('canvas.ask.frames', 'Frames: {{count}}', {
            count: frames,
            defaultValue_one: 'Frame: {{count}}'
          })}
        </Badge>
      ) : null}
      {selection.runs.length > 0 ? (
        <Badge variant="outline">
          {t('canvas.ask.runs', 'Runs: {{count}}', {
            count: selection.runs.length,
            defaultValue_one: 'Run: {{count}}'
          })}
        </Badge>
      ) : null}
    </div>
  )
}

export function AskBotForm({
  boardId,
  selection,
  onDone,
  onPendingChange,
  draft
}: {
  boardId: string
  selection: CanvasAskSelection
  onDone: () => void
  /** Whether a send or an uncertain delivery is open, so the caller keeps this form on screen. */
  onPendingChange?: (pending: boolean) => void
  /** The caller keeps the text, so it survives this form unmounting. */
  draft?: { text: string; onChange: (text: string) => void }
}): React.JSX.Element {
  const t = useTranslate()
  const enabled = useBotsEnabled()
  const listed = useBots(enabled)
  const boardHost = useCanvasBoardHost()
  const bots = React.useMemo(() => sortBotsBySidebarOrder(listed), [listed])
  const [pickedKey, setPickedKey] = React.useState<string | null>(null)
  const [chat, setChat] = React.useState<'home' | 'new'>('home')
  const [ownObjective, setOwnObjective] = React.useState('')
  const objective = draft?.text ?? ownObjective
  const setObjective = draft?.onChange ?? setOwnObjective
  const [busy, setBusy] = React.useState(false)
  const [outcome, setOutcome] = React.useState<Outcome | null>(null)
  const sending = React.useRef(false)
  const picked = bots.find((bot) => botRefKey(bot) === pickedKey && bot.hostId === boardHost)
  const uncertain = outcome?.kind === 'unknown'
  const ready = Boolean(picked) && objective.trim() !== '' && !busy && !uncertain
  const pending = busy || uncertain
  React.useEffect(() => {
    onPendingChange?.(pending)
    return () => onPendingChange?.(false)
  }, [pending, onPendingChange])

  const send = async (): Promise<void> => {
    if (!picked || !ready || sending.current) {
      return
    }
    sending.current = true
    setBusy(true)
    setOutcome(null)
    try {
      const result = await askCanvasBot(picked, {
        chat,
        ask: { boardId, ...selection, objective: objective.trim() }
      })
      if (result.delivery === 'accepted') {
        onDone()
        return
      }
      setOutcome({ kind: 'unknown', bot: picked, sessionId: result.sessionId })
    } catch (error) {
      setOutcome(
        askMayHaveArrived(error)
          ? { kind: 'unknown', bot: picked, sessionId: null }
          : { kind: 'refused', message: botErrorMessage(error) }
      )
    }
    sending.current = false
    setBusy(false)
  }

  if (!enabled || bots.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {enabled
          ? t('canvas.ask.noBots', 'No bots to ask yet.')
          : t('canvas.bot.disabled', 'Bots are turned off')}
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <AskChips boardId={boardId} selection={selection} />
      <AskBotDestination
        bots={bots}
        boardHost={boardHost}
        pickedKey={pickedKey}
        onPick={setPickedKey}
        disabled={busy || uncertain}
      />
      <CommentTextArea
        label={t('canvas.ask.objective', 'What should the bot do?')}
        placeholder={t('canvas.ask.objective', 'What should the bot do?')}
        text={objective}
        onChange={setObjective}
        onSubmit={() => void send()}
        disabled={busy || uncertain}
        maxLength={BOT_CANVAS_ASK_OBJECTIVE_MAX}
      />
      <ToggleGroup
        type="single"
        variant="segmented-card"
        value={chat}
        disabled={busy || uncertain}
        onValueChange={(value) => {
          if (value === 'home' || value === 'new') {
            setChat(value)
          }
        }}
        aria-label={t('canvas.ask.chat', 'Send to')}
      >
        <ToggleGroupItem value="home">{t('canvas.ask.homeChat', 'Home Chat')}</ToggleGroupItem>
        <ToggleGroupItem value="new">{t('canvas.ask.newChat', 'New chat')}</ToggleGroupItem>
      </ToggleGroup>
      {outcome?.kind === 'refused' ? (
        <p role="alert" className="text-xs text-destructive">
          {outcome.message}
        </p>
      ) : null}
      {outcome?.kind === 'unknown' ? (
        <AskBotUncertain
          sessionId={outcome.sessionId}
          onOpen={() => {
            openUncertainAsk(outcome.bot, outcome.sessionId)
            onDone()
          }}
        />
      ) : (
        <Button size="sm" disabled={!ready} onClick={() => void send()}>
          {busy ? t('canvas.ask.sending', 'Asking…') : t('canvas.ask.send', 'Ask')}
        </Button>
      )}
    </div>
  )
}

/** The open ask, beside the selection it is about. */
export function AskBotPopover({ boardId }: { boardId: string }): React.JSX.Element | null {
  const flow = useReactFlow()
  const request = useCanvasAskStore((s) => s.request)
  // A request left by another board, or by a board that closed, is not this surface's.
  React.useEffect(() => () => closeCanvasAsk(), [boardId])
  if (request?.boardId !== boardId) {
    return null
  }
  const screen = flow.flowToScreenPosition(request.selection.at)
  // A send that outlives its form must not close the one open now.
  const close = (): void => closeCanvasAsk(request.key)
  return (
    <Popover key={request.key} open onOpenChange={(open) => (open ? undefined : close())}>
      <PopoverAnchor asChild>
        <span aria-hidden className="fixed size-0" style={{ left: screen.x, top: screen.y }} />
      </PopoverAnchor>
      <PopoverContent align="start" className="w-80" data-canvas-node-controls>
        <div className="p-3">
          <AskBotForm boardId={boardId} selection={request.selection} onDone={close} />
        </div>
      </PopoverContent>
    </Popover>
  )
}
