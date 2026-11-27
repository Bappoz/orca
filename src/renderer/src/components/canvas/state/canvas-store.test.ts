import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CanvasApplyReceipt } from '../../../../../shared/canvas/canvas-ops'
import type { applyOps } from './canvas-board-client'
import { makeBoard, makeNote } from './canvas-board.test-fixture'
import type { CanvasTool } from './canvas-tools'

const client = vi.hoisted(() => ({
  listBoards: vi.fn(),
  getBoard: vi.fn(),
  createBoard: vi.fn(),
  renameBoard: vi.fn(),
  duplicateBoard: vi.fn(),
  deleteBoard: vi.fn(),
  applyOps: vi.fn<typeof applyOps>()
}))
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('./canvas-board-client', () => client)
vi.mock('sonner', () => ({ toast }))

const { useCanvasStore } = await import('./canvas-store')
const { forgetCanvasHistory } = await import('../undo/canvas-undo-history')

function rpcError(code: string): Error {
  return Object.assign(new Error(code), { code })
}

function openPlacementBoard() {
  const store = useCanvasStore.getState()
  store.openBoard('b1', { newTab: true })
  store.applyFrame('b1', { type: 'snapshot', board: makeBoard() })
  store.setActiveTool('note')
  return store
}

function deferPlacement() {
  const created = makeNote('new-note')
  const response = Promise.withResolvers<CanvasApplyReceipt>()
  client.applyOps.mockReturnValue(response.promise)
  return () =>
    response.resolve({
      rev: 6,
      upserted: [created],
      removed: []
    })
}

function summary(id: string): {
  id: string
  name: string
  updatedAt: number
  itemCount: number
  runCount: number
} {
  return { id, name: id, updatedAt: 1, itemCount: 0, runCount: 0 }
}

beforeEach(() => {
  vi.clearAllMocks()
  forgetCanvasHistory('b1')
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
})

describe('canvas store snapshots', () => {
  it('discards a snapshot older than a gap that arrived while it was in flight', async () => {
    const store = useCanvasStore.getState()
    store.applyFrame('b1', { type: 'snapshot', board: makeBoard({ rev: 5 }) })
    const first = Promise.withResolvers<ReturnType<typeof makeBoard>>()
    client.getBoard.mockReturnValueOnce(first.promise)
    client.getBoard.mockResolvedValueOnce(makeBoard({ rev: 7, name: 'Fresh' }))

    const refreshed = store.refreshBoardSnapshot('b1')
    store.applyFrame('b1', { type: 'changes', rev: 7, upserted: [], removed: [] })
    expect(useCanvasStore.getState().staleBoardIds['b1']).toBe(7)
    first.resolve(makeBoard({ rev: 5, name: 'Old' }))
    await refreshed

    expect(client.getBoard).toHaveBeenCalledTimes(2)
    expect(useCanvasStore.getState().boardsById['b1']).toMatchObject({ rev: 7, name: 'Fresh' })
    expect(useCanvasStore.getState().staleBoardIds['b1']).toBeUndefined()
  })
})

