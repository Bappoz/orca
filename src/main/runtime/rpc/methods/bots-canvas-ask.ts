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
    // The same person gate as approvals. On a paired window it trusts the device credential and the
    // client's own claim to be a person's: nothing in Orca binds a person beyond that.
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
    /** False when the new chat is still running. */
    const closeNewChat = async (): Promise<boolean> => {
      if (!newSessionId) {
        return true
      }
      try {
        const closed = await closeBotSession(runtime, newSessionId)
        if (!closed.stopped) {
          console.warn('[bots] a refused board chat is still running', closed.reason)
        }
        return closed.stopped
      } catch (error) {
        console.warn('[bots] could not close a refused board chat', error)
        return false
      }
    }

    const progress: { written?: { sessionId: string; rev: number }; sending?: true } = {}
    const hooks: BotSendHooks = {
      beforeSend: async (sessionId) => {
        const askedBot = { target: { kind: 'local' as const }, botId, sessionId }
        const result = await canvas.change(ask.boardId, (current, deps) =>
          boardWithAskComment(current, { commentId, askedBot, ask }, deps)
        )
        progress.written = { sessionId, rev: result.upserted[0].rev }
      },
      sending: () => {
        progress.sending = true
      }
    }
    /** Takes the comment back, and the new chat with it, unless the comment has to stay. */
    const takeBack = async (): Promise<boolean> => {
      if (progress.written) {
        try {
          const { rev } = progress.written
          const removed = await canvas.change(ask.boardId, (current, deps) =>
            boardWithoutAskComment(current, { id: commentId, rev }, deps)
          )
          if (!removed) {
            return true
          }
        } catch (error) {
          // The comment stays, so the chat it points at must stay too.
          console.warn('[bots] could not take back a board comment', error)
          return true
        }
      }
      return closeNewChat()
    }
    const refuse = async (error: unknown): Promise<never> => {
      if (!(await takeBack()) && error instanceof Error) {
        error.message += " The new chat could not be stopped; it is in the bot's history."
      }
      throw error
    }

    const chats = runtimeBotChats(runtime)
    let sent: Awaited<ReturnType<typeof chats.sendToChat>>
    try {
      // No `from`: the turn is the person's own message.
      sent = newSessionId
        ? await chats.sendToSession(bot.id, newSessionId, text, undefined, undefined, hooks)
        : await chats.sendToChat(bot.id, text, undefined, undefined, hooks)
    } catch (error) {
      if (progress.sending && progress.written) {
        return { sessionId: progress.written.sessionId, commentId, delivery: 'unknown' }
      }
      return refuse(error)
    }
    try {
      chatThatTookIt(sent)
    } catch (error) {
      return refuse(error)
    }
    if (newSessionId) {
      // After the first turn, so the provider transcript the rename appends to exists; best effort.
      void requireStructuredHost(runtime)
        .then((host) =>
          host.setUserConversationName(newSessionId, ask.objective.slice(0, 80), 'rename')
        )
        .catch((error: unknown) => console.warn('[bots] could not name a board chat', error))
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
