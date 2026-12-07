import { translate } from '@/i18n/i18n'
import { openCanvasBrowser } from '../browser/open-canvas-browser'
import { reportCanvasFailure } from '../state/canvas-failure'
import { useCanvasStore } from '../state/canvas-store'
import { useCanvasLivePane } from './canvas-live-pane'

export async function focusCanvasBrowser(boardId: string, itemId: string): Promise<void> {
  const findItem = (state: ReturnType<typeof useCanvasStore.getState>) =>
    state.boardsById[boardId]?.items.find(({ id }) => id === itemId)
  const item = findItem(useCanvasStore.getState())
  if (item?.kind !== 'browser') {
    return
  }
  const slot = useCanvasLivePane.getState()
  const request = slot.startBrowser(boardId, itemId)
  if (!request) {
    return
  }
  const { signal } = request.controller
  const stopWatching = useCanvasStore.subscribe((state, previous) => {
    if (
      state.boardsById[boardId] !== previous.boardsById[boardId] &&
      findItem(state)?.kind !== 'browser'
    ) {
      slot.cancelBrowser(boardId)
    }
  })
  signal.addEventListener('abort', stopWatching, { once: true })
  try {
    await openCanvasBrowser(boardId, item, signal)
  } catch (error) {
    if (!signal.aborted) {
      reportCanvasFailure(error, translate('canvas.browser.openFailed', 'Could not open the tab.'))
    }
  } finally {
    signal.removeEventListener('abort', stopWatching)
    stopWatching()
    slot.finishBrowser(request)
  }
}
