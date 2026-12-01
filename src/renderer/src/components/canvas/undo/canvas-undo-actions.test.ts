import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CANVAS_MAX_ITEMS_PER_BOARD,
  type CanvasBoard,
  type CanvasItem
} from '../../../../../shared/canvas/canvas-model'
import type { applyOps, getBoard } from '../state/canvas-board-client'
import { makeBoard, makeFrame, makeNote } from '../state/canvas-board.test-fixture'
import { createFakeCanvasHost } from './fake-canvas-host.test-fixture'

const client = vi.hoisted(() => ({
  applyOps: vi.fn<typeof applyOps>(),
  getBoard: vi.fn<typeof getBoard>()
}))
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('../state/canvas-board-client', () => client)
vi.mock('sonner', () => ({ toast }))

const { useCanvasStore } = await import('../state/canvas-store')
const { applyUserOps } = await import('./apply-user-ops')
const { undoBoard, redoBoard } = await import('./canvas-undo-actions')
const { forgetCanvasHistory, canvasUndoHistory } = await import('./canvas-undo-history')
const { deleteWhiteboardOps } = await import('../whiteboard/delete-whiteboard-ops')
const { deleteWhiteboardSelection } = await import('../whiteboard/delete-whiteboard-selection')

function openBoard(board: CanvasBoard, options: { lagging?: boolean } = {}) {
  useCanvasStore.getState().applyFrame(board.id, { type: 'snapshot', board })
  return createFakeCanvasHost(
    board,
    (frame) => useCanvasStore.getState().applyFrame(board.id, frame),
    options
  )
}

/** Runs queued work while the stream only catches up every few turns, so a write that ignores the lag sees a stale board. */
async function settleWithLag(host: ReturnType<typeof openBoard>, work: Promise<unknown>) {
  let done = false
  void work.then(
    () => {
      done = true
    },
    () => {
      done = true
    }
  )
  for (let turn = 0; !done; turn++) {
    if (turn > 5000) {
      throw new Error('queued work never settled')
    }
    await new Promise<void>((resolve) => queueMicrotask(resolve))
    if (turn % 25 === 24) {
      host.deliver()
    }
  }
  await work
}

function route(...hosts: ReturnType<typeof openBoard>[]) {
  client.getBoard.mockImplementation((boardId) => {
    const host = hosts.find((entry) => entry.current().id === boardId)
    return host ? Promise.resolve(host.snapshot()) : Promise.reject(new Error('no host'))
  })
  client.applyOps.mockImplementation((boardId, ops) => {
    const host = hosts.find((entry) => entry.current().id === boardId)
    return host ? host.applyOps(boardId, ops) : Promise.reject(new Error('no host'))
  })
}

const stored = (id: string) => useCanvasStore.getState().boardsById[id]

beforeEach(() => {
  for (const id of ['b1', 'b2']) {
    forgetCanvasHistory(id)
  }
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  client.applyOps.mockReset()
  client.getBoard.mockReset()
  toast.error.mockReset()
})

