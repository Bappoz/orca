import React from 'react'
import { Map as MapIcon, Minus, Plus } from 'lucide-react'
import { Panel, useReactFlow, useViewport } from '@xyflow/react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useCanvasStore } from '../state/canvas-store'
import { formatZoomPercent } from './canvas-zoom'

function ControlButton({
  label,
  pressed,
  onClick,
  children
}: {
  label: string
  pressed?: boolean
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="icon-xs"
          variant={pressed ? 'secondary' : 'ghost'}
          aria-label={label}
          aria-pressed={pressed}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  )
}

export function CanvasZoomControls(): React.JSX.Element {
  const t = useTranslate()
  const { zoom } = useViewport()
  const { zoomIn, zoomOut, zoomTo } = useReactFlow()
  const minimapOpen = useCanvasStore((s) => s.minimapOpen)
  const toggleMinimap = useCanvasStore((s) => s.toggleMinimap)
  return (
    <Panel
      position="bottom-right"
      data-canvas-zoom-controls=""
      className="flex items-center gap-0.5 rounded-lg border border-border bg-popover p-0.5 text-popover-foreground shadow-sm"
    >
      <ControlButton label={t('canvas.zoom.out', 'Zoom out')} onClick={() => void zoomOut()}>
        <Minus />
      </ControlButton>
      <Button
        size="xs"
        variant="ghost"
        className="min-w-12"
        aria-label={t('canvas.zoom.reset', 'Zoom to 100%')}
        onClick={() => void zoomTo(1)}
      >
        <span className="tabular-nums">{formatZoomPercent(zoom)}</span>
      </Button>
      <ControlButton label={t('canvas.zoom.in', 'Zoom in')} onClick={() => void zoomIn()}>
        <Plus />
      </ControlButton>
      <ControlButton
        label={t('canvas.minimap.toggle', 'Toggle minimap')}
        pressed={minimapOpen}
        onClick={toggleMinimap}
      >
        <MapIcon />
      </ControlButton>
    </Panel>
  )
}
