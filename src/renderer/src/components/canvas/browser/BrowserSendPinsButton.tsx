import { useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { MessageCircleQuestion, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { useTranslate } from '@/i18n/use-translate'
import type {
  CanvasBrowserItem,
  CanvasCommentItem
} from '../../../../../shared/canvas/canvas-model'
import { BOT_CANVAS_ASK_MAX_ITEMS } from '../../../../../shared/bots/bot-canvas-ask'
import { openCanvasAskForItems, useCanvasAskStore } from '../ask/canvas-ask-store'
import { canvasBrowserPins } from '../../../../../shared/canvas/canvas-browser-source'
import { useCanvasStore } from '../state/canvas-store'
import { openBrowserPinAgentSend } from './browser-pin-agent-send'
import { useKeepEventsFromFlow } from '../live/nodes/keep-events-from-flow'

export function BrowserSendPinsButton({
  boardId,
  item,
  destination
}: {
  boardId: string
  item: CanvasBrowserItem
  destination: 'agent' | 'bot'
}) {
  const t = useTranslate()
  const flow = useReactFlow()
  const board = useCanvasStore((state) => state.boardsById[boardId])
  const [open, setOpen] = useState(false)
  const [content, setContent] = useState<HTMLDivElement | null>(null)
  useKeepEventsFromFlow(content)
  const pins = canvasBrowserPins(board?.items ?? [], item.id).filter((pin) => !pin.resolved)
  const toBot = destination === 'bot'
  const label = toBot
    ? t('canvas.browser.askBotPins', 'Ask bot about pins')
    : t('canvas.browser.sendPins', 'Send pins to agent')
  const exceedsAskLimit = toBot && pins.length > BOT_CANVAS_ASK_MAX_ITEMS
  const choose = (selection: CanvasCommentItem[]) => {
    if (toBot) {
      const node = flow.getInternalNode(item.id)
      const position = node?.internals.positionAbsolute ?? item
      openCanvasAskForItems(
        boardId,
        selection.map((pin) => pin.id),
        {
          x: Math.round(position.x + (node?.measured.width ?? item.w) + 24),
          y: Math.round(position.y)
        }
      )
    } else {
      openBrowserPinAgentSend(boardId, item, selection)
    }
    setOpen(false)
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
          {toBot ? <MessageCircleQuestion className="size-4" /> : <Send className="size-4" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        ref={setContent}
        align="end"
        aria-label={label}
        className="w-64"
        data-canvas-node-controls
        onCloseAutoFocus={(event) => {
          if (toBot && useCanvasAskStore.getState().request?.boardId === boardId) {
            event.preventDefault()
          }
        }}
      >
        <div className="scrollbar-sleek max-h-64 overflow-y-auto">
          <Button
            className="w-full justify-start"
            variant="ghost"
            size="sm"
            disabled={exceedsAskLimit}
            onClick={() => choose(pins)}
          >
            {t('canvas.browser.sendAllPins', 'All open pins')}
          </Button>
          {exceedsAskLimit ? (
            <p className="px-2 text-xs text-muted-foreground">
              {t('canvas.browser.askBotPinLimit', 'Ask about up to {{count}} pins at a time.', {
                count: BOT_CANVAS_ASK_MAX_ITEMS
              })}
            </p>
          ) : null}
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
        </div>
      </PopoverContent>
    </Popover>
  )
}
