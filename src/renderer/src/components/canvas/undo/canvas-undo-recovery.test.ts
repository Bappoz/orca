import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  CanvasBoard,
  CanvasItem,
  CanvasPaneRef
} from '../../../../../shared/canvas/canvas-model'
import type { applyOps, getBoard } from '../state/canvas-board-client'
import { makeBoard, makeNote } from '../state/canvas-board.test-fixture'
import { createFakeCanvasHost } from './fake-canvas-host.test-fixture'

const client = vi.hoisted(() => ({
  applyOps: vi.fn<typeof applyOps>(),
  getBoard: vi.fn<typeof getBoard>()
}))
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
const app = vi.hoisted(() => ({
  tabsByWorktree: { wt: [{ id: 'tab' }] },
  terminalLayoutsByTabId: {}
}))
vi.mock('../state/canvas-board-client', () => client)
vi.mock('@/store/index', () => ({ useAppStore: { getState: () => app } }))
vi.mock('sonner', () => ({ toast }))

const { useCanvasStore } = await import('../state/canvas-store')
const { applyUserOps } = await import('./apply-user-ops')
const { undoBoard, redoBoard } = await import('./canvas-undo-actions')
const { forgetCanvasHistory } = await import('./canvas-undo-history')
const { placeCanvasPane } = await import('../create/place-canvas-pane')

function openBoard(board: CanvasBoard, options: { lagging?: boolean } = {}) {
  useCanvasStore.getState().applyFrame(board.id, { type: 'snapshot', board })
  const host = createFakeCanvasHost(
    board,
    (frame) => useCanvasStore.getState().applyFrame(board.id, frame),
    options
  )
  client.applyOps.mockImplementation(host.applyOps)
  client.getBoard.mockImplementation(async () => host.snapshot())
  return host
}

const stored = (id: string) => useCanvasStore.getState().boardsById[id]
const createNote = (markdown: string) => ({
  op: 'create' as const,
  item: { kind: 'note' as const, markdown, x: 0, y: 0, w: 200, h: 120 }
})

beforeEach(() => {
  forgetCanvasHistory('b1')
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  client.applyOps.mockReset()
  client.getBoard.mockReset()
  toast.error.mockReset()
})

