import type React from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Separator } from '@/components/ui/separator'
import { useTranslate } from '@/i18n/use-translate'
import {
  CANVAS_COLORS,
  type CanvasColor,
  type CanvasItem
} from '../../../../../shared/canvas/canvas-model'
import type { CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import { INK_DEFAULT_STROKE_WIDTH } from '../ink/ink-stroke-path'
import { hasStroke, headOps, strokeOps, strokeWidthOps } from './properties-bar-actions'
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
  const lines = items.filter((item) => item.kind === 'ink' || item.kind === 'arrow')
  const widthOf = (item: (typeof lines)[number]): number =>
    item.strokeWidth ?? (item.kind === 'ink' ? INK_DEFAULT_STROKE_WIDTH : 2)
  const firstWidth = lines[0] ? widthOf(lines[0]) : null
  const width = lines.every((item) => widthOf(item) === firstWidth) ? firstWidth : null
  const arrows = items.filter((item) => item.kind === 'arrow')
  const startHead = arrows.every((item) => (item.startHead ?? 'none') === 'arrow')
  const endHead = arrows.every((item) => (item.endHead ?? 'arrow') === 'arrow')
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
      {lines.length ? (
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
      {arrows.length ? (
        <>
          <Separator orientation="vertical" className="mx-0.5 h-5" />
          <PropertyButton
            icon={ArrowLeft}
            label={t('canvas.properties.startHead', 'Start arrowhead')}
            pressed={startHead}
            disabled={headOps(items, 'startHead', 'arrow').length === 0}
            onClick={() => run(headOps(items, 'startHead', startHead ? 'none' : 'arrow'))}
          />
          <PropertyButton
            icon={ArrowRight}
            label={t('canvas.properties.endHead', 'End arrowhead')}
            pressed={endHead}
            disabled={headOps(items, 'endHead', 'arrow').length === 0}
            onClick={() => run(headOps(items, 'endHead', endHead ? 'none' : 'arrow'))}
          />
        </>
      ) : null}
    </>
  )
}
