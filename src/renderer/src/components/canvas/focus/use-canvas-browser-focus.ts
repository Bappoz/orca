import { useCallback, useEffect, useMemo, useRef } from 'react'
import { translate } from '@/i18n/i18n'
import { openCanvasBrowser } from '../browser/open-canvas-browser'
import { reportCanvasFailure } from '../state/canvas-failure'
import { useCanvasStore } from '../state/canvas-store'
import { useCanvasLivePane } from './canvas-live-pane'

export type CanvasBrowserFocus = {
  open: (itemId: string) => void
  cancel: () => boolean
}

export function useCanvasBrowserFocus(boardId: string): CanvasBrowserFocus {
  const pending = useRef<AbortController | null>(null)
  const cancel = useCallback(() => {
    const request = pending.current
    pending.current = null
    request?.abort()
    return request !== null
  }, [])
  useEffect(() => () => void cancel(), [boardId, cancel])

  const open = useCallback(
    (itemId: string) => {
      const item = useCanvasStore
        .getState()
        .boardsById[boardId]?.items.find(({ id }) => id === itemId)
      if (item?.kind !== 'browser' || pending.current) {
        return
      }
      const request = new AbortController()
      pending.current = request
      const { live, close } = useCanvasLivePane.getState()
      if (live?.boardId === boardId) {
        close()
      }
      void openCanvasBrowser(boardId, item, request.signal)
        .catch((error: unknown) => {
          if (!request.signal.aborted) {
            reportCanvasFailure(
              error,
              translate('canvas.browser.openFailed', 'Could not open the tab.')
            )
          }
        })
        .finally(() => {
          if (pending.current === request) {
            pending.current = null
          }
        })
    },
    [boardId]
  )
  return useMemo(() => ({ open, cancel }), [open, cancel])
}
