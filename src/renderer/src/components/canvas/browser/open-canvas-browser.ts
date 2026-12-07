import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { captureRuntimeEnvironmentRequestRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { parseWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import type { CanvasBrowserItem, CanvasTarget } from '../../../../../shared/canvas/canvas-model'
import { sameCanvasBrowserPage } from '../../../../../shared/canvas/canvas-browser-source'
import { canvasBoardHost, canvasHostOfTarget } from '../state/canvas-board-host'
import { canvasBrowserRpcTarget, linkedCanvasPage } from './canvas-browser-route'
import { isBrowserConflict, readBrowserBoard, writeBrowserOps } from './canvas-browser-writes'

type RelinkInput = {
  boardId: string
  runtimeId: string
  item: CanvasBrowserItem
  pageId: string
  target: CanvasTarget
  worktree: string
  expectedEnvironmentPairingRevision: number | undefined
  signal: AbortSignal
}

function relinkedError(): Error {
  return new Error(
    translate('canvas.browser.pageRelinked', 'The browser item was removed or relinked.')
  )
}

async function relinkNewTab({
  boardId,
  runtimeId,
  item,
  pageId,
  target,
  worktree,
  expectedEnvironmentPairingRevision,
  signal
}: RelinkInput): Promise<void> {
  let mayBeLinked = false
  try {
    signal.throwIfAborted()
    for (let attempt = 0; attempt < 2; attempt++) {
      const fresh = await readBrowserBoard(boardId, signal)
      const current = fresh.board.items.find((entry) => entry.id === item.id)
      if (
        fresh.runtimeId !== runtimeId ||
        current?.kind !== 'browser' ||
        !sameCanvasBrowserPage(current.page, item.page)
      ) {
        throw relinkedError()
      }
      signal.throwIfAborted()
      mayBeLinked = true
      try {
        await writeBrowserOps(
          boardId,
          runtimeId,
          [
            {
              op: 'update',
              id: current.id,
              expectedRev: current.rev,
              patch: { page: { ...current.page, browserTabId: pageId } }
            }
          ],
          signal
        )
        return
      } catch (error) {
        mayBeLinked = !(
          error instanceof RuntimeRpcCallError &&
          [
            'stale_rev',
            'not_found',
            'not_permitted',
            'invalid_argument',
            'invalid_params'
          ].includes(error.code)
        )
        if (attempt || !isBrowserConflict(error)) {
          throw error
        }
      }
    }
  } catch (error) {
    // An ambiguous write could have linked the new page even if its receipt was lost.
    if (!mayBeLinked) {
      await callRuntimeRpc(
        target,
        'browser.tabClose',
        { worktree, page: pageId },
        { expectedEnvironmentPairingRevision }
      ).catch(() => undefined)
    }
    throw error
  }
}

export async function openCanvasBrowser(
  boardId: string,
  item: CanvasBrowserItem,
  signal: AbortSignal
): Promise<void> {
  const { board, runtimeId } = await readBrowserBoard(boardId, signal)
  const current = board.items.find((entry) => entry.id === item.id)
  if (current?.kind !== 'browser' || !sameCanvasBrowserPage(current.page, item.page)) {
    throw relinkedError()
  }
  const target = canvasBrowserRpcTarget(useAppStore.getState(), current.page)
  if (!target) {
    throw new Error(translate('canvas.browser.hostUnavailable', 'Browser host unavailable'))
  }
  const expectedEnvironmentPairingRevision =
    target.kind === 'environment'
      ? captureRuntimeEnvironmentRequestRevision(target.environmentId)
      : undefined
  const options = { signal, wake: true, expectedEnvironmentPairingRevision }
  const worktree = `id:${current.page.worktreeId}`
  let pageId = current.page.browserTabId
  const show = () =>
    callRuntimeRpc(target, 'browser.tabSwitch', { worktree, page: pageId }, options)
  try {
    await show()
  } catch (error) {
    if (
      !(error instanceof RuntimeRpcCallError) ||
      !['browser_tab_not_found', 'browser_no_tab'].includes(error.code)
    ) {
      throw error
    }
    const url = URL.parse(current.url)
    if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
      throw error
    }
    const result = await callRuntimeRpc<{ browserPageId: string }>(
      target,
      'browser.tabCreate',
      { worktree, url: url.href, activate: false, waitForRegistration: true },
      // Keep the receipt after admission so cancellation can close an unlinked tab.
      { admissionSignal: signal, wake: true, expectedEnvironmentPairingRevision }
    )
    pageId = result.browserPageId
    await relinkNewTab({
      boardId,
      runtimeId,
      item: current,
      pageId,
      target,
      worktree,
      expectedEnvironmentPairingRevision,
      signal
    })
    await show()
  }
  signal.throwIfAborted()
  const state = useAppStore.getState()
  const host = canvasHostOfTarget(current.page.target, canvasBoardHost(state))
  if (!host) {
    return
  }
  const linked = { ...current.page, browserTabId: pageId }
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
