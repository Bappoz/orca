import React from 'react'
import { Button } from '@/components/ui/button'
import { openBotSession } from '@/components/bots/bot-session-open'
import { useTranslate } from '@/i18n/use-translate'
import { useAskedBot, type CanvasAskedBot } from './use-asked-bot'

/** Opens the very chat the question went to, not the bot's current Home. */
export function AskedBotOpenChat({ asked }: { asked: CanvasAskedBot }): React.JSX.Element | null {
  const t = useTranslate()
  const bot = useAskedBot(asked)
  if (!asked || !bot) {
    return null
  }
  return (
    <Button size="sm" variant="outline" onClick={() => openBotSession(bot, asked.sessionId)}>
      {t('canvas.ask.openChat', 'Open chat')}
    </Button>
  )
}
