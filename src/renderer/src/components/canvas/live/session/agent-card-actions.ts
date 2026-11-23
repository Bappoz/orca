export type AgentCardActionInput = {
  local: boolean
  hasTab: boolean
  hasPty: boolean
  worker: { dispatchId: string } | null
  keepOpenSupported: boolean
  interactivePrompt: boolean
}

export type AgentCardActions = {
  send: boolean
  reply: boolean
  openTab: boolean
  close: boolean
  stop: boolean
  keepOpen: boolean
  release: boolean
}

/** What a card's footer offers; send and reply are computed for the input row that follows. */
export function agentCardActions(input: AgentCardActionInput): AgentCardActions {
  const { local, hasTab, worker } = input
  const send = local && hasTab && input.hasPty
  return {
    send,
    reply: send && input.interactivePrompt,
    openTab: local && hasTab,
    close: local && hasTab,
    stop: local && worker !== null,
    keepOpen: local && worker !== null && input.keepOpenSupported,
    release: local && worker !== null
  }
}
