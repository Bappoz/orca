import React from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { CANVAS_COLORS, type CanvasColor } from '../../../../../shared/canvas/canvas-model'
import { useCanvasStore } from '../state/canvas-store'
import {
  CANVAS_BACKGROUNDS,
  CANVAS_EDGE_STYLES,
  pickOneOf,
  type CanvasViewOptions
} from '../state/canvas-view-options'

/** Per-profile canvas display options; each entry changes something the canvas renders or creates. */
export function CanvasViewOptionsMenu(): React.JSX.Element {
  const t = useTranslate()
  const options = useCanvasStore((s) => s.viewOptions)
  const setViewOption = useCanvasStore((s) => s.setViewOption)
  const backgrounds: Record<CanvasViewOptions['background'], string> = {
    dots: t('canvas.view.background.dots', 'Dots'),
    lines: t('canvas.view.background.lines', 'Lines'),
    none: t('canvas.view.background.none', 'None')
  }
  const edgeStyles: Record<CanvasViewOptions['edgeStyle'], string> = {
    default: t('canvas.view.edges.default', 'By message type'),
    curved: t('canvas.view.edges.curved', 'Curved'),
    step: t('canvas.view.edges.step', 'Stepped'),
    straight: t('canvas.view.edges.straight', 'Straight')
  }
  const colors: Record<CanvasColor, string> = {
    default: t('canvas.properties.colors.default', 'Default'),
    yellow: t('canvas.properties.colors.yellow', 'Yellow'),
    green: t('canvas.properties.colors.green', 'Green'),
    blue: t('canvas.properties.colors.blue', 'Blue'),
    purple: t('canvas.properties.colors.purple', 'Purple'),
    red: t('canvas.properties.colors.red', 'Red'),
    gray: t('canvas.properties.colors.gray', 'Gray')
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="icon-sm" variant="ghost" aria-label={t('canvas.view.title', 'View options')}>
          <SlidersHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="bottom" align="end">
        <DropdownMenuLabel>{t('canvas.view.background.label', 'Background')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={options.background}
          onValueChange={(value) => {
            const background = pickOneOf(CANVAS_BACKGROUNDS, value)
            if (background) {
              setViewOption('background', background)
            }
          }}
        >
          {CANVAS_BACKGROUNDS.map((value) => (
            <DropdownMenuRadioItem key={value} value={value}>
              {backgrounds[value]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{t('canvas.view.edges.label', 'Run connections')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={options.edgeStyle}
          onValueChange={(value) => {
            const edgeStyle = pickOneOf(CANVAS_EDGE_STYLES, value)
            if (edgeStyle) {
              setViewOption('edgeStyle', edgeStyle)
            }
          }}
        >
          {CANVAS_EDGE_STYLES.map((value) => (
            <DropdownMenuRadioItem key={value} value={value}>
              {edgeStyles[value]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuCheckboxItem
          checked={options.messageAnimations}
          onCheckedChange={(checked) => setViewOption('messageAnimations', checked === true)}
        >
          {t('canvas.view.messageAnimations', 'Animate messages')}
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          checked={options.snapToGrid}
          onCheckedChange={(checked) => setViewOption('snapToGrid', checked === true)}
        >
          {t('canvas.view.snapToGrid', 'Snap to grid')}
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={options.minimapDefault}
          onCheckedChange={(checked) => setViewOption('minimapDefault', checked === true)}
        >
          {t('canvas.view.minimapDefault', 'Show minimap')}
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{t('canvas.view.noteColor', 'New note color')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={options.defaultNoteColor}
          onValueChange={(value) => {
            const color = pickOneOf(CANVAS_COLORS, value)
            if (color) {
              setViewOption('defaultNoteColor', color)
            }
          }}
        >
          {CANVAS_COLORS.map((value) => (
            <DropdownMenuRadioItem key={value} value={value}>
              {colors[value]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
