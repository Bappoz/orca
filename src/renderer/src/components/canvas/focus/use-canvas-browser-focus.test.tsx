// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { CanvasBoard, CanvasBrowserItem } from '../../../../../shared/canvas/canvas-model'
import { useCanvasStore } from '../state/canvas-store'
import { useCanvasLivePane } from './canvas-live-pane'
import { useCanvasBrowserFocus } from './use-canvas-browser-focus'

const navigation = vi.hoisted(() => ({
  setActiveWorktree: vi.fn(),
  setActiveView: vi.fn(),
  focusBrowserTabInWorktree: vi.fn()
}))
vi.mock('@/store', () => ({ useAppStore: { getState: () => navigation } }))
vi.mock('../browser/canvas-browser-route', () => ({
  canvasBrowserRpcTarget: () => ({ kind: 'local' }),
  linkedCanvasPage: () => undefined
}))

const item: CanvasBrowserItem = {
  id: 'browser',
  kind: 'browser',
  x: 0,
  y: 0,
  w: 400,
  h: 300,
  z: 0,
  frameId: null,
  author: { kind: 'user' },
  createdAt: 0,
  updatedAt: 0,
  rev: 1,
  url: 'http://127.0.0.1/',
  title: 'Fixture',
  snapshot: null,
  page: { target: { kind: 'local' }, worktreeId: 'workspace', browserTabId: 'page' }
}
const board: CanvasBoard = {
  schemaVersion: 1,
  id: 'board',
  name: 'Board',
  createdAt: 0,
  updatedAt: 0,
  rev: 1,
  defaultWorkspace: null,
  agentsMayEditUserItems: false,
  pins: {},
  runs: [],
  items: [item]
}

function arrange(tabSwitch = Promise.resolve({ ok: true, result: {} })) {
  const requests: string[] = []
  const subscribe = vi.fn()
  vi.stubGlobal('api', {
    runtime: {
      call: ({ method }: { method: string }) => {
        requests.push(method)
        if (method === 'canvas.boardGet') {
          return Promise.resolve({ ok: true, result: { board }, _meta: { runtimeId: 'local' } })
        }
        if (method === 'browser.tabSwitch') {
          return tabSwitch
        }
        throw new Error(`Unexpected RPC: ${method}`)
      },
      subscribe
    }
  })
  useCanvasStore.setState({ boardsById: { board } })
  useCanvasLivePane.getState().open('board', 'terminal')
  return { requests, subscribe, ...renderHook(() => useCanvasBrowserFocus('board')) }
}

afterEach(() => {
  cleanup()
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  useCanvasLivePane.getState().close()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

it('releases the terminal and reaches the page only through ordinary tab navigation', async () => {
  const { result, requests, subscribe } = arrange()
  act(() => result.current.open('browser'))
  expect(useCanvasLivePane.getState().live).toBeNull()
  await waitFor(() => expect(navigation.setActiveView).toHaveBeenCalledWith('terminal'))
  expect(requests).toEqual(['canvas.boardGet', 'browser.tabSwitch'])
  expect(subscribe).not.toHaveBeenCalled()
  expect(useCanvasLivePane.getState().live).toBeNull()
})

it('leaving with a pending tab switch cannot return focus to the browser later', async () => {
  const deferred = Promise.withResolvers<{ ok: boolean; result: object }>()
  const { result, requests, unmount } = arrange(deferred.promise)
  act(() => result.current.open('browser'))
  await waitFor(() => expect(requests).toEqual(['canvas.boardGet', 'browser.tabSwitch']))
  unmount()
  await act(async () => deferred.resolve({ ok: true, result: {} }))
  expect(navigation.setActiveView).not.toHaveBeenCalled()
  expect(useCanvasLivePane.getState().live).toBeNull()
})
