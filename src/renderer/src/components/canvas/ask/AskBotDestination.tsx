import React from 'react'
import { BotAvatar } from '@/components/bots/BotAvatar'
import {
  BotPickFilter,
  BotPickRow,
  BotPickRows,
  FILTER_FROM,
  filterByName
} from '@/components/bots/BotPickList'
import { RadioGroup, RadioGroupItemSlot } from '@/components/ui/radio-group'
import { useTranslate } from '@/i18n/use-translate'
import { botRefKey, type BotOnHost } from '@/lib/bot-hosts'
import type { Bot } from '../../../../../shared/bot-types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'

/** Who gets the ask. Only bots of the host that serves the board can read it. */
export function AskBotDestination({
  bots,
  boardHost,
  pickedKey,
  onPick,
  disabled
}: {
  bots: readonly (Bot & BotOnHost)[]
  boardHost: ExecutionHostId | null
  pickedKey: string | null
  onPick: (key: string) => void
  disabled: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const [query, setQuery] = React.useState('')
  const shown = filterByName(bots, query, (bot) => bot.name)
  return (
    <div>
      {bots.length >= FILTER_FROM ? <BotPickFilter value={query} onChange={setQuery} /> : null}
      <BotPickRows>
        <RadioGroup
          aria-label={t('canvas.ask.bots', 'Bots')}
          value={pickedKey ?? ''}
          onValueChange={onPick}
          disabled={disabled}
          layout="rows"
        >
          {shown.map((bot) => {
            const key = botRefKey(bot)
            const elsewhere = bot.hostId !== boardHost
            return (
              <RadioGroupItemSlot key={key} value={key} disabled={disabled || elsewhere}>
                <BotPickRow
                  picture={<BotAvatar bot={bot} className="size-7 rounded-lg text-sm" />}
                  name={bot.name}
                  detail={
                    elsewhere
                      ? t('canvas.ask.otherHost', "On another host, can't read this board")
                      : null
                  }
                  on={key === pickedKey}
                />
              </RadioGroupItemSlot>
            )
          })}
        </RadioGroup>
      </BotPickRows>
    </div>
  )
}
