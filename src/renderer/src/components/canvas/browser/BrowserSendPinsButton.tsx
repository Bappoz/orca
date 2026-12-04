import { Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import type { CanvasBrowserItem } from '../../../../../shared/canvas/canvas-model'
import { canvasBrowserPins } from '../../../../../shared/canvas/canvas-browser-source'
import { useCanvasStore } from '../state/canvas-store'
import { openBrowserPinAgentSend } from './browser-pin-agent-send'

export function BrowserSendPinsButton({
  boardId,
  item
}: {
  boardId: string
  item: CanvasBrowserItem
}) {
  const t = useTranslate()
  const board = useCanvasStore((state) => state.boardsById[boardId])
  const mode = useAppStore((state) => state.agentSendPopoverTargetMode)
  const pins = canvasBrowserPins(board?.items ?? [], item.id).filter((pin) => !pin.resolved)
  const label = t('canvas.browser.sendPins', 'Send pins to agent')
  const current = mode?.id === `canvas-annotations:${boardId}:${item.id}`
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          title={label}
          disabled={!pins.length}
        >
          <Send className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="scrollbar-sleek max-h-64 overflow-y-auto"
        data-canvas-node-controls
      >
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => openBrowserPinAgentSend(boardId, item, pins)}>
          {t('canvas.browser.sendAllPins', 'All open pins')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {pins.map((pin, index) => (
          <DropdownMenuItem
            key={pin.id}
            onSelect={() => openBrowserPinAgentSend(boardId, item, [pin])}
          >
            <span className="shrink-0 text-muted-foreground">{index + 1}</span>
            <span className="max-w-64 truncate">{pin.thread[0]?.body}</span>
          </DropdownMenuItem>
        ))}
        {current && mode.eligiblePaneKeys.length === 0 ? (
          <DropdownMenuLabel className="text-muted-foreground">
            {t('canvas.browser.noAgentTargets', 'No running agent in this workspace')}
          </DropdownMenuLabel>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
