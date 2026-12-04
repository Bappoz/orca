import React from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { BotOnHost } from '@/lib/bot-hosts'
import type { Bot } from '../../../../../shared/bot-types'
import { useCanvasStore } from '../state/canvas-store'
import { findAskedComment, type SentCanvasAsk } from './canvas-ask-follow-up'

export function AskBotUncertain({
  bot,
  sessionId,
  sent,
  onOpen
}: {
  bot: Bot & BotOnHost
  sessionId: string | null
  sent: SentCanvasAsk
  onOpen: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const hasThread = useCanvasStore(
    (s) => findAskedComment(s.boardsById[sent.boardId]?.items, bot, sent) !== null
  )
  return (
    <>
      <p role="alert" className="text-xs text-muted-foreground">
        {sessionId
          ? t('canvas.ask.maybeSent', 'It may have been sent. Check the chat before asking again.')
          : t(
              'canvas.ask.replyLost',
              'No reply came back, so it may or may not have been sent. Check before asking again.'
            )}
      </p>
      <Button size="sm" onClick={onOpen}>
        {sessionId
          ? t('canvas.ask.openChat', 'Open chat')
          : hasThread
            ? t('canvas.ask.openThread', 'Open thread')
            : t('canvas.ask.openHistory', "Open the bot's history")}
      </Button>
    </>
  )
}
