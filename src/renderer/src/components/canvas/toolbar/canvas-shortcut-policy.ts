import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { isEditableTarget } from '@/lib/text-input/focus/editable-target'
import { textInputOwnsComposition } from '../../../../../shared/keybindings/text-input-shortcut-policy'

/** Canvas keys act only on the canvas itself: never while a note, input or terminal takes the typing. */
export function canvasShortcutAllowed(event: KeyboardEvent, root: HTMLElement): boolean {
  const target = event.target
  if (event.defaultPrevented || !(target instanceof Node) || !root.contains(target)) {
    return false
  }
  if (isImeOwnedKeyboardEvent(event) || textInputOwnsComposition(event)) {
    return false
  }
  // xterm's helper textarea is not "editable" to the app router, so the terminal is checked by container;
  // node controls (footer, live header) own their keys too.
  if (
    target instanceof Element &&
    target.closest('.xterm, [data-terminal-pane], [data-canvas-node-controls]')
  ) {
    return false
  }
  return !isEditableTarget(target)
}
