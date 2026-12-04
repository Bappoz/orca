// `bots.canvasAsk`: a person asks a bot about a board selection. The comment the bot answers in is
// written before the bot is told, and taken back only when its chat provably did not take the turn.
import { OWNER_ACTS_FOR } from '../../../../shared/bots/bot-acts-for'
import {
  botCanvasAskKickoff,
  canvasAskContent,
  type BotCanvasAskResult
} from '../../../../shared/bots/bot-canvas-ask'
import { CANVAS_MAX_ITEMS_PER_BOARD } from '../../../../shared/canvas/canvas-model'
import { BotCanvasAskParams } from '../../../../shared/rpc-contract/bots-params'
import {
  closeBotSession,
  requireStructuredHost,
  runtimeBotChats,
  startBotSession,
  type BotSendHooks
} from '../../../bots/bot-chat-session'
import { chatThatTookIt } from '../../../bots/bot-automation-sessions'
import {
  boardWithAskComment,
  boardWithoutAskComment,
  canvasAskAnchor
} from '../../canvas/canvas-bot-ask-comment'
import { CanvasError } from '../../canvas/canvas-error'
import { personOnly } from './bots-caller-gates'
import { defineMethod, InvalidArgumentError } from '../core'

export const BOT_CANVAS_ASK_METHOD = defineMethod({
  name: 'bots.canvasAsk',
  permission: 'workspace',
  params: BotCanvasAskParams,
  handler: async ({ botId, chat, ask }, context): Promise<BotCanvasAskResult> => {
    const { runtime } = context
    runtime.bots.assertEnabled()
    personOnly(context, 'Only a person asks a bot from a board, in Orca.')
    const bot = runtime.bots.list().find((entry) => entry.id === botId)
    if (!bot) {
      throw new InvalidArgumentError('bot_not_found')
    }
    const canvas = runtime.getCanvasService()
    const board = canvas.getBoard(ask.boardId)
    // Refused before any chat exists; the write checks again under the bot's lock.
    canvasAskAnchor(board, ask)
    if (board.items.length >= CANVAS_MAX_ITEMS_PER_BOARD) {
      throw new CanvasError('limit_exceeded', 'This board has no room for another comment.')
    }
    const commentId = canvas.newItemId()
    const text = botCanvasAskKickoff({
      boardId: ask.boardId,
      commentId,
      objective: ask.objective,
      content: canvasAskContent(board, ask)
    })

    const newSessionId =
      chat === 'new'
        ? await startBotSession(runtime, bot, { actsFor: { actsFor: [...OWNER_ACTS_FOR] } })
        : null
    const closeNewChat = async (): Promise<void> => {
      if (newSessionId) {
        await closeBotSession(runtime, newSessionId).catch((error: unknown) =>
          console.warn('[bots] could not close a refused board chat', error)
        )
      }
    }

    const progress: { written?: { sessionId: string; rev: number }; sending?: true } = {}
    const hooks: BotSendHooks = {
      beforeSend: (sessionId) => {
        const askedBot = { target: { kind: 'local' as const }, botId, sessionId }
        const result = canvas.change(ask.boardId, (current, deps) =>
          boardWithAskComment(current, { commentId, askedBot, ask }, deps)
        )
        progress.written = { sessionId, rev: result.upserted[0].rev }
      },
      sending: () => {
        progress.sending = true
      }
    }
    /** Takes the comment back, and the new chat with it, unless someone already answered there. */
    const takeBack = async (): Promise<void> => {
      if (progress.written) {
        try {
          const { rev } = progress.written
          const removed = canvas.change(ask.boardId, (current, deps) =>
            boardWithoutAskComment(current, { id: commentId, rev }, deps)
          )
          if (!removed) {
            return
          }
        } catch (error) {
          console.warn('[bots] could not take back a board comment', error)
        }
      }
      await closeNewChat()
    }

    const chats = runtimeBotChats(runtime)
    let sent: Awaited<ReturnType<typeof chats.sendToChat>>
    try {
      if (newSessionId) {
        await (
          await requireStructuredHost(runtime)
        )
          .setUserConversationName(newSessionId, ask.objective.slice(0, 80), 'rename')
          .catch((error: unknown) => console.warn('[bots] could not name a board chat', error))
      }
      // No `from`: the turn is the person's own message.
      sent = newSessionId
        ? await chats.sendToSession(bot.id, newSessionId, text, undefined, undefined, hooks)
        : await chats.sendToChat(bot.id, text, undefined, undefined, hooks)
    } catch (error) {
      if (progress.sending && progress.written) {
        return { sessionId: progress.written.sessionId, commentId, delivery: 'unknown' }
      }
      await takeBack()
      throw error
    }
    try {
      chatThatTookIt(sent)
    } catch (error) {
      await takeBack()
      throw error
    }
    const { outcome } = sent
    const state = outcome.kind === 'sent' ? outcome.submission?.dispatchState : 'accepted'
    return {
      sessionId: sent.sessionId,
      commentId,
      delivery: state === 'accepted' ? 'accepted' : 'unknown'
    }
  }
})
