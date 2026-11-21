import React from 'react'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'

const CLOCK_MS = 60_000

/** Ticks once a minute, so elapsed and "ended … ago" labels stay fresh without per-second renders.
 *  Paused while the window is hidden; it catches up as soon as the window shows again. */
export function useMinuteClock(): number {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(
    () => installWindowVisibilityInterval({ run: () => setNow(Date.now()), intervalMs: CLOCK_MS }),
    []
  )
  return now
}
