import type { AgentMessageSource } from '../../shared/agent-session/journal/agent-session-message-source'
import type { TookOverNotice } from '../../shared/native-chat/took-over-notice'

/** Who a bot chat's message is from: absent, a person; else another agent, or one of Orca's own turns. */
export type BotChatSender =
  | AgentMessageSource
  | 'bot-created'
  | 'card-answer'
  | { kind: 'took-over'; tookOver: TookOverNotice }

/** The body fields that say who sent it. */
export function botChatSenderFields(from: BotChatSender | undefined) {
  return from === 'bot-created' || from === 'card-answer'
    ? { origin: from }
    : from?.kind === 'took-over'
      ? { origin: 'took-over' as const, tookOver: from.tookOver }
      : from
        ? { from }
        : {}
}
