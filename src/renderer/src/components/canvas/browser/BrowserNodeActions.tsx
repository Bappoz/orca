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
import { openCanvasBrowser } from './open-canvas-browser'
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
  const run = (action: 'open' | 'refresh'): void => {
    if (operation.current) {
      return
    }
    const controller = new AbortController()
    operation.current = controller
    setBusy(true)
    const failure =
      action === 'open'
        ? t('canvas.browser.openFailed', 'Could not open the tab.')
        : t(
            'canvas.browser.refreshFailed',
            'Could not save the new snapshot. The previous snapshot and pins are still on the board.'
          )
    void Promise.resolve()
      .then(async () => {
        if (action === 'open') {
          await openCanvasBrowser(boardId, item, controller.signal)
        } else if (await permitCapture()) {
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
        disabled={busy || !targetAvailable || !pageKnown || item.locked}
        onClick={() => run('refresh')}
      />
      <PropertyButton
        icon={ExternalLink}
        label={t('canvas.browser.openAsTab', 'Open as tab')}
        disabled={busy || !targetAvailable}
        onClick={() => run('open')}
      />
      <BrowserSendPinsButton boardId={boardId} item={item} destination="agent" />
      {botsEnabled ? (
        <BrowserSendPinsButton boardId={boardId} item={item} destination="bot" />
      ) : null}
    </>
  )
}
