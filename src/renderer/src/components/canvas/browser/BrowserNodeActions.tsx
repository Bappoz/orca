import { useEffect, useRef, useState } from 'react'
import { ExternalLink, RefreshCw } from 'lucide-react'
import { useAppStore } from '@/store'
import { useBotsEnabled } from '@/lib/bot-catalog'
import { useTranslate } from '@/i18n/use-translate'
import type { CanvasBrowserItem } from '../../../../../shared/canvas/canvas-model'
import { PropertyButton } from '../properties/PropertyButton'
import { reportCanvasFailure } from '../state/canvas-store'
import { canvasBrowserRpcTarget, linkedCanvasPage } from './canvas-browser-route'
import { refreshCanvasSnapshot } from './canvas-browser-writes'
import { focusCanvasBrowser } from '../focus/focus-canvas-browser'
import { useCanvasLivePane } from '../focus/canvas-live-pane'
import { useBrowserSnapshotPermission } from './use-browser-snapshot-permission'
import { BrowserSendPinsButton } from './BrowserSendPinsButton'

export function BrowserNodeActions({
  boardId,
  item
}: {
  boardId: string
  item: CanvasBrowserItem
}) {
  const t = useTranslate()
  const botsEnabled = useBotsEnabled()
  const permitCapture = useBrowserSnapshotPermission()
  const targetAvailable = useAppStore((state) => canvasBrowserRpcTarget(state, item.page) !== null)
  const pageKnown = useAppStore((state) => !!linkedCanvasPage(state, item.page))
  const operation = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => () => operation.current?.abort(), [boardId, item.id])
  const opening = useCanvasLivePane(
    ({ pendingBrowser }) => pendingBrowser?.boardId === boardId && pendingBrowser.nodeId === item.id
  )
  const refresh = (): void => {
    if (operation.current) {
      return
    }
    const controller = new AbortController()
    operation.current = controller
    setBusy(true)
    const failure = t(
      'canvas.browser.refreshFailed',
      'Could not save the new snapshot. The previous snapshot and pins are still on the board.'
    )
    void Promise.resolve()
      .then(async () => {
        if (await permitCapture()) {
          await refreshCanvasSnapshot(boardId, item, controller.signal)
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          reportCanvasFailure(error, failure)
        }
      })
      .finally(() => {
        operation.current = null
        if (!controller.signal.aborted) {
          setBusy(false)
        }
      })
  }
  return (
    <>
      <PropertyButton
        icon={RefreshCw}
        label={t('canvas.browser.refreshSnapshot', 'Refresh snapshot')}
        disabled={busy || opening || !targetAvailable || !pageKnown || item.locked}
        onClick={refresh}
      />
      <PropertyButton
        icon={ExternalLink}
        label={t('canvas.browser.openAsTab', 'Open as tab')}
        disabled={busy || !targetAvailable}
        onClick={() => void focusCanvasBrowser(boardId, item.id)}
      />
      <BrowserSendPinsButton boardId={boardId} item={item} destination="agent" />
      {botsEnabled ? (
        <BrowserSendPinsButton boardId={boardId} item={item} destination="bot" />
      ) : null}
    </>
  )
}
