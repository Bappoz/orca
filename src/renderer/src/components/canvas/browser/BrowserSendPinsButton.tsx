import { useState } from 'react'
import { Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import type {
  CanvasBrowserItem,
  CanvasCommentItem
} from '../../../../../shared/canvas/canvas-model'
import { canvasBrowserPins } from '../../../../../shared/canvas/canvas-browser-source'
import { useCanvasStore } from '../state/canvas-store'
import { openBrowserPinAgentSend } from './browser-pin-agent-send'
import { useKeepEventsFromFlow } from '../live/nodes/keep-events-from-flow'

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
  const [open, setOpen] = useState(false)
  const [content, setContent] = useState<HTMLDivElement | null>(null)
  useKeepEventsFromFlow(content)
  const pins = canvasBrowserPins(board?.items ?? [], item.id).filter((pin) => !pin.resolved)
  const label = t('canvas.browser.sendPins', 'Send pins to agent')
  const current = mode?.id === `canvas-annotations:${boardId}:${item.id}`
  const choose = (selection: CanvasCommentItem[]) => {
    setOpen(false)
    openBrowserPinAgentSend(boardId, item, selection)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          title={label}
          disabled={!pins.length}
        >
          <Send className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        ref={setContent}
        align="end"
        aria-label={label}
        className="scrollbar-sleek max-h-64 w-64 overflow-y-auto p-1.5"
        data-canvas-node-controls
      >
        <Button
          className="w-full justify-start"
          variant="ghost"
          size="sm"
          onClick={() => choose(pins)}
        >
          {t('canvas.browser.sendAllPins', 'All open pins')}
        </Button>
        <Separator className="my-1" />
        {pins.map((pin, index) => (
          <Button
            key={pin.id}
            className="w-full justify-start"
            variant="ghost"
            size="sm"
            onClick={() => choose([pin])}
          >
            <span className="shrink-0 text-muted-foreground">{index + 1}</span>
            <span className="min-w-0 truncate">{pin.thread[0]?.body}</span>
          </Button>
        ))}
        {current && mode.eligiblePaneKeys.length === 0 ? (
          <p className="px-2 py-1 text-xs text-muted-foreground">
            {t('canvas.browser.noAgentTargets', 'No running agent in this workspace')}
          </p>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
