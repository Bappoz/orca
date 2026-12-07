export type AskDestination = 'agent' | 'bot'

export function destinationSwitchBlocked(pending: Record<AskDestination, boolean>): boolean {
  return pending.agent || pending.bot
}

/** A late settle from a hidden destination must not close the bar over the other one's draft. */
export function mayCloseFrom(args: { shown: AskDestination; finished: AskDestination }): boolean {
  return args.shown === args.finished
}
