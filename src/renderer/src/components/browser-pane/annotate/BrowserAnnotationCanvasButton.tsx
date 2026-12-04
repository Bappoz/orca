import { useEffect, useRef, useState } from 'react'
import { LayoutDashboard } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import type { CanvasBoardSummary } from '../../../../../shared/canvas/canvas-ops'
import type { BrowserPageAnnotation } from '../../../../../shared/browser/element-grab/browser-grab-types'
import { useBrowserSnapshotPermission } from '../../canvas/browser/use-browser-snapshot-permission'
import { canvasPageLink } from '../../canvas/browser/canvas-browser-route'
import { putBrowserAnnotationsOnCanvas } from '../../canvas/browser/put-browser-annotations'
import { listBoards } from '../../canvas/state/canvas-board-client'
import { reportCanvasFailure } from '../../canvas/state/canvas-store'

export function BrowserAnnotationCanvasButton({
  annotations,
  disabled
}: {
  annotations: BrowserPageAnnotation[]
  disabled: boolean
}) {
  const t = useTranslate()
  const enabled = useAppStore((state) => state.settings?.showCanvasButton === true)
  const permitCapture = useBrowserSnapshotPermission()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [boards, setBoards] = useState<CanvasBoardSummary[]>()
  const operation = useRef<AbortController | null>(null)
  const pageId = annotations[0]?.browserPageId
  useEffect(() => () => operation.current?.abort(), [pageId])
  const label = t('canvas.browser.putOnCanvas', 'Put on canvas')
  if (!enabled || !pageId) {
    return null
  }
  const choose = (board: CanvasBoardSummary): void => {
    const state = useAppStore.getState()
    const page = Object.values(state.browserPagesByWorkspace)
      .flat()
      .find((entry) => entry.id === pageId)
    const link = page ? canvasPageLink(state, page) : null
    if (operation.current) {
      return
    }
    if (!link) {
      toast.error(
        t('canvas.browser.tabUnavailable', 'This browser tab is unavailable for canvas capture.')
      )
      return
    }
    const controller = new AbortController()
    operation.current = controller
    setOpen(false)
    setBusy(true)
    void permitCapture()
      .then(async (allowed) => {
        if (!allowed) {
          return
        }
        const result = await putBrowserAnnotationsOnCanvas(
          board.id,
          link,
          annotations,
          controller.signal
        )
        if (result.missing) {
          toast.warning(
            t('canvas.browser.putPartial', 'Snapshot on canvas. {{count}} pins still missing.', {
              count: result.missing
            })
          )
        } else if (result.placed) {
          toast.success(
            t('canvas.browser.putDone', 'Added {{count}} pins to {{board}}.', {
              count: result.placed,
              board: board.name
            })
          )
        } else if (result.skipped) {
          toast.info(t('canvas.browser.putAlready', 'These annotations are already on this board.'))
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          reportCanvasFailure(
            error,
            t('canvas.browser.putFailed', 'Could not add annotations to the board.')
          )
        }
      })
      .finally(() => {
        operation.current = null
        setBusy(false)
      })
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) {
          setBoards(undefined)
          void listBoards().then(setBoards, (error: unknown) => {
            setOpen(false)
            reportCanvasFailure(
              error,
              t('canvas.browser.boardsFailed', 'Could not load Canvas boards.')
            )
          })
        }
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              disabled={busy || disabled}
              aria-label={label}
            >
              <LayoutDashboard className="size-3.5" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-64">
        <Command>
          <CommandInput placeholder={t('canvas.browser.findBoard', 'Find a Canvas board')} />
          <CommandList>
            <CommandEmpty>
              {boards
                ? t('canvas.browser.noBoards', 'No matching boards')
                : t('canvas.browser.loadingBoards', 'Loading boards')}
            </CommandEmpty>
            {boards?.map((board) => (
              <CommandItem
                key={board.id}
                value={board.id}
                keywords={[board.name]}
                onSelect={() => choose(board)}
              >
                {board.name}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
