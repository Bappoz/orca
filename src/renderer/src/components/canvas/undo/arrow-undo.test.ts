import { beforeEach, expect, it, vi } from 'vitest'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import type { applyOps, getBoard } from '../state/canvas-board-client'
import { makeBoard, makeNote, makeFrame } from '../state/canvas-board.test-fixture'
import { createFakeCanvasHost } from './fake-canvas-host.test-fixture'

const client = vi.hoisted(() => ({
  applyOps: vi.fn<typeof applyOps>(),
  getBoard: vi.fn<typeof getBoard>()
}))
const toast = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn(), success: vi.fn() }))
vi.mock('../state/canvas-board-client', () => client)
vi.mock('sonner', () => ({ toast }))

import { useCanvasStore } from '../state/canvas-store'
import { deleteWhiteboardOps } from '../whiteboard/delete-whiteboard-ops'
import { deleteWhiteboardSelection } from '../whiteboard/delete-whiteboard-selection'
import {
  colorOps,
  strokeOps,
  strokeWidthOps,
  headOps,
  lockOps
} from '../properties/properties-bar-actions'
import { applyUserOps } from './apply-user-ops'
import { undoBoard, redoBoard } from './canvas-undo-actions'
import { forgetCanvasHistory } from './canvas-undo-history'

function arrow(
  id = 'a',
  overrides: Partial<Extract<CanvasItem, { kind: 'arrow' }>> = {}
): Extract<CanvasItem, { kind: 'arrow' }> {
  return {
    ...makeNote(id),
    kind: 'arrow',
    label: '',
    from: { itemId: 'n' },
    to: { x: 400, y: 60 },
    ...overrides
  }
}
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

it('freezes a locked surviving connector before deleting its endpoint', () => {
  expect(deleteWhiteboardOps([makeNote('n'), arrow('a', { locked: true })], ['n'])).toEqual([
    { op: 'update', id: 'a', expectedRev: 1, patch: { from: { x: 204, y: 60 } } },
    { op: 'delete', id: 'n', expectedRev: 1 }
  ])
})

it('freezes both ends of a surviving connector in a single update', () => {
  const other = { ...makeNote('m'), x: 400 }
  expect(
    deleteWhiteboardOps([makeNote('n'), other, arrow('a', { to: { itemId: 'm' } })], ['n', 'm'])
  ).toEqual([
    {
      op: 'update',
      id: 'a',
      expectedRev: 1,
      patch: { from: { x: 204, y: 60 }, to: { x: 396, y: 60 } }
    },
    { op: 'delete', id: 'n', expectedRev: 1 },
    { op: 'delete', id: 'm', expectedRev: 1 }
  ])
})

it('freezes toward the rendered pane card instead of treating its end as dangling', () => {
  const pane: CanvasItem = {
    ...makeNote('p'),
    kind: 'pane',
    endedAt: null,
    pane: { target: { kind: 'local' }, worktreeId: 'w', tabId: 't', paneKey: 'p' }
  }
  expect(
    deleteWhiteboardOps(
      [makeNote('n'), pane, arrow('a', { to: { itemId: 'p' } })],
      ['n'],
      [
        {
          id: 'card',
          position: { x: 0, y: -300 },
          width: 200,
          height: 120,
          data: { kind: 'agent', itemId: 'p' }
        }
      ]
    )
  ).toEqual([
    { op: 'update', id: 'a', expectedRev: 1, patch: { from: { x: 100, y: -4 } } },
    { op: 'delete', id: 'n', expectedRev: 1 }
  ])
})

it('rebinds a surviving connector through delete undo redo undo', async () => {
  const host = open([makeNote('n'), arrow()])
  await deleteWhiteboardSelection('b1', ['n'])
  expect(host.current().items).toMatchObject([{ id: 'a', from: { x: 204, y: 60 } }])
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.kind === 'arrow')).toMatchObject({
    from: { itemId: 'fake-1' }
  })
  await redoBoard('b1')
  expect(host.current().items).toMatchObject([{ id: 'a', from: { x: 204, y: 60 } }])
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.kind === 'arrow')).toMatchObject({
    from: { itemId: 'fake-2' }
  })
})

