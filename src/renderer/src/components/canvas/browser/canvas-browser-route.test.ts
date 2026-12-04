import { afterEach, expect, it, vi } from 'vitest'
import type { BrowserPage } from '../../../../../shared/browser/workspaces/browser-workspace-types'
import type { WorktreeRuntimeOwnerState } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import { canvasBrowserRpcTarget, canvasPageLink } from './canvas-browser-route'

const platform = vi.hoisted(() => ({ isWebClientLocation: vi.fn(() => false) }))
vi.mock('@/app-shell/platform/web-client-location', () => platform)

afterEach(() => {
  platform.isWebClientLocation.mockReturnValue(false)
  vi.unstubAllGlobals()
})

const worktreeId = 'project::/workspace'
const worktreesByRepo: WorktreeRuntimeOwnerState['worktreesByRepo'] = {
  project: [{ id: worktreeId, repoId: 'project', hostId: 'runtime:server' }]
}
const state = {
  worktreesByRepo,
  runtimeEnvironments: [{ id: 'server' }],
  remoteBrowserPageHandlesByPageId: {}
}
const page: BrowserPage = {
  id: 'renderer-page',
  workspaceId: 'tab',
  worktreeId,
  url: 'https://example.test/',
  title: 'Example',
  loading: false,
  faviconUrl: null,
  canGoBack: false,
  canGoForward: false,
  loadError: null,
  createdAt: 0,
  remoteBrowserPageId: 'persisted-page'
}

it('routes a restored page with inherited ownership through its worktree server before any handle exists', () => {
  expect(canvasPageLink(state, page)).toEqual({
    target: { kind: 'environment', environmentId: 'server' },
    worktreeId,
    browserTabId: 'persisted-page'
  })
})

it('uses the live identity for a client-hosted page registered on its authority', () => {
  expect(
    canvasPageLink(
      {
        ...state,
        remoteBrowserPageHandlesByPageId: {
          'renderer-page': { environmentId: 'server', remotePageId: 'live-page' }
        }
      },
      { ...page, remoteBrowserPageClientHosted: true }
    )
  ).toMatchObject({ browserTabId: 'live-page' })
})

it('rejects a client-local page whose workspace cannot be resolved by this desktop runtime', () => {
  expect(canvasPageLink(state, { ...page, browserRuntimeEnvironmentId: null })).toBeNull()
  expect(
    canvasBrowserRpcTarget(state, {
      target: { kind: 'local' },
      worktreeId,
      browserTabId: 'persisted-page'
    })
  ).toBeNull()
})

it('uses the desktop identity for an explicitly local page in a local workspace', () => {
  expect(
    canvasPageLink(
      { ...state, worktreesByRepo: undefined },
      { ...page, browserRuntimeEnvironmentId: null }
    )
  ).toEqual({ target: { kind: 'local' }, worktreeId, browserTabId: 'renderer-page' })
})

it('keeps the paired server local to its board even before the workspace catalog hydrates', () => {
  platform.isWebClientLocation.mockReturnValue(true)
  vi.stubGlobal('__ORCA_WEB_CLIENT__', true)
  const coldState = { ...state, worktreesByRepo: undefined }
  const link = {
    target: { kind: 'local' },
    worktreeId,
    browserTabId: 'persisted-page'
  } satisfies NonNullable<ReturnType<typeof canvasPageLink>>
  expect(canvasPageLink(coldState, page)).toEqual(link)
  expect(canvasBrowserRpcTarget(coldState, link)).toEqual({
    kind: 'environment',
    environmentId: 'server'
  })
  expect(canvasPageLink(coldState, { ...page, browserRuntimeEnvironmentId: null })).toBeNull()
})
