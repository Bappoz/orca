import type React from 'react'
import { Separator } from '@/components/ui/separator'
import { useTranslate } from '@/i18n/use-translate'
import {
  CANVAS_COLORS,
  type CanvasColor,
  type CanvasItem
} from '../../../../../shared/canvas/canvas-model'
import type { CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import { INK_DEFAULT_STROKE_WIDTH } from '../ink/ink-stroke-path'
import { hasStroke, strokeOps, strokeWidthOps } from './properties-bar-actions'
import { PropertyButton } from './PropertyButton'

const STROKE_SWATCH: Record<CanvasColor, string> = {
  default: 'border-[var(--canvas-shape-stroke)]',
  yellow: 'border-[var(--canvas-note-yellow)]',
  green: 'border-[var(--canvas-note-green)]',
  blue: 'border-[var(--canvas-note-blue)]',
  purple: 'border-[var(--canvas-note-purple)]',
  red: 'border-[var(--canvas-note-red)]',
  gray: 'border-[var(--canvas-note-gray)]'
}

export function StrokeControls({
  items,
  colorLabels,
  leadingSeparator,
  run
}: {
  items: readonly CanvasItem[]
  colorLabels: Record<CanvasColor, string>
  leadingSeparator: boolean
  run: (ops: CanvasOp[]) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const stroked = items.filter(hasStroke)
  if (stroked.length === 0) {
    return null
  }
  const firstStroke = stroked[0].stroke ?? 'default'
  const stroke = stroked.every((item) => (item.stroke ?? 'default') === firstStroke)
    ? firstStroke
    : null
  const ink = items.filter((item) => item.kind === 'ink')
  const firstWidth = ink[0]?.strokeWidth ?? INK_DEFAULT_STROKE_WIDTH
  const width = ink.every((item) => (item.strokeWidth ?? INK_DEFAULT_STROKE_WIDTH) === firstWidth)
    ? firstWidth
    : null
  return (
    <>
      {leadingSeparator ? <Separator orientation="vertical" className="mx-0.5 h-5" /> : null}
      {CANVAS_COLORS.map((color) => (
        <PropertyButton
          key={color}
          label={t('canvas.properties.stroke', '{{color}} stroke', { color: colorLabels[color] })}
          pressed={stroke === color}
          disabled={strokeOps(items, color).length === 0}
          onClick={() => run(strokeOps(items, color))}
        >
          <span className={`size-4 rounded-full border-2 ${STROKE_SWATCH[color]}`} />
        </PropertyButton>
      ))}
      {ink.length ? (
        <>
          <Separator orientation="vertical" className="mx-0.5 h-5" />
          {[2, 4, 8].map((value) => (
            <PropertyButton
              key={value}
              label={t('canvas.properties.strokeWidth', '{{width}} stroke width', {
                width: String(value)
              })}
              pressed={width === value}
              disabled={strokeWidthOps(items, value).length === 0}
              onClick={() => run(strokeWidthOps(items, value))}
            >
              {value}
            </PropertyButton>
          ))}
        </>
      ) : null}
    </>
  )
}
