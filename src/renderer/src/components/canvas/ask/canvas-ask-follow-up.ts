// Where to look when an ask's delivery is unknown. Without a session id nothing tells its chat apart.
import { openBotChatsTab, openBotSession } from '@/components/bots/bot-session-open'
import type { BotRef } from '@/lib/bot-hosts'
import type { Bot } from '../../../../../shared/bot-types'

export function openUncertainAsk(
  bot: Pick<Bot, 'folderWorkspaceId'> & BotRef,
  sessionId: string | null
): void {
  if (sessionId) {
    openBotSession(bot, sessionId)
  } else {
    void openBotChatsTab(bot)
  }
}
