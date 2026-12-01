import React from 'react'

const NODE = '.react-flow__node'

/** Remembers the node focus entered the bar from; Escape or Shift+Tab inside the bar goes back.
 *  Shift+Tab alone would reach the last node instead: the bar is portalled after them all. */
export function usePropertiesBarFocus(
  root: React.RefObject<HTMLElement | null>,
  bar: HTMLElement | null
): {
  onFocus: (event: React.FocusEvent<HTMLElement>) => void
  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void
} {
  const origin = React.useRef<HTMLElement>(null)
  // Layout cleanup still sees focus inside a bar that is about to be removed.
  React.useLayoutEffect(
    () => () => {
      if (bar?.contains(document.activeElement)) {
        root.current?.focus({ preventScroll: true })
      }
    },
    [bar, root]
  )
  return {
    onFocus: ({ currentTarget, relatedTarget }) => {
      if (relatedTarget instanceof Node && !currentTarget.contains(relatedTarget)) {
        origin.current =
          relatedTarget instanceof Element ? relatedTarget.closest<HTMLElement>(NODE) : null
      }
    },
    onKeyDown: (event) => {
      if (event.key !== 'Escape' && !(event.key === 'Tab' && event.shiftKey)) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      // A culled or deleted node is detached but keeps its classes.
      const node =
        origin.current?.isConnected && origin.current.matches('.selected')
          ? origin.current
          : root.current?.querySelector<HTMLElement>(`${NODE}.selected`)
      ;(node ?? root.current)?.focus({ preventScroll: true })
    }
  }
}