it('restores a connector and both deleted ends with fresh bindings', async () => {
  const host = open([
    makeNote('n'),
    { ...makeNote('m'), x: 400 },
    arrow('a', { to: { itemId: 'm' } })
  ])
  await deleteWhiteboardSelection('b1', ['n', 'm', 'a'])
  expect(host.current().items).toEqual([])
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.kind === 'arrow')).toMatchObject({
    from: { itemId: 'fake-3' },
    to: { itemId: 'fake-2' }
  })
  await redoBoard('b1')
  expect(host.current().items).toEqual([])
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.kind === 'arrow')).toMatchObject({
    from: { itemId: 'fake-6' },
    to: { itemId: 'fake-5' }
  })
})

it('skips the entire delete undo when an agent edited the detached arrow', async () => {
  const host = open([makeNote('n'), arrow()])
  await deleteWhiteboardSelection('b1', ['n'])
  host.agentPatch('a', { label: 'agent edit' })
  await undoBoard('b1')
  expect(host.current().items).toMatchObject([
    { id: 'a', label: 'agent edit', from: { x: 204, y: 60 } }
  ])
  expect(host.current().items).toHaveLength(1)
})

it('refuses a delete whose detach updates take it over the operation limit', async () => {
  const host = open([makeNote('n'), ...Array.from({ length: 200 }, (_, i) => arrow(`a${i}`))])
  await deleteWhiteboardSelection('b1', ['n'])
  expect(client.applyOps).not.toHaveBeenCalled()
  expect(toast.info).toHaveBeenCalled()
  expect(host.current().items).toHaveLength(201)
})

it('applies arrow stroke, width and heads without fill or locked writes, and undoes absent defaults', async () => {
  const item = arrow()
  const locked = arrow('locked', { locked: true })
  expect(colorOps([item], 'blue')).toEqual([])
  expect(strokeOps([item, locked], 'blue')).toEqual([
    { op: 'update', id: 'a', expectedRev: 1, patch: { stroke: 'blue' } }
  ])
  expect(strokeWidthOps([item, locked], 8)).toEqual([
    { op: 'update', id: 'a', expectedRev: 1, patch: { strokeWidth: 8 } }
  ])
  expect(headOps([item, locked], 'startHead', 'arrow')).toEqual([
    { op: 'update', id: 'a', expectedRev: 1, patch: { startHead: 'arrow' } }
  ])
  expect(lockOps([item])).toEqual([
    { op: 'update', id: 'a', expectedRev: 1, patch: { locked: true } }
  ])
  const host = open([makeNote('n'), item])
  await applyUserOps('b1', [
    {
      op: 'update',
      id: 'a',
      expectedRev: 1,
      patch: { strokeWidth: 8, startHead: 'arrow', endHead: 'none' }
    }
  ])
  await undoBoard('b1')
  expect(host.current().items.find((entry) => entry.id === 'a')).toMatchObject({
    strokeWidth: 2,
    startHead: 'none',
    endHead: 'arrow'
  })
})

it.each(['missing', 'legacy-arrow'])(
  'restores other deleted items when an arrow points to %s',
  async (target) => {
    const host = open([
      makeNote('n'),
      arrow('a', { from: { itemId: target } }),
      ...(target === 'legacy-arrow' ? [arrow('legacy-arrow', { from: { x: 0, y: 100 } })] : [])
    ])
    await deleteWhiteboardSelection('b1', ['n', 'a'])
    await undoBoard('b1')
    expect(host.current().items.some((item) => item.kind === 'note')).toBe(true)
    expect(
      host.current().items.find((item) => item.kind === 'arrow' && item.id !== target)
    ).toMatchObject({ from: { x: 432, y: 60 }, to: { x: 400, y: 60 } })
  }
)

it('undoes a rebind without writing the dangling reference back', async () => {
  const host = open([makeNote('n'), arrow('a', { from: { itemId: 'gone' } })])
  await applyUserOps('b1', [
    { op: 'update', id: 'a', expectedRev: 1, patch: { from: { itemId: 'n' } } }
  ])
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.id === 'a')).toMatchObject({
    from: { x: 432, y: 60 }
  })
})

