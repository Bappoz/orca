import { newAgentPromptOutcome } from '@/lib/agent-session/launch/prompt/new-agent-prompt-outcome'

type LaunchDelivery = Parameters<typeof newAgentPromptOutcome>[0]['delivery']

/** A launch can warn "may not have reached it" and still report PTY success; the warning wins. */
export function agentPromptDeliveryTracker(): {
  markUnconfirmed: () => void
  confirmed: (delivery: LaunchDelivery | undefined) => Promise<boolean>
} {
  let unconfirmed = false
  return {
    markUnconfirmed: () => {
      unconfirmed = true
    },
    confirmed: (delivery) =>
      delivery
        ? newAgentPromptOutcome({ delivery }).then((outcome) => outcome.delivered && !unconfirmed)
        : Promise.resolve(false)
  }
}
