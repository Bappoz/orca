// The bot a comment was asked of, on the host its target names from this board.
import { useBots } from '@/lib/bot-catalog'
import { isSameBot } from '@/lib/bot-hosts'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { canvasHostOfTarget, useCanvasBoardHost } from '../state/canvas-board-host'

export type CanvasAskedBot = Extract<CanvasItem, { kind: 'comment' }>['askedBot']

export function useAskedBot(asked: CanvasAskedBot) {
  const boardHost = useCanvasBoardHost()
  const bots = useBots(asked !== undefined)
  const hostId = asked ? canvasHostOfTarget(asked.target, boardHost) : null
  return asked && hostId
    ? (bots.find((bot) => isSameBot(bot, { hostId, id: asked.botId })) ?? null)
    : null
}