it("freezes a lost end beside a pane at the pane's saved box, not at the origin", async () => {
  const pane: CanvasItem = {
    ...makeNote('p'),
    kind: 'pane',
    x: 600,
    endedAt: null,
    pane: { target: { kind: 'local' }, worktreeId: 'w', tabId: 't', paneKey: 'p' }
  }
  const host = open([
    makeNote('n'),
    pane,
    arrow('a', { from: { itemId: 'gone' }, to: { itemId: 'p' } })
  ])
  await applyUserOps('b1', [
    { op: 'update', id: 'a', expectedRev: 1, patch: { from: { itemId: 'n' } } }
  ])
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.id === 'a')).toMatchObject({
    from: { x: 836, y: 60 },
    to: { itemId: 'p' }
  })
})

it('restores an arrow when its other endpoint vanished after the delete', async () => {
  const host = open([
    makeNote('n'),
    { ...makeNote('m'), x: 400 },
    arrow('a', { to: { itemId: 'm' } })
  ])
  await deleteWhiteboardSelection('b1', ['n', 'a'])
  await host.applyOps('b1', [{ op: 'delete', id: 'm', expectedRev: 1 }])
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.kind === 'arrow')).toMatchObject({
    from: { itemId: 'fake-2' },
    to: { x: 236, y: 60 }
  })
})

it('the fake host rejects missing, self and arrow anchors while allowing dangling-label edits', async () => {
  const host = open([arrow('a', { from: { itemId: 'missing' } })])
  await expect(
    host.applyOps('b1', [
      { op: 'create', item: { kind: 'arrow', from: { itemId: 'missing' }, to: { x: 1, y: 2 } } }
    ])
  ).rejects.toMatchObject({ code: 'invalid_argument' })
  await expect(
    host.applyOps('b1', [
      { op: 'update', id: 'a', expectedRev: 1, patch: { from: { itemId: 'a' } } }
    ])
  ).rejects.toMatchObject({ code: 'invalid_argument' })
  await expect(
    host.applyOps('b1', [
      { op: 'create', item: { kind: 'arrow', from: { itemId: 'a' }, to: { x: 1, y: 2 } } }
    ])
  ).rejects.toMatchObject({ code: 'invalid_argument' })
  await host.applyOps('b1', [
    { op: 'update', id: 'a', expectedRev: 1, patch: { label: 'still dangling' } }
  ])
  expect(host.current().items[0]).toMatchObject({
    label: 'still dangling',
    from: { itemId: 'missing' }
  })
})

it('merges a frame release and bound-end detach, then restores both', async () => {
  const host = open([makeFrame('f'), makeNote('n'), arrow('a', { frameId: 'f' })])
  await deleteWhiteboardSelection('b1', ['f', 'n'])
  expect(host.current().items).toMatchObject([{ id: 'a', frameId: null, from: { x: 204, y: 60 } }])
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.id === 'a')).toMatchObject({
    frameId: 'fake-1',
    from: { itemId: 'fake-2' }
  })
})

it('preserves a recreated arrow frame and bindings together', async () => {
  const host = open([makeFrame('f'), makeNote('n'), arrow('a', { frameId: 'f' })])
  await deleteWhiteboardSelection('b1', ['f', 'n', 'a'])
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.kind === 'arrow')).toMatchObject({
    frameId: 'fake-1',
    from: { itemId: 'fake-3' }
  })
})

it('retains a failed connection followup for the next undo', async () => {
  const host = open([makeNote('n'), arrow()])
  await deleteWhiteboardSelection('b1', ['n', 'a'])
  let failed = false
  client.applyOps.mockImplementation((id, ops) => {
    if (!failed && ops.every((op) => op.op === 'update')) {
      failed = true
      return Promise.reject(new Error('Disconnected'))
    }
    return host.applyOps(id, ops)
  })
  await undoBoard('b1')
  expect(toast.error).toHaveBeenCalled()
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.kind === 'arrow')).toMatchObject({
    from: { itemId: 'fake-2' }
  })
  await redoBoard('b1')
  expect(host.current().items).toEqual([])
})
