import React from 'react'
import { nextRovingFocusIndex, WRAPPING_ROVING_KEYS } from '@/lib/roving-focus-index'

function enabledButtons(toolbar: HTMLElement): HTMLButtonElement[] {
  return Array.from(toolbar.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
}

function setTabStop(toolbar: HTMLElement, stop: Element | undefined): void {
  for (const button of toolbar.querySelectorAll('button')) {
    button.tabIndex = button === stop ? 0 : -1
  }
}

/** The button on the visual row above or below `from` that sits closest to it sideways;
 *  null on the outer row, undefined when the toolbar has a single row. */
function adjacentRowButton(
  buttons: readonly HTMLButtonElement[],
  from: HTMLButtonElement,
  down: boolean
): HTMLButtonElement | null | undefined {
  const origin = from.getBoundingClientRect()
  const others = buttons.map((button) => ({ button, rect: button.getBoundingClientRect() }))
  const beyond = others.filter(({ rect }) =>
    down ? rect.top >= origin.bottom : rect.bottom <= origin.top
  )
  if (beyond.length === 0) {
    const wrapped = others.some(
      ({ rect }) => rect.top >= origin.bottom || rect.bottom <= origin.top
    )
    return wrapped ? null : undefined
  }
  const nearest = beyond.reduce((best, next) =>
    (down ? next.rect.top < best.rect.top : next.rect.top > best.rect.top) ? next : best
  )
  const sideways = (rect: DOMRect): number =>
    Math.abs(rect.left + rect.width / 2 - (origin.left + origin.width / 2))
  return beyond
    .filter(({ rect }) => rect.top < nearest.rect.bottom && rect.bottom > nearest.rect.top)
    .reduce((best, next) => (sideways(next.rect) < sideways(best.rect) ? next : best)).button
}

/** Gives a toolbar of buttons one Tab stop, moved by the arrows, Home and End. */
export function useRovingToolbarFocus(toolbar: HTMLElement | null): {
  onFocus: (event: React.FocusEvent<HTMLElement>) => void
  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void
} {
  const lastStop = React.useRef<Element>(null)
  // Every render, because buttons mount and lock with the selection.
  React.useLayoutEffect(() => {
    if (!toolbar) {
      return
    }
    const buttons = enabledButtons(toolbar)
    setTabStop(toolbar, buttons.find((button) => button === lastStop.current) ?? buttons[0])
  })
  return {
    onFocus: (event) => {
      const { currentTarget, target } = event
      if (enabledButtons(currentTarget).some((button) => button === target)) {
        lastStop.current = target
        setTabStop(currentTarget, target)
      }
    },
    onKeyDown: (event) => {
      // A menu trigger claims its own arrow; a portalled menu's keys are not the toolbar's.
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) {
        return
      }
      const buttons = enabledButtons(event.currentTarget)
      const current = event.target instanceof HTMLButtonElement ? buttons.indexOf(event.target) : -1
      const from = buttons[current]
      if (!from) {
        return
      }
      const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown'
      const row = vertical ? adjacentRowButton(buttons, from, event.key === 'ArrowDown') : undefined
      const index = nextRovingFocusIndex(event.key, current, buttons.length, WRAPPING_ROVING_KEYS)
      const next = row === undefined ? (index === null ? undefined : buttons[index]) : (row ?? from)
      if (next) {
        event.preventDefault()
        event.stopPropagation()
        next.focus()
      }
    }
  }
}
