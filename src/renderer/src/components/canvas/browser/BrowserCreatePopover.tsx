import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useShallow } from 'zustand/react/shallow'
import { Globe } from 'lucide-react'
import { useReactFlow } from '@xyflow/react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import type { BrowserPage } from '../../../../../shared/browser/workspaces/browser-workspace-types'
import { canvasCreateGeometry } from '../../../../../shared/canvas/canvas-create-geometry'
import {
  redactCanvasBrowserText,
  redactCanvasBrowserUrl
} from '../../../../../shared/canvas/canvas-browser-url-redaction'
import { canvasCenterPoint } from '../toolbar/use-canvas-shortcuts'
import { reportCanvasFailure, useCanvasStore } from '../state/canvas-store'
import { addBrowserCard } from './canvas-browser-writes'
import { canvasPageLink } from './canvas-browser-route'
import { useBrowserSnapshotPermission } from './use-browser-snapshot-permission'

export function BrowserCreatePopover() {
  const t = useTranslate()
  const permitCapture = useBrowserSnapshotPermission()
  const boardId = useCanvasStore((state) => state.activeBoardId)
  const [open, setOpen] = useState(false)
  const browserPages = useAppStore(
    useShallow((state) =>
      open
        ? Object.values(state.browserPagesByWorkspace).flatMap((pages) =>
            pages.filter((page) => canvasPageLink(state, page))
          )
        : []
    )
  )
  const [busy, setBusy] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const operation = useRef<AbortController | null>(null)
  const flow = useReactFlow()
  useEffect(() => () => operation.current?.abort(), [boardId])
  const choose = (page: BrowserPage) => {
    const surface = trigger.current?.closest('.react-flow')
    if (!boardId || !surface || operation.current) {
      return
    }
    const state = useAppStore.getState()
    const current = state.browserPagesByWorkspace[page.workspaceId]?.find(
      (entry) => entry.id === page.id
    )
    const link = current ? canvasPageLink(state, current) : null
    if (!current || !link) {
      toast.error(
        t('canvas.browser.tabUnavailable', 'This browser tab is unavailable for canvas capture.')
      )
      return
    }
    const center = canvasCenterPoint(surface, flow)
    const { w, h } = canvasCreateGeometry(
      {
        kind: 'browser',
        page: link,
        url: current.url,
        title: current.title,
        snapshot: null
      },
      new Map()
    )
    const point = { x: Math.round(center.x - w / 2), y: Math.round(center.y - h / 2) }
    const controller = new AbortController()
    operation.current = controller
    setBusy(true)
    setOpen(false)
    void permitCapture()
      .then(async (allowed) => {
        if (allowed) {
          await addBrowserCard(boardId, link, point, controller.signal)
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          reportCanvasFailure(
            error,
            t('canvas.browser.createFailed', 'Could not add the browser snapshot.')
          )
        }
      })
      .finally(() => {
        operation.current = null
        setBusy(false)
      })
  }
  const label = t('canvas.browser.addBrowser', 'Add browser snapshot')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              ref={trigger}
              size="icon-sm"
              variant="ghost"
              aria-label={label}
              disabled={!boardId || busy}
            >
              <Globe className="size-4" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
      <PopoverContent align="center" className="w-72" data-canvas-node-controls>
        <Command>
          <CommandInput placeholder={t('canvas.browser.findTab', 'Find an open browser tab')} />
          <CommandList>
            <CommandEmpty>{t('canvas.browser.noTabs', 'No matching browser tabs')}</CommandEmpty>
            <CommandGroup>
              {browserPages.map((page) => (
                <CommandItem
                  key={page.id}
                  value={page.id}
                  keywords={[page.title, page.url]}
                  onSelect={() => choose(page)}
                >
                  <Globe className="size-4" />
                  <span className="min-w-0">
                    <span className="block truncate">
                      {redactCanvasBrowserText(page.title || page.url)}
                    </span>
                    {page.title ? (
                      <span className="block truncate text-xs text-muted-foreground">
                        {redactCanvasBrowserUrl(page.url)}
                      </span>
                    ) : null}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
