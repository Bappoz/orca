import { beforeEach, expect, it, vi } from 'vitest'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import type { applyOps, getBoard } from '../state/canvas-board-client'
import { makeBoard, makeFrame, makeNote } from '../state/canvas-board.test-fixture'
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
import { undoBoard, redoBoard } from './canvas-undo-actions'
import { deleteWhiteboardSelection } from '../whiteboard/delete-whiteboard-selection'

const pin = (id: string): Extract<CanvasItem, { kind: 'comment' }> => ({
  ...makeNote(id),
  kind: 'comment',
  attachedTo: 'n',
  resolved: false,
  thread: []
})

it('reattaches surviving pins to the new target id and keeps the mixed delete undoable', async () => {
  const host = open([makeNote('n'), pin('pin')])
  await deleteWhiteboardSelection('b1', ['n', 'pin'])
  expect(host.current().items.find((item) => item.id === 'pin')).toMatchObject({
    attachedTo: null,
    x: 200,
    y: 0
  })
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.id === 'pin')).toMatchObject({
    attachedTo: 'fake-1'
  })
})

it('a vanished comment reference does not discard the remaining undo step', async () => {
  const host = open([makeNote('n'), pin('pin'), makeNote('other')])
  await applyUserOps('b1', [
    { op: 'update', id: 'pin', expectedRev: 1, patch: { attachedTo: null } },
    { op: 'update', id: 'other', expectedRev: 1, patch: { x: 42 } }
  ])
  await host.applyOps('b1', [{ op: 'delete', id: 'n', expectedRev: 1 }])
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.id === 'other')).toMatchObject({ x: 0 })
  expect(host.current().items.find((item) => item.id === 'pin')).toMatchObject({ attachedTo: null })
})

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

it.each(['normal', 'interrupted'])(
  'undoing target creation detaches later comments and %s redo restores their attachment',
  async (mode) => {
    const host = open([{ ...pin('pin'), attachedTo: null }])
    await applyUserOps('b1', [
      { op: 'create', item: { kind: 'note', markdown: 'target', x: 100, y: 200, w: 200, h: 120 } }
    ])
    await host.applyOps('b1', [
      { op: 'update', id: 'pin', expectedRev: 1, patch: { attachedTo: 'fake-1' } }
    ])
    await undoBoard('b1')
    expect(host.current().items.find((item) => item.id === 'pin')).toMatchObject({
      attachedTo: null,
      x: 300,
      y: 200
    })
    await host.applyOps('b1', [{ op: 'update', id: 'pin', expectedRev: 3, patch: { z: 7 } }])
    if (mode === 'interrupted') {
      let disconnected = false
      client.applyOps.mockImplementation((boardId, ops) => {
        if (
          !disconnected &&
          ops.some((op) => op.op === 'update' && op.id === 'pin' && op.patch.attachedTo)
        ) {
          disconnected = true
          return Promise.reject(new Error('Disconnected'))
        }
        return host.applyOps(boardId, ops)
      })
      await redoBoard('b1')
      expect(host.current().items.find((item) => item.id === 'pin')).toMatchObject({
        attachedTo: null
      })
    }
    await redoBoard('b1')
    expect(host.current().items.find((item) => item.id === 'fake-2')).toMatchObject({
      kind: 'note',
      x: 100,
      y: 200
    })
    expect(host.current().items.find((item) => item.id === 'pin')).toMatchObject({
      attachedTo: 'fake-2',
      z: 7
    })
  }
)

it.each(['metadata', 'moved', 'deleted'])(
  'restores a deleted target even when its detached pin is later %s',
  async (change) => {
    const host = open([makeNote('older'), makeNote('n'), pin('pin')])
    await applyUserOps('b1', [{ op: 'update', id: 'older', expectedRev: 1, patch: { x: 42 } }])
    await deleteWhiteboardSelection('b1', ['n'])
    await host.applyOps(
      'b1',
      change === 'deleted'
        ? [{ op: 'delete', id: 'pin', expectedRev: 2 }]
        : [
            {
              op: 'update',
              id: 'pin',
              expectedRev: 2,
              patch: change === 'moved' ? { x: 500 } : { z: 3 }
            }
          ]
    )
    await undoBoard('b1')
    expect(host.current().items.find((item) => item.id === 'fake-1')).toMatchObject({
      kind: 'note',
      x: 0
    })
    if (change === 'metadata') {
      expect(host.current().items.find((item) => item.id === 'pin')).toMatchObject({
        attachedTo: 'fake-1',
        z: 3
      })
      await redoBoard('b1')
      await undoBoard('b1')
      expect(host.current().items.find((item) => item.id === 'pin')).toMatchObject({
        attachedTo: 'fake-2',
        z: 3
      })
    } else if (change === 'moved') {
      expect(host.current().items.find((item) => item.id === 'pin')).toMatchObject({
        attachedTo: null,
        x: 500
      })
    }
    await undoBoard('b1')
    expect(host.current().items.find((item) => item.id === 'older')).toMatchObject({ x: 0 })
  }
)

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
  // The end stays at the point the first write froze on the note's edge, not a stub elsewhere.
  expect(host.current().items.find((item) => item.id === 'fake-1')).toMatchObject({
    from: { x: 204, y: 60 }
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

it('reports when an arrow is restored without an endpoint missing at the first write', async () => {
  const host = open([makeNote('n'), makeNote('other'), arrow('a')])
  await deleteWhiteboardSelection('b1', ['a', 'other'])
  await host.applyOps('b1', [{ op: 'delete', id: 'n', expectedRev: 1 }])

  await undoBoard('b1')

  expect(host.current().items.find((item) => item.kind === 'arrow')).toMatchObject({
    from: { x: 432, y: 60 }
  })
  expect(toast.error).toHaveBeenCalledTimes(1)
})

it('restores a deleted frame even when its free comment is later edited by the CLI', async () => {
  const host = open([makeFrame('f'), { ...pin('pin'), attachedTo: null, frameId: 'f' }])
  await deleteWhiteboardSelection('b1', ['f'])
  expect(host.current().items.find((item) => item.id === 'pin')).toMatchObject({ frameId: null })
  await host.applyOps('b1', [{ op: 'update', id: 'pin', expectedRev: 2, patch: { z: 3 } }])
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.id === 'fake-1')).toMatchObject({ kind: 'frame' })
  expect(host.current().items.find((item) => item.id === 'pin')).toMatchObject({
    frameId: 'fake-1',
    z: 3
  })
})
