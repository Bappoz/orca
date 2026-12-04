import type { useAppStore } from '@/store'
import { getPairedWebClientEnvironmentId } from '@/app-shell/platform/paired-web-client-host'
import { resolveOwnerOrLocal } from '@/lib/workspace/ownership/worktree-runtime-owner'
import type { WorktreeRuntimeOwnerState } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import { getBrowserPageRuntimeEnvironmentId } from '../../../../../shared/browser/browser-page-runtime-owner'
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

type RouteState = WorktreeRuntimeOwnerState & {
  runtimeEnvironments: readonly { id: string }[]
}
type LinkState = RouteState & {
  remoteBrowserPageHandlesByPageId: Record<string, { environmentId: string; remotePageId: string }>
}

export function canvasPageLink(state: LinkState, page: BrowserPage): BrowserLink | null {
  if (page.docLocation || !page.url) {
    return null
  }
  const boardHost = canvasBoardHost(state)
  const owner = resolveOwnerOrLocal(state, { workspaceId: page.worktreeId })
  const endpoint = owner.kind === 'resolved' ? owner.owner.endpoint : null
  const inferred =
    endpoint?.kind === 'environment'
      ? endpoint.environmentId
      : endpoint?.kind === 'self'
        ? getPairedWebClientEnvironmentId(state)
        : null
  const environmentId = getBrowserPageRuntimeEnvironmentId(page, inferred)
  if (!environmentId && (inferred || !endpoint || boardHost !== LOCAL_EXECUTION_HOST_ID)) {
    return null
  }
  const host = environmentId ? toRuntimeExecutionHostId(environmentId) : LOCAL_EXECUTION_HOST_ID
  const target = canvasTargetOfHost(host, boardHost)
  if (
    !target ||
    (environmentId && !state.runtimeEnvironments.some((env) => env.id === environmentId))
  ) {
    return null
  }
  const handle = state.remoteBrowserPageHandlesByPageId[page.id]
  const livePageId = handle?.environmentId === environmentId ? handle.remotePageId : undefined
  return {
    target,
    worktreeId: page.worktreeId,
    browserTabId: environmentId ? (livePageId ?? page.remoteBrowserPageId ?? page.id) : page.id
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

export function canvasBrowserRpcTarget(state: RouteState, link: BrowserLink): CanvasTarget | null {
  const host = canvasHostOfTarget(link.target, canvasBoardHost(state))
  const parsed = host ? parseExecutionHostId(host) : null
  if (parsed?.kind === 'local') {
    const owner = resolveOwnerOrLocal(state, { workspaceId: link.worktreeId })
    if (owner.kind !== 'resolved' || owner.owner.endpoint.kind !== 'self') {
      return null
    }
  }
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
