// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import type { CanvasBoard, CanvasBrowserItem } from '../../../../../shared/canvas/canvas-model'
import { useCanvasStore } from '../state/canvas-store'
import { forgetBoardWrites } from '../undo/board-write-queue'
import { deleteWhiteboardSelection } from '../whiteboard/delete-whiteboard-selection'
import { useCanvasLivePane } from './canvas-live-pane'
import { focusCanvasBrowser } from './focus-canvas-browser'
import { useCloseLivePaneOnLeave } from './use-close-live-pane-on-leave'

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
  items: [item, { ...item, id: 'second', page: { ...item.page, browserTabId: 'second-page' } }]
}

const OK = { ok: true, result: {} }
const MISSING_TAB = {
  ok: false,
  error: { code: 'browser_tab_not_found', message: 'Missing tab' }
}

function arrange(handle: (method: string, params: unknown) => unknown = () => OK) {
  const requests: { method: string; params: unknown }[] = []
  const subscribe = vi.fn()
  const errorToast = vi.spyOn(toast, 'error').mockReturnValue('toast')
  vi.stubGlobal('api', {
    runtime: {
      call: ({ method, params }: { method: string; params: unknown }) => {
        requests.push({ method, params })
        if (method === 'canvas.boardGet') {
          return Promise.resolve({ ok: true, result: { board }, _meta: { runtimeId: 'local' } })
        }
        return handle(method, params)
      },
      subscribe
    }
  })
  useCanvasStore.setState({ boardsById: { board } })
  useCanvasLivePane.getState().open('board', 'terminal')
  return {
    requests,
    methods: () => requests.map(({ method }) => method),
    subscribe,
    errorToast,
    ...renderHook((boardId) => useCloseLivePaneOnLeave(boardId), { initialProps: 'board' })
  }
}

