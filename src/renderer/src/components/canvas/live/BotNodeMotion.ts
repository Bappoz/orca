// One-shot bot node motion: only a change seen while mounted counts, never a first read or reconnect.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

function subscribeToVisibility(listener: () => void): () => void {
  document.addEventListener('visibilitychange', listener)
  return () => document.removeEventListener('visibilitychange', listener)
}

const readHidden = (): boolean => document.visibilityState === 'hidden'

export function useBotWindowHidden(): boolean {
  return useSyncExternalStore(subscribeToVisibility, readHidden, readHidden)
}

export type BotMotionFacts = {
  needsYou: boolean
  running: readonly string[]
  done: readonly string[]
}

export function botMotionCue(
  previous: BotMotionFacts | null,
  next: BotMotionFacts
): 'nudge' | 'settle' | null {
  if (!previous) {
    return null
  }
  if (next.needsYou && !previous.needsYou) {
    return 'nudge'
  }
  return next.done.some((key) => previous.running.includes(key)) ? 'settle' : null
}

/** `facts` is null while the bot's work cannot be observed, which forgets the baseline. */
export function useBotMotionCue(facts: BotMotionFacts | null): {
  cue: 'nudge' | 'settle' | null
  clearCue: () => void
} {
  const previous = useRef<BotMotionFacts | null>(null)
  const [cue, setCue] = useState<'nudge' | 'settle' | null>(null)
  useEffect(() => {
    const next = facts ? botMotionCue(previous.current, facts) : null
    previous.current = facts
    if (next) {
      setCue(next)
    }
  }, [facts])
  return { cue, clearCue: () => setCue(null) }
}
