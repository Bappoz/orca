import type { CanvasColor } from '../../../../../shared/canvas/canvas-model'

/** 'default' is how undo restores an absent optional colour, so it must look like absent. */
export function explicitColor(
  color: CanvasColor | undefined
): Exclude<CanvasColor, 'default'> | null {
  return color === undefined || color === 'default' ? null : color
}
