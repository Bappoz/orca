import type { useAppStore } from '@/store'
import { canvasBoardHost, canvasHostOfTarget, canvasTargetOfHost } from '../state/canvas-board-host'
import type { CanvasBrowserItem, CanvasTarget } from '../../../../../shared/canvas/canvas-model'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  toRuntimeExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { BrowserPage } from '../../../../../shared/browser/workspaces/browser-workspace-types'

type BrowserLink = CanvasBrowserItem['page']
type State = ReturnType<typeof useAppStore.getState>

export function canvasPageLink(state: State, page: BrowserPage): BrowserLink | null {
  const handle = state.remoteBrowserPageHandlesByPageId[page.id]
  const environmentId = page.browserRuntimeEnvironmentId ?? handle?.environmentId
  const host = environmentId
    ? toRuntimeExecutionHostId(environmentId)
    : (canvasBoardHost(state) ?? LOCAL_EXECUTION_HOST_ID)
  const target = canvasTargetOfHost(host, canvasBoardHost(state))
  if (!target || page.docLocation || !page.url) {
    return null
  }
  return {
    target,
    worktreeId: page.worktreeId,
    browserTabId: page.remoteBrowserPageId ?? handle?.remotePageId ?? page.id
  }
}

export function linkedCanvasPage(state: State, link: BrowserLink): BrowserPage | undefined {
  const host = canvasHostOfTarget(link.target, canvasBoardHost(state))
  if (!host) {
    return undefined
  }
  for (const tab of state.browserTabsByWorktree[link.worktreeId] ?? []) {
    for (const page of state.browserPagesByWorkspace[tab.id] ?? []) {
      const candidate = canvasPageLink(state, page)
      if (
        candidate?.browserTabId === link.browserTabId &&
        canvasHostOfTarget(candidate.target, canvasBoardHost(state)) === host
      ) {
        return page
      }
    }
  }
  return undefined
}

export function canvasBrowserRpcTarget(state: State, link: BrowserLink): CanvasTarget | null {
  const host = canvasHostOfTarget(link.target, canvasBoardHost(state))
  const parsed = host ? parseExecutionHostId(host) : null
  if (
    parsed?.kind === 'runtime' &&
    !state.runtimeEnvironments.some((env) => env.id === parsed.environmentId)
  ) {
    return null
  }
  // The authority routes client-hosted pages to their owning desktop and frame pages to its own engine.
  return parsed
    ? parsed.kind === 'runtime'
      ? { kind: 'environment', environmentId: parsed.environmentId }
      : { kind: 'local' }
    : null
}
