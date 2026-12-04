import React from 'react'
import { useReactFlow } from '@xyflow/react'
import { BotAvatar } from '@/components/bots/BotAvatar'
import {
  BotPickFilter,
  BotPickRow,
  BotPickRows,
  FILTER_FROM,
  filterByName
} from '@/components/bots/BotPickList'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslate } from '@/i18n/use-translate'
import { useBots, useBotsEnabled } from '@/lib/bot-catalog'
import type { Bot } from '../../../../../shared/bot-types'
import type { CanvasTarget } from '../../../../../shared/canvas/canvas-model'
import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { reportCanvasFailure, useCanvasStore } from '../state/canvas-store'
import { applyUserOps } from '../undo/apply-user-ops'

type BotDisplay = 'avatar' | 'card'
type Point = { x: number; y: number }

const AVATAR_SIZE = { w: 56, h: 56 }

/** Canvas targets are this computer or a paired server; bots on other hosts cannot be placed. */
function canvasTargetOfBot(bot: Bot): CanvasTarget | null {
  const host = parseExecutionHostId(bot.hostId)
  if (host?.kind === 'local') {
    return { kind: 'local' }
  }
  return host?.kind === 'runtime'
    ? { kind: 'environment', environmentId: host.environmentId }
    : null
}

/** False when the board refused it; the picker then stays open. */
async function placeBot(
  boardId: string,
  point: Point,
  bot: { target: CanvasTarget; botId: string },
  display: BotDisplay,
  failure: string
): Promise<boolean> {
  try {
    await applyUserOps(boardId, [
      {
        op: 'create',
        item: {
          kind: 'bot',
          x: Math.round(point.x),
          y: Math.round(point.y),
          ...(display === 'avatar' ? AVATAR_SIZE : {}),
          bot,
          display
        }
      }
    ])
    return true
  } catch (error) {
    reportCanvasFailure(error, failure)
    return false
  }
}

function PickerBody({ boardId, point }: { boardId: string; point: Point }): React.JSX.Element {
  const t = useTranslate()
  const enabled = useBotsEnabled()
  const bots = useBots(enabled)
  const [query, setQuery] = React.useState('')
  const [display, setDisplay] = React.useState<BotDisplay>('card')
  const placing = React.useRef(false)
  const placeable = bots.flatMap((bot) => {
    const target = canvasTargetOfBot(bot)
    return target ? [{ bot, target }] : []
  })
  const rows = filterByName(placeable, query, (row) => row.bot.name)
  const pick = async (target: CanvasTarget, botId: string): Promise<void> => {
    if (placing.current) {
      return
    }
    placing.current = true
    const placed = await placeBot(
      boardId,
      point,
      { target, botId },
      display,
      t('canvas.toast.placeItemFailed', 'Could not place the item.')
    )
    placing.current = false
    if (placed) {
      useCanvasStore.getState().clearCreate()
    }
  }
  if (!enabled || placeable.length === 0) {
    return (
      <p className="p-3 text-sm text-muted-foreground">
        {enabled
          ? t('canvas.bot.none', 'No bots to add yet.')
          : t('canvas.bot.disabled', 'Bots are turned off')}
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-2 p-2">
      <ToggleGroup
        type="single"
        variant="segmented-card"
        value={display}
        onValueChange={(value) => {
          if (value === 'card' || value === 'avatar') {
            setDisplay(value)
          }
        }}
        aria-label={t('canvas.bot.display', 'Show as')}
      >
        <ToggleGroupItem value="card">{t('canvas.bot.card', 'Card')}</ToggleGroupItem>
        <ToggleGroupItem value="avatar">{t('canvas.bot.avatar', 'Avatar')}</ToggleGroupItem>
      </ToggleGroup>
      {placeable.length >= FILTER_FROM ? <BotPickFilter value={query} onChange={setQuery} /> : null}
      <BotPickRows role="group">
        {rows.map(({ bot, target }) => (
          <BotPickRow
            key={`${bot.hostId}:${bot.id}`}
            picture={<BotAvatar bot={bot} className="size-8 rounded-md text-sm" />}
            name={bot.name}
            on={false}
            onClick={() => void pick(target, bot.id)}
          />
        ))}
      </BotPickRows>
    </div>
  )
}

/** Picks an existing bot to place, opened by `createRequest` at the requested board point. */
export function BotNodePicker({ boardId }: { boardId: string }): React.JSX.Element | null {
  const flow = useReactFlow()
  const request = useCanvasStore((s) => s.createRequest)
  const clearCreate = useCanvasStore((s) => s.clearCreate)
  if (request?.kind !== 'bot') {
    return null
  }
  const screen = flow.flowToScreenPosition(request.point)
  return (
    <Popover open onOpenChange={(open) => (open ? undefined : clearCreate())}>
      <PopoverAnchor asChild>
        <span aria-hidden className="fixed size-0" style={{ left: screen.x, top: screen.y }} />
      </PopoverAnchor>
      <PopoverContent align="start" className="w-64" data-canvas-node-controls>
        <PickerBody boardId={boardId} point={request.point} />
      </PopoverContent>
    </Popover>
  )
}