describe('retrying the first undo or redo write', () => {
  const deleteNote = (id: string, expectedRev = 1) =>
    applyUserOps('b1', [{ op: 'delete', id, expectedRev }])
  const noteText = () =>
    stored('b1').items.flatMap((item) => (item.kind === 'note' ? [item.markdown] : []))
  const loseResponse = (host: ReturnType<typeof openBoard>) => {
    client.applyOps.mockImplementationOnce(async (boardId, ops) => {
      await host.applyOps(boardId, ops)
      throw Object.assign(new Error('Response lost'), { code: 'runtime_timeout' })
    })
  }

  it.each(['unchanged', 'edited'])(
    'does not replay a lost create after its %s result is deleted and restored',
    async (state) => {
      const host = openBoard(makeBoard({ items: [makeNote('n')] }))
      await deleteNote('n')
      loseResponse(host)
      await undoBoard('b1')
      if (state === 'edited') {
        host.agentPatch('fake-1', { markdown: 'edited' })
      }
      await deleteNote('fake-1', state === 'edited' ? 2 : 1)
      await undoBoard('b1')
      await undoBoard('b1')
      expect(host.current().items).toEqual([
        expect.objectContaining({ id: 'fake-2', markdown: state === 'edited' ? 'edited' : 'n' })
      ])
    }
  )

  it.each(['received', 'adopted'])(
    'excludes its own %s create after the first attempt of an older retry',
    async (receipt) => {
      const note = makeNote('n')
      const host = openBoard(makeBoard({ items: [note, { ...note, id: 'x' }] }))
      await deleteNote('n')
      await deleteNote('x')
      await undoBoard('b1')
      client.applyOps.mockRejectedValueOnce(new Error('Disconnected'))
      await undoBoard('b1')
      await redoBoard('b1')
      if (receipt === 'adopted') {
        loseResponse(host)
        await undoBoard('b1')
      }
      await undoBoard('b1')
      await undoBoard('b1')
      expect(noteText()).toEqual(['n', 'n'])
      await redoBoard('b1')
      expect(host.current().items).toEqual([expect.objectContaining({ id: 'fake-2' })])
    }
  )

  it('ignores a new unedited user item whose draft differs from the lost send', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n')] }))
    await deleteNote('n')
    client.applyOps.mockRejectedValueOnce(new Error('Disconnected'))
    await undoBoard('b1')
    await host.applyOps('b1', [createNote('unrelated')])
    await undoBoard('b1')
    expect(noteText()).toEqual(['unrelated', 'n'])
  })

  it('excludes panes placed by this window outside the undo history', async () => {
    const ref: CanvasPaneRef = {
      target: { kind: 'local' },
      worktreeId: 'wt',
      tabId: 'tab',
      paneKey: 'tab:00000000-0000-4000-8000-000000000001'
    }
    const pane: CanvasItem = {
      ...makeNote('original'),
      kind: 'pane',
      w: 480,
      h: 320,
      pane: ref,
      endedAt: null
    }
    const host = openBoard(makeBoard({ items: [pane] }))
    await deleteNote(pane.id)
    client.applyOps.mockRejectedValueOnce(new Error('Disconnected'))
    await undoBoard('b1')
    await expect(placeCanvasPane({ boardId: 'b1', ref, point: { x: 0, y: 0 } })).resolves.toBe(
      'created'
    )
    await undoBoard('b1')
    expect(host.current().items.map((item) => item.id)).toEqual(['fake-1', 'fake-2'])
    await redoBoard('b1')
    expect(host.current().items.map((item) => item.id)).toEqual(['fake-1'])
  })

  it.each(['runtime_manually_disconnected', 'unauthorized', 'runtime_rpc_queue_overloaded'])(
    'keeps an undo when the transport reports %s',
    async (code) => {
      const host = openBoard(makeBoard({ items: [makeNote('n')] }))
      await deleteNote('n')
      client.applyOps.mockImplementationOnce(async (boardId, ops) => {
        if (code !== 'runtime_rpc_queue_overloaded') {
          await host.applyOps(boardId, ops)
        }
        throw Object.assign(new Error(code), { code })
      })
      await undoBoard('b1')
      await undoBoard('b1')
      expect(noteText()).toEqual(['n'])
      await redoBoard('b1')
      expect(noteText()).toEqual([])
    }
  )

  it('keeps the uncertain step when the reconciliation read is refused', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n')] }))
    await deleteNote('n')
    loseResponse(host)
    await undoBoard('b1')
    client.getBoard.mockRejectedValueOnce(
      Object.assign(new Error('Refused'), { code: 'forbidden' })
    )
    await undoBoard('b1')
    await undoBoard('b1')
    expect(noteText()).toEqual(['n'])
    await redoBoard('b1')
    expect(noteText()).toEqual([])
  })

  it('releases queued writes after a shared snapshot deadline and ignores the late result', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n')] }), { lagging: true })
    await applyUserOps('b1', [
      { op: 'update', id: 'n', expectedRev: 1, patch: { markdown: 'one' } }
    ])
    const late = Promise.withResolvers<CanvasBoard>()
    client.getBoard.mockReturnValueOnce(late.promise)
    const update = (markdown: string) =>
      applyUserOps('b1', [{ op: 'update', id: 'n', expectedRev: 2, patch: { markdown } }])
    vi.useFakeTimers()
    const shared = useCanvasStore.getState().refreshBoardSnapshot('b1')
    const blocked = update('must not land')
    const next = update('two')
    let released = false
    const failures = Promise.allSettled([shared, blocked]).then((outcomes) => {
      released = true
      return outcomes
    })
    const completion = Promise.allSettled([next])
    try {
      await vi.advanceTimersByTimeAsync(10_000)
      expect(released).toBe(true)
      expect(await failures).toEqual([
        { status: 'rejected', reason: expect.objectContaining({ code: 'runtime_timeout' }) },
        { status: 'rejected', reason: expect.objectContaining({ code: 'runtime_timeout' }) }
      ])
      expect((await completion)[0].status).toBe('fulfilled')
      expect(host.current().items[0]).toMatchObject({ markdown: 'two' })
      const current = stored('b1')
      late.resolve(makeBoard({ rev: 99, name: 'Retired lookup' }))
      await vi.advanceTimersByTimeAsync(0)
      expect(stored('b1')).toBe(current)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      late.resolve(host.snapshot())
      await Promise.all([failures, completion])
      vi.useRealTimers()
    }
  })
})
