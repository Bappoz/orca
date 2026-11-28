import { beforeEach, expect, it, vi } from 'vitest'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import type { applyOps, getBoard } from '../state/canvas-board-client'
import { makeBoard, makeNote } from '../state/canvas-board.test-fixture'
import { createFakeCanvasHost } from './fake-canvas-host.test-fixture'

const client = vi.hoisted(() => ({
  applyOps: vi.fn<typeof applyOps>(),
  getBoard: vi.fn<typeof getBoard>()
}))
const toast = vi.hoisted(() => ({ error: vi.fn(), info: vi.fn() }))
vi.mock('../state/canvas-board-client', () => client)
vi.mock('sonner', () => ({ toast }))
import { useCanvasStore } from '../state/canvas-store'
import { forgetCanvasHistory } from './canvas-undo-history'
import { applyUserOps } from './apply-user-ops'
import { undoBoard } from './canvas-undo-actions'
import { deleteWhiteboardSelection } from '../whiteboard/delete-whiteboard-selection'

const arrow = (id: string): CanvasItem => ({
  ...makeNote(id),
  kind: 'arrow',
  label: '',
  from: { itemId: 'n' },
  to: { x: 400, y: 60 }
})
function open(items: CanvasItem[]) {
  const board = makeBoard({ items })
  useCanvasStore.getState().applyFrame('b1', { type: 'snapshot', board })
  const host = createFakeCanvasHost(board, (frame) =>
    useCanvasStore.getState().applyFrame('b1', frame)
  )
  client.applyOps.mockImplementation(host.applyOps)
  client.getBoard.mockImplementation(async () => host.snapshot())
  return host
}
beforeEach(() => {
  forgetCanvasHistory('b1')
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  vi.clearAllMocks()
})

it('drops a permanently refused connection, restores the others, and leaves older undo reachable', async () => {
  const host = open([makeNote('older'), makeNote('n'), arrow('a'), arrow('b')])
  await applyUserOps('b1', [{ op: 'update', id: 'older', expectedRev: 1, patch: { x: 42 } }])
  await deleteWhiteboardSelection('b1', ['n', 'a', 'b'])
  client.applyOps.mockImplementation((id, ops) => {
    if (ops.some((op) => op.op === 'update' && op.id === 'fake-1')) {
      return Promise.reject(
        Object.assign(new Error('Permanently refused'), { code: 'invalid_argument' })
      )
    }
    return host.applyOps(id, ops)
  })
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.id === 'fake-2')).toMatchObject({
    from: { itemId: 'fake-3' }
  })
  expect(host.current().items.find((item) => item.id === 'fake-1')).toMatchObject({
    from: { x: 204, y: 60 }
  })
  expect(toast.error).toHaveBeenCalledTimes(1)
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.id === 'older')).toMatchObject({ x: 0 })
  expect(toast.error).toHaveBeenCalledTimes(1)
})

it('recovers a vanished continuation target without blocking older undo', async () => {
  const host = open([makeNote('older'), makeNote('n'), arrow('a')])
  await applyUserOps('b1', [{ op: 'update', id: 'older', expectedRev: 1, patch: { x: 42 } }])
  await deleteWhiteboardSelection('b1', ['n', 'a'])
  let disconnect = true
  client.applyOps.mockImplementation((id, ops) => {
    if (disconnect && ops.some((op) => op.op === 'update' && op.id === 'fake-1')) {
      disconnect = false
      return Promise.reject(new Error('Disconnected'))
    }
    return host.applyOps(id, ops)
  })
  await undoBoard('b1')
  await host.applyOps('b1', [{ op: 'delete', id: 'fake-2', expectedRev: 1 }])
  toast.error.mockClear()
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.id === 'fake-1')).toMatchObject({
    from: { x: 432, y: 60 }
  })
  expect(toast.error).toHaveBeenCalledTimes(1)
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.id === 'older')).toMatchObject({ x: 0 })
  expect(toast.error).toHaveBeenCalledTimes(1)
})

it.each(['note', 'arrow'])(
  'restores a deleted %s with a dangling frame alongside unrelated items',
  async (kind) => {
    const broken: CanvasItem =
      kind === 'arrow'
        ? { ...arrow('broken'), frameId: 'gone' }
        : { ...makeNote('broken'), frameId: 'gone' }
    const host = open([makeNote('n'), broken, makeNote('other')])
    await deleteWhiteboardSelection('b1', ['broken', 'other'])
    await undoBoard('b1')
    expect(host.current().items).toHaveLength(3)
    expect(host.current().items.find((item) => item.id === 'fake-2')).toMatchObject({
      kind,
      frameId: null
    })
  }
)

it('keeps a sibling connection when another continuation item disappears', async () => {
  const host = open([makeNote('older'), makeNote('n'), arrow('a'), arrow('b')])
  await applyUserOps('b1', [{ op: 'update', id: 'older', expectedRev: 1, patch: { x: 42 } }])
  await deleteWhiteboardSelection('b1', ['n', 'a', 'b'])
  let disconnect = true
  client.applyOps.mockImplementation((id, ops) => {
    if (disconnect && ops.some((op) => op.op === 'update' && op.id === 'fake-1')) {
      disconnect = false
      return Promise.reject(new Error('Disconnected'))
    }
    return host.applyOps(id, ops)
  })
  await undoBoard('b1')
  await host.applyOps('b1', [{ op: 'delete', id: 'fake-1', expectedRev: 1 }])
  toast.error.mockClear()
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.id === 'fake-2')).toMatchObject({
    from: { itemId: 'fake-3' }
  })
  expect(toast.error).toHaveBeenCalledTimes(1)
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.id === 'older')).toMatchObject({ x: 0 })
})