afterEach(() => {
  cleanup()
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  useCanvasLivePane.getState().close()
  forgetBoardWrites('board')
  vi.clearAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('releases the terminal and reaches the page only through ordinary tab navigation', async () => {
  const { methods, subscribe } = arrange()
  act(() => void focusCanvasBrowser('board', 'browser'))
  expect(useCanvasLivePane.getState().live).toBeNull()
  await waitFor(() => expect(navigation.setActiveView).toHaveBeenCalledWith('terminal'))
  expect(methods()).toEqual(['canvas.boardGet', 'browser.tabSwitch'])
  expect(subscribe).not.toHaveBeenCalled()
  expect(navigation.setActiveWorktree).toHaveBeenCalledWith('workspace', 'local')
  expect(navigation.focusBrowserTabInWorktree).toHaveBeenCalledWith('workspace', 'page', {
    surfacePane: true
  })
  expect(useCanvasLivePane.getState().live).toBeNull()
})

it.each(['cancel', 'unmount', 'board change', 'delete', 'terminal takeover'])(
  '%s prevents an in-flight tab switch from taking focus or reporting an error',
  async (action) => {
    const deferred = Promise.withResolvers<typeof OK>()
    const { methods, errorToast, unmount, rerender } = arrange(() => deferred.promise)
    act(() => void focusCanvasBrowser('board', 'browser'))
    await waitFor(() => expect(methods()).toEqual(['canvas.boardGet', 'browser.tabSwitch']))
    if (action === 'cancel') {
      act(() => useCanvasLivePane.getState().cancelBrowser('board'))
    } else if (action === 'unmount') {
      unmount()
    } else if (action === 'board change') {
      rerender('another-board')
    } else if (action === 'delete') {
      act(() => useCanvasStore.setState({ boardsById: { board: { ...board, items: [] } } }))
    } else {
      act(() => useCanvasLivePane.getState().open('board', 'answer-terminal'))
    }
    await act(async () => deferred.resolve(OK))
    expect(navigation.setActiveView).not.toHaveBeenCalled()
    expect(errorToast).not.toHaveBeenCalled()
    expect(useCanvasLivePane.getState().live).toEqual(
      action === 'terminal takeover' ? { boardId: 'board', nodeId: 'answer-terminal' } : null
    )
  }
)

it('a requested deletion cancels focus before its write receipt arrives', async () => {
  const switchTab = Promise.withResolvers<typeof OK>()
  const deletion = Promise.withResolvers<unknown>()
  const { methods, errorToast } = arrange((method) =>
    method === 'canvas.apply' ? deletion.promise : switchTab.promise
  )
  act(() => void focusCanvasBrowser('board', 'browser'))
  await waitFor(() => expect(methods()).toEqual(['canvas.boardGet', 'browser.tabSwitch']))
  const removed = deleteWhiteboardSelection('board', ['browser'])
  await act(async () => switchTab.resolve(OK))
  expect(navigation.setActiveView).not.toHaveBeenCalled()
  expect(useCanvasLivePane.getState().pendingBrowser).toBeNull()
  deletion.resolve({ ok: true, result: { rev: 2, upserted: [], removed: ['browser'] } })
  await removed
  expect(methods()).toEqual(['canvas.boardGet', 'browser.tabSwitch', 'canvas.apply'])
  expect(errorToast).not.toHaveBeenCalled()
})

it('the second browser replaces the first pending browser', async () => {
  const first = Promise.withResolvers<typeof OK>()
  const second = Promise.withResolvers<typeof OK>()
  const { methods } = arrange((_method, params) =>
    params && typeof params === 'object' && 'page' in params && params.page === 'page'
      ? first.promise
      : second.promise
  )
  act(() => void focusCanvasBrowser('board', 'browser'))
  await waitFor(() => expect(methods()).toEqual(['canvas.boardGet', 'browser.tabSwitch']))
  act(() => void focusCanvasBrowser('board', 'second'))
  await waitFor(() =>
    expect(methods()).toEqual([
      'canvas.boardGet',
      'browser.tabSwitch',
      'canvas.boardGet',
      'browser.tabSwitch'
    ])
  )
  await act(async () => first.resolve(OK))
  const pending = useCanvasLivePane.getState().pendingBrowser
  expect(pending?.nodeId).toBe('second')
  await act(async () => void focusCanvasBrowser('board', 'second'))
  expect(useCanvasLivePane.getState().pendingBrowser).toBe(pending)
  expect(methods()).toHaveLength(4)
  await act(async () => second.resolve(OK))
  await waitFor(() =>
    expect(navigation.focusBrowserTabInWorktree).toHaveBeenCalledWith('workspace', 'second-page', {
      surfacePane: true
    })
  )
  expect(navigation.focusBrowserTabInWorktree).toHaveBeenCalledTimes(1)
})

it.each([false, true])(
  'relinks a missing tab or cleans up its unlinked replacement (cancel=%s)',
  async (cancel) => {
    const replacement = Promise.withResolvers<{ ok: boolean; result: { browserPageId: string } }>()
    const { methods, requests, subscribe, errorToast } = arrange((method, params) => {
      if (
        method === 'browser.tabSwitch' &&
        params &&
        typeof params === 'object' &&
        'page' in params &&
        params.page === 'page'
      ) {
        return MISSING_TAB
      }
      return method === 'browser.tabCreate' ? replacement.promise : OK
    })
    act(() => void focusCanvasBrowser('board', 'browser'))
    await waitFor(() =>
      expect(methods()).toEqual(['canvas.boardGet', 'browser.tabSwitch', 'browser.tabCreate'])
    )
    if (cancel) {
      act(() => useCanvasLivePane.getState().cancelBrowser('board'))
    }
    await act(async () =>
      replacement.resolve({ ok: true, result: { browserPageId: 'replacement' } })
    )
    if (cancel) {
      expect(methods()).toEqual([
        'canvas.boardGet',
        'browser.tabSwitch',
        'browser.tabCreate',
        'browser.tabClose'
      ])
      expect(requests.at(-1)?.params).toEqual({ worktree: 'id:workspace', page: 'replacement' })
      expect(navigation.setActiveView).not.toHaveBeenCalled()
    } else {
      expect(methods()).toEqual([
        'canvas.boardGet',
        'browser.tabSwitch',
        'browser.tabCreate',
        'canvas.boardGet',
        'canvas.apply',
        'browser.tabSwitch'
      ])
      expect(requests.at(-2)?.params).toMatchObject({
        ops: [
          {
            op: 'browser-write',
            write: {
              id: 'browser',
              expectedRev: 1,
              patch: { page: { browserTabId: 'replacement' } }
            }
          }
        ]
      })
      expect(navigation.focusBrowserTabInWorktree).toHaveBeenCalledWith(
        'workspace',
        'replacement',
        { surfacePane: true }
      )
    }
    expect(errorToast).not.toHaveBeenCalled()
    expect(subscribe).not.toHaveBeenCalled()
  }
)
