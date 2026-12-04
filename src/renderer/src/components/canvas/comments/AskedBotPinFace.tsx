import React from 'react'
import { Bot, MessageSquare } from 'lucide-react'
import { BotAvatar } from '@/components/bots/BotAvatar'
import { useAskedBot, type CanvasAskedBot } from './use-asked-bot'

/** The pin's picture: the asked bot's avatar, a generic bot while it is not listed. */
export function AskedBotPinFace({ asked }: { asked: CanvasAskedBot }): React.JSX.Element {
  const bot = useAskedBot(asked)
  if (!asked) {
    return <MessageSquare className="size-4" />
  }
  return bot ? (
    <BotAvatar bot={bot} className="size-6 rounded-full text-xs" />
  ) : (
    <Bot className="size-4" />
  )
}
