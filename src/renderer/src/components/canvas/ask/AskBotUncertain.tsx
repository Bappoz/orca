import React from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'

export function AskBotUncertain({
  sessionId,
  onOpen
}: {
  sessionId: string | null
  onOpen: () => void
}): React.JSX.Element {
  const t = useTranslate()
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
          : t('canvas.ask.openHistory', "Open the bot's history")}
      </Button>
    </>
  )
}
