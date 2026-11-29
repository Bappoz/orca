import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { INK_DEFAULT_STROKE_WIDTH } from '../ink/ink-stroke-path'

export function absentFieldDefault(item: CanvasItem, key: string): unknown {
  switch (key) {
    case 'attachedTo':
      return null
    case 'locked':
      return false
    case 'color':
    case 'stroke':
      return 'default'
    case 'strokeWidth':
      return item.kind === 'ink' ? INK_DEFAULT_STROKE_WIDTH : item.kind === 'arrow' ? 2 : undefined
    case 'startHead':
      return item.kind === 'arrow' ? 'none' : undefined
    case 'endHead':
      return item.kind === 'arrow' ? 'arrow' : undefined
  }
  return undefined
}
