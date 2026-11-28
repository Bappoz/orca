import React from 'react'

const KEEP_FROM_FLOW = ['pointerdown', 'mousedown', 'wheel', 'dblclick'] as const
const NO_EXTRA_EVENTS: readonly string[] = []

/** React Flow's drag, zoom and double-click listen natively on ancestors; stopping here keeps the
 *  element's clicks, drags and wheel from moving the board. Descendants still get them. */
export function useKeepEventsFromFlow(
  element: HTMLElement | null,
  extraEvents: readonly string[] = NO_EXTRA_EVENTS,
  baseEvents: readonly string[] = KEEP_FROM_FLOW
): void {
  React.useEffect(() => {
    if (!element) {
      return
    }
    const stop = (event: Event): void => event.stopPropagation()
    const listeners = new AbortController()
    for (const type of [...baseEvents, ...extraEvents]) {
      element.addEventListener(type, stop, { signal: listeners.signal })
    }
    return () => listeners.abort()
  }, [baseEvents, element, extraEvents])
}
