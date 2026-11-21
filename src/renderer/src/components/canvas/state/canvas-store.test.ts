import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeBoard } from './canvas-board.test-fixture'

const client = vi.hoisted(() => ({
  listBoards: vi.fn(),
  getBoard: vi.fn(),
  createBoard: vi.fn(),
  renameBoard: vi.fn(),
  duplicateBoard: vi.fn(),
  deleteBoard: vi.fn()
}))
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('./canvas-board-client', () => client)
vi.mock('sonner', () => ({ toast }))

const { useCanvasStore } = await import('./canvas-store')

function rpcError(code: string): Error {
  return Object.assign(new Error(code), { code })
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
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
})

describe('canvas store', () => {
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
