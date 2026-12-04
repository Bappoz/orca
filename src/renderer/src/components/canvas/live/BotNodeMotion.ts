import { useState, useSyncExternalStore } from 'react'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'

function subscribeToVisibility(listener: () => void): () => void {
  document.addEventListener('visibilitychange', listener)
  return () => document.removeEventListener('visibilitychange', listener)
}

const readHidden = (): boolean => document.visibilityState === 'hidden'

export function useBotWindowHidden(): boolean {
  return useSyncExternalStore(subscribeToVisibility, readHidden, readHidden)
}

export type BotMotionFacts = {
  generation: number
  paused: boolean
  needsYou: boolean
  running: readonly string[]
  done: readonly string[]
}

type Cue = 'nudge' | 'settle'

export function botMotionCue(previous: BotMotionFacts | null, next: BotMotionFacts): Cue | null {
  if (!previous || previous.generation !== next.generation || previous.paused || next.paused) {
    return null
  }
  if (next.needsYou && !previous.needsYou) {
    return 'nudge'
  }
  return next.done.some((key) => previous.running.includes(key)) ? 'settle' : null
}

export function useBotMotionCue(facts: BotMotionFacts | null): {
  cue: Cue | null
  clearCue: () => void
} {
  const reduced = usePrefersReducedMotion()
  const [last, setLast] = useState<{
    facts: BotMotionFacts | null
    reduced: boolean
    cue: Cue | null
  }>({ facts, reduced, cue: null })
  let cue = last.cue
  if (last.facts !== facts || last.reduced !== reduced) {
    cue =
      facts &&
      !facts.paused &&
      !reduced &&
      !last.reduced &&
      facts.generation === last.facts?.generation
        ? (botMotionCue(last.facts, facts) ?? cue)
        : null
    setLast({ facts, reduced, cue })
  }
  return { cue, clearCue: () => setLast((state) => ({ ...state, cue: null })) }
}