describe('canvas store', () => {
  it('selects the created item and returns to Select after placing it', async () => {
    const store = openPlacementBoard()
    client.applyOps.mockResolvedValue({
      rev: 6,
      upserted: [makeNote('new-note')],
      removed: []
    })

    await store.placeWhiteboardItem('b1', { x: 10, y: 20 })

    expect(client.applyOps).toHaveBeenCalledExactlyOnceWith('b1', [
      { op: 'create', item: { kind: 'note', x: 10, y: 20, markdown: '' } }
    ])
    expect(useCanvasStore.getState().pendingSelectId).toBe('new-note')
    expect(useCanvasStore.getState().activeTool).toBe('select')
    expect(toast.error).not.toHaveBeenCalled()
    expect(useCanvasStore.getState().boardsById.b1.items).toEqual([])
    expect(store.takePendingSelection('another-note')).toBe(false)
    expect(store.takePendingSelection('new-note')).toBe(true)
    expect(store.takePendingSelection('new-note')).toBe(false)
  })

  it('applies only the first click while a placement is pending', async () => {
    const store = openPlacementBoard()
    const resolve = deferPlacement()

    const first = store.placeWhiteboardItem('b1', { x: 10, y: 20 })
    const second = store.placeWhiteboardItem('b1', { x: 30, y: 40 })
    resolve()
    await Promise.all([first, second])

    expect(client.applyOps).toHaveBeenCalledExactlyOnceWith('b1', [
      { op: 'create', item: { kind: 'note', x: 10, y: 20, markdown: '' } }
    ])
  })

  it('selects the created item without resetting a tool chosen while placing', async () => {
    const store = openPlacementBoard()
    const resolve = deferPlacement()

    const placement = store.placeWhiteboardItem('b1', { x: 10, y: 20 })
    store.setActiveTool('text')
    resolve()
    await placement

    expect(useCanvasStore.getState().pendingSelectId).toBe('new-note')
    expect(useCanvasStore.getState().activeTool).toBe('text')
  })

  it('leaves the active board and tool alone when a placement resolves on another board', async () => {
    const store = openPlacementBoard()
    const resolve = deferPlacement()

    const placement = store.placeWhiteboardItem('b1', { x: 10, y: 20 })
    store.openBoard('b2', { newTab: true })
    resolve()
    await placement

    expect(useCanvasStore.getState().activeBoardId).toBe('b2')
    expect(useCanvasStore.getState().pendingSelectId).toBeNull()
    expect(useCanvasStore.getState().activeTool).toBe('note')
  })

  it.each(['existing', 'new', 'close'])(
    'clears a pending selection when switching boards (%s)',
    async (switchKind) => {
      useCanvasStore.getState().openBoard('b2')
      const store = openPlacementBoard()
      const resolve = deferPlacement()

      const placement = store.placeWhiteboardItem('b1', { x: 10, y: 20 })
      resolve()
      await placement
      expect(useCanvasStore.getState().pendingSelectId).toBe('new-note')

      if (switchKind === 'close') {
        store.closeBoard('b1')
      } else {
        store.openBoard(switchKind === 'existing' ? 'b2' : 'b3')
      }

      expect(store.takePendingSelection('new-note')).toBe(false)
    }
  )

  it('reports a placement receipt with no returned item', async () => {
    const store = openPlacementBoard()
    client.applyOps.mockResolvedValue({
      rev: 5,
      upserted: [],
      removed: []
    })

    await store.placeWhiteboardItem('b1', { x: 10, y: 20 })

    expect(toast.error).toHaveBeenCalled()
    expect(useCanvasStore.getState().pendingSelectId).toBeNull()
    expect(useCanvasStore.getState().activeTool).toBe('note')
  })

  it('reports a failed placement and leaves the chosen tool and shape active', async () => {
    const store = openPlacementBoard()
    store.chooseShape('diamond')
    client.applyOps.mockRejectedValue(new Error('connection closed'))

    await store.placeWhiteboardItem('b1', { x: 10, y: 20 })

    expect(client.applyOps).toHaveBeenCalledExactlyOnceWith('b1', [
      { op: 'create', item: { kind: 'shape', shape: 'diamond', x: 10, y: 20 } }
    ])
    expect(toast.error).toHaveBeenCalled()
    expect(useCanvasStore.getState().activeTool).toBe('shape')
    expect(useCanvasStore.getState().pendingSelectId).toBeNull()
  })

  it('does not apply placement ops for tools without a whiteboard create action', async () => {
    const store = openPlacementBoard()
    for (const tool of ['select', 'hand', 'pen', 'arrow', 'comment'] satisfies CanvasTool[]) {
      store.setActiveTool(tool)
      await store.placeWhiteboardItem('b1', { x: 10, y: 20 })
    }
    expect(client.applyOps).not.toHaveBeenCalled()
  })

  it('loads boards and opens the most recent one', async () => {
    client.listBoards.mockResolvedValue([summary('a'), summary('b')])
    await useCanvasStore.getState().loadBoards()
    expect(useCanvasStore.getState().status).toBe('ready')
    expect(useCanvasStore.getState().activeBoardId).toBe('a')
  })

  it('marks the page unsupported when the host has no canvas methods', async () => {
    client.listBoards.mockRejectedValue(rpcError('method_not_found'))
    await useCanvasStore.getState().loadBoards()
    expect(useCanvasStore.getState().status).toBe('unsupported')
  })

  it('focuses an open board instead of adding a second tab', () => {
    const store = useCanvasStore.getState()
    store.openBoard('a', { newTab: true })
    store.openBoard('b', { newTab: true })
    store.openBoard('a', { newTab: true })
    expect(useCanvasStore.getState().openBoardIds).toEqual(['a', 'b'])
    expect(useCanvasStore.getState().activeBoardId).toBe('a')
  })

  it('replaces the active tab on a plain open', () => {
    const store = useCanvasStore.getState()
    store.openBoard('a', { newTab: true })
    store.openBoard('b')
    expect(useCanvasStore.getState().openBoardIds).toEqual(['b'])
  })

  it('selects the right neighbour, then the left, when the active tab closes', () => {
    const store = useCanvasStore.getState()
    for (const id of ['a', 'b', 'c']) {
      store.openBoard(id, { newTab: true })
    }
    store.openBoard('b')
    store.closeBoard('b')
    expect(useCanvasStore.getState().activeBoardId).toBe('c')
    store.closeBoard('c')
    expect(useCanvasStore.getState().activeBoardId).toBe('a')
    store.closeBoard('a')
    expect(useCanvasStore.getState().activeBoardId).toBeNull()
  })

  it('closes the tab and drops the board when a deleted frame arrives', () => {
    const store = useCanvasStore.getState()
    store.openBoard('b1', { newTab: true })
    store.applyFrame('b1', { type: 'snapshot', board: makeBoard() })
    store.applyFrame('b1', { type: 'deleted' })
    expect(useCanvasStore.getState().openBoardIds).toEqual([])
    expect(useCanvasStore.getState().boardsById.b1).toBeUndefined()
  })

  it('keeps the old name and says so when a rename races another writer', async () => {
    const store = useCanvasStore.getState()
    store.applyFrame('b1', { type: 'snapshot', board: makeBoard({ name: 'Old' }) })
    client.renameBoard.mockRejectedValue(rpcError('stale_rev'))
    client.getBoard.mockResolvedValue(makeBoard({ name: 'Theirs', rev: 7 }))
    await store.renameBoard('b1', 'New')
    expect(client.renameBoard).toHaveBeenCalledTimes(1)
    expect(useCanvasStore.getState().boardsById.b1.name).toBe('Theirs')
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('changed'))
  })

  it('sends the board rev with a rename', async () => {
    const store = useCanvasStore.getState()
    store.applyFrame('b1', { type: 'snapshot', board: makeBoard({ rev: 9 }) })
    client.renameBoard.mockResolvedValue(makeBoard({ rev: 10, name: 'New' }))
    await store.renameBoard('b1', 'New')
    expect(client.renameBoard).toHaveBeenCalledWith('b1', 'New', 9)
  })

  it('opens a board right after creating it', async () => {
    client.createBoard.mockResolvedValue(makeBoard({ id: 'n1', name: 'Fresh' }))
    client.listBoards.mockResolvedValue([summary('n1')])
    await useCanvasStore.getState().createBoard('Fresh')
    expect(useCanvasStore.getState().activeBoardId).toBe('n1')
    expect(useCanvasStore.getState().openBoardIds).toContain('n1')
  })

  it('renames a board that has no snapshot yet by reading it first', async () => {
    client.getBoard.mockResolvedValue(makeBoard({ name: 'Old', rev: 3 }))
    client.renameBoard.mockResolvedValue(makeBoard({ name: 'New', rev: 4 }))
    await useCanvasStore.getState().renameBoard('b1', 'New')
    expect(client.renameBoard).toHaveBeenCalledWith('b1', 'New', 3)
    expect(useCanvasStore.getState().boardsById.b1.name).toBe('New')
  })

  it('retries a rename once with the fresh rev when only other fields changed', async () => {
    const store = useCanvasStore.getState()
    store.applyFrame('b1', { type: 'snapshot', board: makeBoard({ name: 'Old', rev: 3 }) })
    client.renameBoard
      .mockRejectedValueOnce(rpcError('stale_rev'))
      .mockResolvedValueOnce(makeBoard({ name: 'New', rev: 6 }))
    client.getBoard.mockResolvedValue(makeBoard({ name: 'Old', rev: 5 }))
    await store.renameBoard('b1', 'New')
    expect(client.renameBoard).toHaveBeenLastCalledWith('b1', 'New', 5)
    expect(useCanvasStore.getState().boardsById.b1.name).toBe('New')
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('drops a board list response older than the latest request', async () => {
    let resolveFirst: (boards: ReturnType<typeof summary>[]) => void = () => {}
    let resolveSecond: (boards: ReturnType<typeof summary>[]) => void = () => {}
    client.listBoards
      .mockReturnValueOnce(new Promise((resolve) => (resolveFirst = resolve)))
      .mockReturnValueOnce(new Promise((resolve) => (resolveSecond = resolve)))
    const first = useCanvasStore.getState().refreshBoards()
    const second = useCanvasStore.getState().refreshBoards()
    resolveSecond([summary('new')])
    await second
    resolveFirst([summary('old')])
    await first
    expect(useCanvasStore.getState().boards.map((board) => board.id)).toEqual(['new'])
  })
})