describe('canvas undo and redo', () => {
  it('restores a deleted note and re-deletes it on redo', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n1')] }))
    route(host)
    const board = stored('b1')
    await applyUserOps('b1', deleteWhiteboardOps(board.items, ['n1']))
    expect(stored('b1').items).toEqual([])

    await undoBoard('b1')
    expect(stored('b1').items.map((item) => item.kind === 'note' && item.markdown)).toEqual(['n1'])

    await redoBoard('b1')
    expect(stored('b1').items).toEqual([])
  })

  it('skips the whole step with a toast when an agent edited the item since', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n1')] }))
    route(host)
    await applyUserOps('b1', [
      { op: 'update', id: 'n1', expectedRev: 1, patch: { markdown: 'mine' } }
    ])
    host.agentPatch('n1', { markdown: 'agent text' })
    const before = stored('b1')
    client.applyOps.mockClear()

    await undoBoard('b1')

    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(client.applyOps).not.toHaveBeenCalled()
    expect(stored('b1')).toBe(before)
  })

  it('restores a deleted frame together with its members, then redoes it', async () => {
    const frame = makeFrame('f1')
    const a = { ...makeNote('a'), frameId: 'f1' }
    const b = { ...makeNote('b'), frameId: 'f1' }
    const host = openBoard(makeBoard({ items: [frame, a, b] }))
    route(host)
    await applyUserOps('b1', deleteWhiteboardOps(stored('b1').items, ['f1']))
    expect(stored('b1').items.map((item) => item.frameId)).toEqual([null, null])

    await undoBoard('b1')
    const restored = stored('b1').items.find((item) => item.kind === 'frame')
    expect(restored).toBeDefined()
    const members = stored('b1').items.filter((item) => item.kind === 'note')
    expect(members.map((item) => item.frameId)).toEqual([restored?.id, restored?.id])
    expect(toast.error).not.toHaveBeenCalled()

    await redoBoard('b1')
    expect(stored('b1').items.map((item) => item.kind)).toEqual(['note', 'note'])
    expect(stored('b1').items.map((item) => item.frameId)).toEqual([null, null])
  })

  it('keeps the frame restored and members free when the membership follow-up fails', async () => {
    const frame = makeFrame('f1')
    const host = openBoard(makeBoard({ items: [frame, { ...makeNote('a'), frameId: 'f1' }] }))
    route(host)
    await applyUserOps('b1', deleteWhiteboardOps(stored('b1').items, ['f1']))
    client.applyOps.mockImplementationOnce(host.applyOps)
    client.applyOps.mockRejectedValueOnce(new Error('offline'))

    await undoBoard('b1')

    expect(stored('b1').items.some((item) => item.kind === 'frame')).toBe(true)
    expect(stored('b1').items.find((item) => item.kind === 'note')?.frameId).toBeNull()
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it('deletes a frame, a selected member and an unselected member in one batch and undoes them together', async () => {
    const host = openBoard(
      makeBoard({
        items: [
          makeFrame('f1'),
          { ...makeNote('a'), frameId: 'f1' },
          { ...makeNote('b'), frameId: 'f1' }
        ]
      })
    )
    route(host)
    await deleteWhiteboardSelection('b1', ['f1', 'a'])
    expect(client.applyOps).toHaveBeenCalledTimes(1)
    expect(stored('b1').items.map((item) => [item.kind, item.frameId])).toEqual([['note', null]])

    await undoBoard('b1')
    expect(toast.error).not.toHaveBeenCalled()
    const frame = stored('b1').items.find((item) => item.kind === 'frame')
    const markdowns = stored('b1').items.flatMap((item) =>
      item.kind === 'note' ? [item.markdown] : []
    )
    expect(markdowns.toSorted()).toEqual(['a', 'b'])
    expect(frame).toBeDefined()
    expect(
      stored('b1')
        .items.filter((item) => item.kind === 'note')
        .map((item) => item.frameId)
    ).toEqual([frame?.id, frame?.id])

    client.applyOps.mockClear()
    await redoBoard('b1')
    expect(client.applyOps).toHaveBeenCalledTimes(1)
    expect(toast.error).not.toHaveBeenCalled()
    expect(stored('b1').items.map((item) => [item.kind, item.frameId])).toEqual([['note', null]])
  })

  it('merges the aliases of an applied undo whose completion fails, without a follow-up phase', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('a'), makeNote('b')] }))
    route(host)
    await applyUserOps('b1', [{ op: 'update', id: 'a', expectedRev: 1, patch: { markdown: 'A2' } }])
    await applyUserOps('b1', [
      { op: 'update', id: 'b', expectedRev: 1, patch: { markdown: 'B2' } },
      { op: 'delete', id: 'a', expectedRev: 2 }
    ])
    client.applyOps.mockImplementationOnce(async (boardId, ops) => {
      const receipt = await host.applyOps(boardId, ops)
      return {
        ...receipt,
        upserted: receipt.upserted.filter((item) => item.kind !== 'note' || item.markdown !== 'b')
      }
    })

    await undoBoard('b1')

    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(canvasUndoHistory.popRedo('b1')).toBeUndefined()
    toast.error.mockClear()
    await undoBoard('b1')
    expect(toast.error).not.toHaveBeenCalled()
    expect(
      stored('b1').items.flatMap((item) => (item.kind === 'note' ? [item.markdown] : []))
    ).toContain('a')
  })

  it('commits a write issued during a pending undo after it, and clears redo only then', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n1'), makeNote('n2')] }))
    route(host)
    await applyUserOps('b1', [
      { op: 'update', id: 'n1', expectedRev: 1, patch: { markdown: 'one' } }
    ])
    const gate = Promise.withResolvers<void>()
    client.applyOps.mockImplementationOnce(async (boardId, ops) => {
      await gate.promise
      return host.applyOps(boardId, ops)
    })
    const undone = undoBoard('b1')
    const written = applyUserOps('b1', [
      { op: 'update', id: 'n2', expectedRev: 1, patch: { markdown: 'two' } }
    ])
    await Promise.resolve()
    expect(client.applyOps).toHaveBeenCalledTimes(2)

    gate.resolve()
    await Promise.all([undone, written])

    expect(client.applyOps).toHaveBeenCalledTimes(3)
    expect(canvasUndoHistory.popRedo('b1')).toBeUndefined()
    expect(canvasUndoHistory.popUndo('b1')?.redo).toEqual([
      { op: 'update', id: 'n2', expectedRev: 1, patch: { markdown: 'two' } }
    ])
    expect(canvasUndoHistory.popUndo('b1')).toBeUndefined()
  })

  it('undoes two creates in reverse order while the stream lags behind the receipts', async () => {
    const host = openBoard(makeBoard({ items: [] }), { lagging: true })
    route(host)
    const draft = (markdown: string) => ({
      op: 'create' as const,
      item: {
        kind: 'note' as const,
        x: 0,
        y: 0,
        w: 200,
        h: 120,
        markdown,
        color: 'default' as const
      }
    })

    await settleWithLag(
      host,
      Promise.all([
        applyUserOps('b1', [draft('A')]),
        applyUserOps('b1', [draft('B')]),
        undoBoard('b1'),
        undoBoard('b1')
      ])
    )
    host.deliver()

    expect(toast.error).not.toHaveBeenCalled()
    expect(stored('b1').items).toEqual([])
  })

  it('walks two queued moves of one pin back step by step while the stream lags', async () => {
    const host = openBoard(makeBoard({ pins: { p: { x: 0, y: 0 } } }), { lagging: true })
    route(host)

    await settleWithLag(
      host,
      Promise.all([
        applyUserOps('b1', [{ op: 'pin', nodeId: 'p', position: { x: 10, y: 10 } }]),
        applyUserOps('b1', [{ op: 'pin', nodeId: 'p', position: { x: 20, y: 20 } }]),
        undoBoard('b1')
      ])
    )
    host.deliver()
    expect(stored('b1').pins).toEqual({ p: { x: 10, y: 10 } })

    await settleWithLag(host, undoBoard('b1'))
    host.deliver()
    expect(stored('b1').pins).toEqual({ p: { x: 0, y: 0 } })
  })

  it('fetches a snapshot for the next write when the stream stalls forever', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n1')] }), { lagging: true })
    route(host)
    await applyUserOps('b1', [
      { op: 'update', id: 'n1', expectedRev: 1, patch: { markdown: 'one' } }
    ])
    await applyUserOps('b1', [
      { op: 'update', id: 'n1', expectedRev: 2, patch: { markdown: 'two' } }
    ])
    expect(client.getBoard).toHaveBeenCalledTimes(1)

    await undoBoard('b1')
    await undoBoard('b1')

    expect(toast.error).not.toHaveBeenCalled()
    expect(host.current().items[0]).toMatchObject({ markdown: 'n1' })
  })

  it('detects a skipped own frame followed by an unrelated higher delta and refetches', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n1'), makeNote('n2')] }))
    route(host)
    host.dropNextFrame()
    await applyUserOps('b1', [
      { op: 'update', id: 'n1', expectedRev: 1, patch: { markdown: 'mine' } }
    ])
    host.agentPatch('n2', { markdown: 'agent' })
    expect(stored('b1').rev).toBe(5)
    expect(useCanvasStore.getState().staleBoardIds['b1']).toBe(7)

    await applyUserOps('b1', [
      { op: 'update', id: 'n2', expectedRev: 2, patch: { markdown: 'later' } }
    ])
    await undoBoard('b1')

    expect(client.getBoard).toHaveBeenCalledTimes(1)
    expect(useCanvasStore.getState().staleBoardIds['b1']).toBeUndefined()
    expect(stored('b1').items.find((item) => item.id === 'n2')).toMatchObject({
      markdown: 'agent'
    })
  })

  it('completes queued writes on a board that is switched away from but not closed', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n1')] }), { lagging: true })
    route(host)
    useCanvasStore.setState({ activeBoardId: 'other', openBoardIds: ['other', 'b1'] })
    await Promise.all([
      applyUserOps('b1', [{ op: 'update', id: 'n1', expectedRev: 1, patch: { markdown: 'one' } }]),
      applyUserOps('b1', [{ op: 'update', id: 'n1', expectedRev: 2, patch: { markdown: 'two' } }])
    ])
    expect(host.current().items[0]).toMatchObject({ markdown: 'two' })
  })

  it('never sends queued writes of a forgotten board and says so once', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n1')] }))
    route(host)
    const gate = Promise.withResolvers<void>()
    client.applyOps.mockImplementationOnce(async (boardId, ops) => {
      await gate.promise
      return host.applyOps(boardId, ops)
    })
    const write = (rev: number) =>
      applyUserOps('b1', [
        { op: 'update', id: 'n1', expectedRev: rev, patch: { markdown: `m${rev}` } }
      ])
    const outcomes = [write(1), write(2), write(3)].map((request) =>
      request.then(
        () => 'sent',
        () => 'refused'
      )
    )

    useCanvasStore.getState().applyFrame('b1', { type: 'deleted' })
    gate.resolve()

    expect(await Promise.all(outcomes)).toEqual(['refused', 'refused', 'refused'])
    expect(client.applyOps).toHaveBeenCalledTimes(1)
    expect(toast.error.mock.calls.map(([message]) => message)).toEqual([
      'Changes not saved: the board was closed.',
      'A change may have been applied after the board was closed.'
    ])
    expect(canvasUndoHistory.popUndo('b1')).toBeUndefined()
  })

  it('records nothing and sends no follow-up when the board is forgotten during a host call', async () => {
    const host = openBoard(
      makeBoard({ items: [makeFrame('f1'), { ...makeNote('a'), frameId: 'f1' }] })
    )
    route(host)
    await deleteWhiteboardSelection('b1', ['f1'])
    const gate = Promise.withResolvers<void>()
    client.applyOps.mockImplementationOnce(async (boardId, ops) => {
      await gate.promise
      return host.applyOps(boardId, ops)
    })
    client.applyOps.mockClear()
    const undone = undoBoard('b1')
    useCanvasStore.getState().applyFrame('b1', { type: 'deleted' })
    toast.error.mockClear()
    gate.resolve()
    await undone

    expect(client.applyOps).toHaveBeenCalledTimes(1)
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(canvasUndoHistory.popRedo('b1')).toBeUndefined()
  })

  it('does not call the host for a write forgotten while it waits on its snapshot', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n1')] }), { lagging: true })
    route(host)
    await applyUserOps('b1', [
      { op: 'update', id: 'n1', expectedRev: 1, patch: { markdown: 'one' } }
    ])
    const fetch = Promise.withResolvers<void>()
    client.getBoard.mockImplementationOnce(async () => {
      await fetch.promise
      return host.snapshot()
    })
    client.applyOps.mockClear()
    const waiting = applyUserOps('b1', [
      { op: 'update', id: 'n1', expectedRev: 2, patch: { markdown: 'two' } }
    ]).then(
      () => 'sent',
      () => 'refused'
    )

    await vi.waitFor(() => expect(client.getBoard).toHaveBeenCalled())
    useCanvasStore.getState().applyFrame('b1', { type: 'deleted' })
    fetch.resolve()

    expect(await waiting).toBe('refused')
    expect(client.applyOps).not.toHaveBeenCalled()
    expect(toast.error.mock.calls.map(([message]) => message)).toEqual([
      'Changes not saved: the board was closed.'
    ])
  })

  it('gives an undo a board at the own receipt rev even if a shared read began earlier', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n1')] }), { lagging: true })
    route(host)
    const early = host.snapshot()
    const read = Promise.withResolvers<void>()
    client.getBoard.mockImplementationOnce(async () => {
      await read.promise
      return early
    })
    const shared = useCanvasStore.getState().refreshBoardSnapshot('b1')
    await applyUserOps('b1', [
      { op: 'update', id: 'n1', expectedRev: 1, patch: { markdown: 'one' } }
    ])
    const undone = undoBoard('b1')
    read.resolve()
    await Promise.all([shared, undone])

    expect(toast.error).not.toHaveBeenCalled()
    expect(host.current().items[0]).toMatchObject({ markdown: 'n1' })
  })

  it('keeps one history per board', async () => {
    const one = openBoard(makeBoard({ id: 'b1', items: [makeNote('n1')] }))
    const two = openBoard(makeBoard({ id: 'b2', items: [makeNote('n2')] }))
    route(one, two)
    await applyUserOps('b1', deleteWhiteboardOps(stored('b1').items, ['n1']))

    await undoBoard('b2')
    expect(stored('b1').items).toEqual([])
    expect(stored('b2').items).toHaveLength(1)

    await undoBoard('b1')
    expect(stored('b1').items).toHaveLength(1)
  })

  it('never records an agent write', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n1')] }))
    route(host)
    host.agentPatch('n1', { markdown: 'agent' })
    await undoBoard('b1')
    expect(stored('b1').items[0]).toMatchObject({ markdown: 'agent' })
  })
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

  it('keeps disconnected undo and redo at the top of their own stacks', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('older'), makeNote('newer')] }))
    route(host)
    await deleteNote('older')
    await deleteNote('newer')

    client.applyOps.mockRejectedValueOnce(new Error('Disconnected'))
    await undoBoard('b1')
    expect(noteText()).toEqual([])

    await Promise.all([undoBoard('b1'), undoBoard('b1')])
    expect(noteText()).toEqual(['newer', 'older'])

    client.applyOps.mockRejectedValueOnce(new Error('Disconnected'))
    await redoBoard('b1')
    expect(noteText()).toEqual(['newer', 'older'])

    await redoBoard('b1')
    expect(noteText()).toEqual(['newer'])
    await redoBoard('b1')
    expect(noteText()).toEqual([])
  })

  it('retries an injected capacity refusal after freeing a slot on a 2000-item board', async () => {
    const items = Array.from({ length: CANVAS_MAX_ITEMS_PER_BOARD }, (_, index) =>
      makeNote(`n${index}`)
    )
    const host = openBoard(makeBoard({ items }))
    route(host)
    await deleteNote('n0')
    await host.applyOps('b1', [createNote('extra')])
    client.applyOps.mockRejectedValueOnce(
      Object.assign(new Error('A board holds at most 2000 items.'), { code: 'limit_exceeded' })
    )

    await undoBoard('b1')
    expect(noteText()).not.toContain('n0')
    await host.applyOps('b1', [{ op: 'delete', id: 'fake-1', expectedRev: 1 }])
    await undoBoard('b1')
    expect(noteText()).toContain('n0')
    expect(host.current().items).toHaveLength(2000)
  })

  it.each(['create and delete', 'update'])(
    'retries disconnected undo and redo across unrelated agent edits for %s',
    async (kind) => {
      const host = openBoard(makeBoard({ items: [makeNote('n'), makeNote('agent')] }))
      route(host)
      await (kind === 'update'
        ? applyUserOps('b1', [
            { op: 'update', id: 'n', expectedRev: 1, patch: { markdown: 'updated' } }
          ])
        : deleteNote('n'))

      client.applyOps.mockRejectedValueOnce(new Error('Disconnected'))
      await undoBoard('b1')
      host.agentPatch('agent', { markdown: 'agent edit' })
      await undoBoard('b1')
      expect(noteText()).toContain('n')

      client.applyOps.mockRejectedValueOnce(new Error('Disconnected'))
      await redoBoard('b1')
      host.agentPatch('agent', { markdown: 'later agent edit' })
      await redoBoard('b1')
      expect(noteText().sort()).toEqual(
        kind === 'update' ? ['later agent edit', 'updated'] : ['later agent edit']
      )
    }
  )

  it.each(['undo', 'redo'])(
    'adopts a landed %s create and records its inverse',
    async (direction) => {
      const host = openBoard(makeBoard({ items: direction === 'undo' ? [makeNote('n')] : [] }))
      route(host)
      if (direction === 'undo') {
        await deleteNote('n')
      } else {
        await applyUserOps('b1', [
          { op: 'create', item: { kind: 'note', markdown: 'n', x: 0, y: 0 } }
        ])
        await undoBoard('b1')
      }
      const action = direction === 'undo' ? undoBoard : redoBoard
      host.dropNextFrame()
      client.applyOps.mockImplementationOnce(async (boardId, ops) => {
        await host.applyOps(boardId, ops)
        throw new Error('Response lost')
      })
      await action('b1')
      const [created] = host.current().items
      await action('b1')

      expect(host.current().items).toEqual([
        expect.objectContaining({ id: created.id, markdown: 'n' })
      ])
      expect(noteText()).toEqual(['n'])
      await (direction === 'undo' ? redoBoard : undoBoard)('b1')
      expect(noteText()).toEqual([])
    }
  )

  it('preserves the inverse of a landed batch with both a create and a guarded update', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n'), makeNote('other')] }))
    route(host)
    await applyUserOps('b1', [
      { op: 'delete', id: 'n', expectedRev: 1 },
      { op: 'update', id: 'other', expectedRev: 1, patch: { markdown: 'updated' } }
    ])
    client.applyOps.mockImplementationOnce(async (boardId, ops) => {
      await host.applyOps(boardId, ops)
      throw new Error('Response lost')
    })
    await undoBoard('b1')
    await host.applyOps('b1', [{ op: 'create', item: { ...createNote('n').item, x: 500 } }], {
      kind: 'agent',
      id: 'agent',
      label: null
    })
    await undoBoard('b1')

    expect(host.current().items).toEqual([
      expect.objectContaining({ id: 'other', markdown: 'other' }),
      expect.objectContaining({ id: 'fake-1', markdown: 'n', x: 0 }),
      expect.objectContaining({ id: 'fake-2', markdown: 'n', x: 500 })
    ])
    await redoBoard('b1')
    expect(host.current().items).toEqual([
      expect.objectContaining({ id: 'other', markdown: 'updated' }),
      expect.objectContaining({ id: 'fake-2', markdown: 'n', x: 500 })
    ])
  })

  it('adopts a landed batch whose creates use automatic placement', async () => {
    const host = openBoard(makeBoard({ items: [] }))
    route(host)
    await applyUserOps('b1', [
      { op: 'create', item: { kind: 'note', markdown: 'first' } },
      { op: 'create', item: { kind: 'note', markdown: 'second' } }
    ])
    await undoBoard('b1')
    client.applyOps.mockImplementationOnce(async (boardId, ops) => {
      await host.applyOps(boardId, ops)
      throw new Error('Response lost')
    })
    await redoBoard('b1')
    await redoBoard('b1')
    expect(host.current().items).toEqual([
      expect.objectContaining({ id: 'fake-3', markdown: 'first', x: 0 }),
      expect.objectContaining({ id: 'fake-4', markdown: 'second', x: 280 })
    ])
    await undoBoard('b1')
    expect(noteText()).toEqual([])
  })

  it('retires an ambiguous create with one warning and reaches older undo', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('older'), makeNote('n')] }))
    route(host)
    await applyUserOps('b1', [
      { op: 'update', id: 'older', expectedRev: 1, patch: { markdown: 'updated' } }
    ])
    await deleteNote('n')
    const draft = createNote('n').item
    client.applyOps.mockRejectedValueOnce(new Error('Disconnected'))
    await undoBoard('b1')
    await host.applyOps('b1', [
      { op: 'create', item: draft },
      { op: 'create', item: draft }
    ])
    toast.error.mockClear()
    await undoBoard('b1')
    expect(noteText().sort()).toEqual(['n', 'n', 'updated'])
    expect(toast.error).toHaveBeenCalledTimes(1)
    await undoBoard('b1')
    expect(noteText().sort()).toEqual(['n', 'n', 'older'])
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it('recovers a missing arrow endpoint before retrying an unsent restore', async () => {
    const arrow: CanvasItem = {
      ...makeNote('arrow'),
      kind: 'arrow',
      label: '',
      from: { itemId: 'target' },
      to: { x: 400, y: 60 }
    }
    const host = openBoard(makeBoard({ items: [makeNote('target'), arrow] }))
    route(host)
    await deleteNote('arrow')
    client.applyOps.mockRejectedValueOnce(
      Object.assign(new Error('Disconnected'), { code: 'remote_runtime_unavailable' })
    )
    await undoBoard('b1')
    await host.applyOps('b1', [{ op: 'delete', id: 'target', expectedRev: 1 }])
    toast.error.mockClear()
    await undoBoard('b1')
    expect(host.current().items).toEqual([
      expect.objectContaining({ kind: 'arrow', from: { x: 432, y: 60 } })
    ])
    expect(toast.error).toHaveBeenCalledWith(
      'Items were restored, but some connections could not be restored.'
    )
  })

  it('uses the new alias when an unsent undo crosses redo and another restore', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n')] }))
    route(host)
    await applyUserOps('b1', [
      { op: 'update', id: 'n', expectedRev: 1, patch: { markdown: 'edited' } }
    ])
    await deleteNote('n', 2)
    await undoBoard('b1')
    client.applyOps.mockRejectedValueOnce(new Error('Disconnected'))
    await undoBoard('b1')
    await redoBoard('b1')
    await undoBoard('b1')
    await undoBoard('b1')
    expect(host.current().items).toEqual([expect.objectContaining({ id: 'fake-2', markdown: 'n' })])
  })

  it('keeps the inverse when a delete-only redo landed without a response', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n')] }))
    route(host)
    await deleteNote('n')
    await undoBoard('b1')
    loseResponse(host)
    await redoBoard('b1')
    await redoBoard('b1')
    await undoBoard('b1')
    expect(noteText()).toEqual(['n'])
  })

  it('keeps the inverse when an update-only undo landed without a response', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n')] }))
    route(host)
    await applyUserOps('b1', [
      { op: 'update', id: 'n', expectedRev: 1, patch: { markdown: 'typed text' } }
    ])
    loseResponse(host)
    await undoBoard('b1')
    await undoBoard('b1')
    await redoBoard('b1')
    expect(noteText()).toEqual(['typed text'])
  })

  it('keeps newer edits when a landed update advanced past the expected receipt revision', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n')] }))
    route(host)
    await applyUserOps('b1', [
      { op: 'update', id: 'n', expectedRev: 1, patch: { markdown: 'typed text' } }
    ])
    loseResponse(host)
    await undoBoard('b1')
    host.agentPatch('n', { z: 17 })
    toast.error.mockClear()
    await undoBoard('b1')
    await redoBoard('b1')
    expect(host.current().items).toEqual([expect.objectContaining({ markdown: 'n', z: 17 })])
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it.each([{ kind: 'agent', id: 'a', label: null }, { kind: 'cli' }] as const)(
    'keeps an equivalent $kind item when retrying a user create and its inverse',
    async (actor) => {
      const host = openBoard(makeBoard({ items: [makeNote('n')] }))
      route(host)
      await deleteNote('n')
      client.applyOps.mockRejectedValueOnce(new Error('Disconnected'))
      await undoBoard('b1')
      await host.applyOps('b1', [createNote('n')], actor)
      await undoBoard('b1')
      expect(noteText()).toEqual(['n', 'n'])
      await redoBoard('b1')
      expect(host.current().items).toEqual([
        expect.objectContaining({ id: 'fake-1', author: actor })
      ])
    }
  )

  it.each([1, 2])('retires a landed %i-create step after one result is edited', async (count) => {
    const items = [makeNote('n'), makeNote('m')].slice(0, count)
    const host = openBoard(makeBoard({ items }))
    route(host)
    await applyUserOps(
      'b1',
      items.map(({ id }) => ({ op: 'delete', id, expectedRev: 1 }))
    )
    loseResponse(host)
    await undoBoard('b1')
    host.agentPatch('fake-1', { markdown: 'agent edit' })
    const afterEdit = host.current().items
    toast.error.mockClear()
    await undoBoard('b1')
    await redoBoard('b1')
    expect(host.current().items).toEqual(afterEdit)
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it('adopts two identical creates in receipt order and preserves their inverse', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n'), makeNote('m')] }))
    route(host)
    await applyUserOps('b1', [{ op: 'update', id: 'm', expectedRev: 1, patch: { markdown: 'n' } }])
    await applyUserOps('b1', [
      { op: 'delete', id: 'n', expectedRev: 1 },
      { op: 'delete', id: 'm', expectedRev: 2 }
    ])
    loseResponse(host)
    await undoBoard('b1')
    // A streamed update can reorder the view, even if the draft is unchanged.
    host.agentPatch('fake-1', { markdown: 'n' })
    await undoBoard('b1')
    expect(noteText()).toEqual(['n', 'n'])
    await undoBoard('b1')
    expect(host.current().items).toEqual([
      expect.objectContaining({ id: 'fake-1', markdown: 'm' }),
      expect.objectContaining({ id: 'fake-2', markdown: 'n' })
    ])
    await redoBoard('b1')
    await redoBoard('b1')
    expect(noteText()).toEqual([])
  })

  it.each(['forbidden', 'unknown_failure', 'runtime_error'])(
    'retires a write refused with %s and reaches older undo',
    async (code) => {
      const host = openBoard(makeBoard({ items: [makeNote('n'), makeNote('older')] }))
      route(host)
      await applyUserOps('b1', [
        { op: 'update', id: 'older', expectedRev: 1, patch: { markdown: 'edited' } }
      ])
      await deleteNote('n')
      client.applyOps.mockRejectedValueOnce(Object.assign(new Error('Refused'), { code }))
      await undoBoard('b1')
      await undoBoard('b1')
      expect(noteText()).toEqual(['older'])
      expect(toast.error).toHaveBeenCalledTimes(1)
    }
  )

  it('drops a permanently refused first write so older undo stays reachable', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('older'), makeNote('newer')] }))
    route(host)
    await deleteNote('older')
    await deleteNote('newer')
    client.applyOps.mockRejectedValueOnce(
      Object.assign(new Error('Permanently refused'), { code: 'not_permitted' })
    )

    await undoBoard('b1')
    expect(noteText()).toEqual([])
    await undoBoard('b1')
    expect(noteText()).toEqual(['older'])
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it('does not requeue a rejected write after the board closes', async () => {
    const host = openBoard(makeBoard({ items: [makeNote('n')] }))
    route(host)
    await deleteNote('n')
    const failure = Promise.withResolvers<never>()
    const dispatched = Promise.withResolvers<void>()
    client.applyOps.mockImplementationOnce(() => {
      dispatched.resolve()
      return failure.promise
    })
    const undo = undoBoard('b1')
    const queued = undoBoard('b1')
    await dispatched.promise
    useCanvasStore.getState().applyFrame('b1', { type: 'deleted' })
    failure.reject(new Error('Disconnected'))
    await Promise.all([undo, queued])

    expect(canvasUndoHistory.hasBoard('b1')).toBe(false)
    expect(toast.error).not.toHaveBeenCalled()
  })
})

const createNote = (markdown: string) => ({
  op: 'create' as const,
  item: { kind: 'note' as const, markdown, x: 0, y: 0, w: 200, h: 120 }
})

it('does not undo a creation across an intervening agent edit after restoring its deletion', async () => {
  const host = openBoard(makeBoard({ items: [] }))
  route(host)
  await applyUserOps('b1', [createNote('original')])
  host.agentPatch('fake-1', { markdown: 'agent edit' })
  await applyUserOps('b1', [{ op: 'delete', id: 'fake-1', expectedRev: 2 }])

  await undoBoard('b1')
  await undoBoard('b1')

  expect(host.current().items).toEqual([
    expect.objectContaining({ id: 'fake-2', markdown: 'agent edit' })
  ])
  expect(toast.error).toHaveBeenCalledTimes(1)
})
