import { useEffect, useRef, useState } from 'react'
import { ExternalLink, RefreshCw } from 'lucide-react'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { parseWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import type { CanvasBrowserItem } from '../../../../../shared/canvas/canvas-model'
import { PropertyButton } from '../properties/PropertyButton'
import { canvasBoardHost, canvasHostOfTarget } from '../state/canvas-board-host'
import { reportCanvasFailure } from '../state/canvas-store'
import { canvasBrowserRpcTarget, linkedCanvasPage } from './canvas-browser-route'
import { readBrowserBoard, refreshCanvasSnapshot, writeBrowserOps } from './canvas-browser-writes'
import { useBrowserSnapshotPermission } from './use-browser-snapshot-permission'
import { BrowserSendPinsButton } from './BrowserSendPinsButton'

async function openCanvasBrowser(
  boardId: string,
  item: CanvasBrowserItem,
  signal: AbortSignal
): Promise<void> {
  const target = canvasBrowserRpcTarget(useAppStore.getState(), item.page)
  if (!target) {
    return
  }
  const { board, runtimeId } = await readBrowserBoard(boardId, signal)
  const current = board.items.find((entry) => entry.id === item.id)
  if (current?.kind !== 'browser' || current.rev !== item.rev) {
    return
  }
  const options = { signal, wake: true }
  const worktree = `id:${item.page.worktreeId}`
  let pageId = item.page.browserTabId
  try {
    await callRuntimeRpc(target, 'browser.tabSwitch', { worktree, page: pageId }, options)
  } catch (error) {
    if (
      !(error instanceof RuntimeRpcCallError) ||
      !['browser_tab_not_found', 'browser_no_tab'].includes(error.code)
    ) {
      throw error
    }
    const url = URL.parse(item.url)
    if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
      throw error
    }
    const result = await callRuntimeRpc<{ browserPageId: string }>(
      target,
      'browser.tabCreate',
      { worktree, url: url.href, activate: false, waitForRegistration: true },
      options
    )
    pageId = result.browserPageId
    await writeBrowserOps(
      boardId,
      runtimeId,
      [
        {
          op: 'update',
          id: item.id,
          expectedRev: current.rev,
          patch: { page: { ...item.page, browserTabId: pageId } }
        }
      ],
      signal
    )
    await callRuntimeRpc(target, 'browser.tabSwitch', { worktree, page: pageId }, options)
  }
  const state = useAppStore.getState()
  const host = canvasHostOfTarget(item.page.target, canvasBoardHost(state))
  if (!host) {
    return
  }
  const linked = { ...item.page, browserTabId: pageId }
  const scope = parseWorkspaceKey(linked.worktreeId)
  if (scope?.type === 'folder') {
    state.setActiveFolderWorkspace(scope.folderWorkspaceId, host)
  } else {
    state.setActiveWorktree(linked.worktreeId, host)
  }
  state.setActiveView('terminal')
  state.focusBrowserTabInWorktree(
    linked.worktreeId,
    linkedCanvasPage(state, linked)?.id ?? pageId,
    {
      surfacePane: true
    }
  )
}

export function BrowserNodeActions({
  boardId,
  item
}: {
  boardId: string
  item: CanvasBrowserItem
}) {
  const t = useTranslate()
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
      <BrowserSendPinsButton boardId={boardId} item={item} />
    </>
  )
}
