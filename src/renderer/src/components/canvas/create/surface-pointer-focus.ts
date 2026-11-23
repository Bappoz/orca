import type React from 'react'
import { isEditableTarget } from '@/lib/text-input/focus/editable-target'

/** Focuses the surface on a press inside it; a portaled popover bubbles through React but is outside its DOM. */
export function focusSurfaceOnPointerDown(
  root: HTMLElement | null,
  event: React.PointerEvent
): void {
  const target = event.target
  if (!root || !(target instanceof Node) || !root.contains(target) || isEditableTarget(target)) {
    return
  }
  root.focus({ preventScroll: true })
}
