import React from 'react'

const CLOCK_MS = 60_000

/** Ticks once a minute, so elapsed and "ended … ago" labels stay fresh without per-second renders. */
export function useMinuteClock(): number {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_MS)
    return () => clearInterval(timer)
  }, [])
  return now
}
