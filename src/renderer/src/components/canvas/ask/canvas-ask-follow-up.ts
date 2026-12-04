// Where to look when an ask's delivery is unknown. Never opens a Home, which would create a chat.
import { openBotHomePanelFromSidebar } from '@/components/bots/BotRow'
import { openBotSession } from '@/components/bots/bot-session-open'
import type { BotOnHost } from '@/lib/bot-hosts'
import { useAppStore } from '@/store'
import type { Bot } from '../../../../../shared/bot-types'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { useCommentViewStore } from '../comments/comment-view-store'
import { canvasBoardHost, canvasHostOfTarget } from '../state/canvas-board-host'
import { useCanvasStore } from '../state/canvas-store'

export type SentCanvasAsk = {
  boardId: string
  objective: string
  /** The board's item ids when it was sent: an older ask with the same words is not this one. */
  before: ReadonlySet<string>
}

export function findAskedComment(
  items: readonly CanvasItem[] | undefined,
  bot: Bot & BotOnHost,
  sent: SentCanvasAsk
): string | null {
  const boardHost = canvasBoardHost(useAppStore.getState())
  const found = items?.findLast(
    (item) =>
      item.kind === 'comment' &&
      !sent.before.has(item.id) &&
      item.askedBot?.botId === bot.id &&
      canvasHostOfTarget(item.askedBot.target, boardHost) === bot.hostId &&
      item.thread[0]?.body === sent.objective
  )
  return found?.id ?? null
}

export function openUncertainAsk(
  bot: Bot & BotOnHost,
  sessionId: string | null,
  sent: SentCanvasAsk
): void {
  if (sessionId) {
    openBotSession(bot, sessionId)
    return
  }
  const items = useCanvasStore.getState().boardsById[sent.boardId]?.items
  const commentId = findAskedComment(items, bot, sent)
  if (commentId) {
    useCommentViewStore.getState().openThread(sent.boardId, commentId)
  } else {
    openBotHomePanelFromSidebar(bot, () => {})
  }
}
