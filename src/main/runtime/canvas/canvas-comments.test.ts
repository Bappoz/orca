import { describe, expect, it } from 'vitest'
import { CanvasBoardSchema } from '../../../shared/canvas/canvas-model'
import type { CanvasActor, CanvasOp } from '../../../shared/canvas/canvas-ops'
import { applyCanvasOps } from './canvas-board-ops'
import { CanvasService } from './canvas-service'
import { boardWith, memoryCanvasStore } from './canvas.test-fixture'

const USER: CanvasActor = { kind: 'user' }

function setup() {
  let next = 0
  const deps = { now: 10, newItemId: () => `ci_${++next}` }
  const board = applyCanvasOps(
    boardWith([], 'cb_comments'),
    [
      { op: 'create', item: { kind: 'note', markdown: 'target', x: -20, y: 30, w: 100 } },
      { op: 'create', item: { kind: 'frame', title: 'F' } },
      { op: 'create', item: { kind: 'arrow', from: { x: 0, y: 0 }, to: { x: 1, y: 1 } } },
      { op: 'create', item: { kind: 'comment', body: 'free' } }
    ],
    USER,
    deps
  ).board
  return { board, deps }
}

describe('comment host', () => {
  it('refuses missing, arrow, comment and self attachment on create and update', () => {
    const { board, deps } = setup()
    for (const attachedTo of ['ci_missing', 'ci_3', 'ci_4']) {
      const attempts: CanvasOp[] = [
        { op: 'create', item: { kind: 'comment', body: 'attached', attachedTo } },
        { op: 'update', id: 'ci_4', expectedRev: 1, patch: { attachedTo } }
      ]
      for (const op of attempts) {
        expect(() => applyCanvasOps(board, [op], USER, deps)).toThrow(
          expect.objectContaining({ code: 'invalid_argument' })
        )
      }
    }
  })

  it('places attached creates at the target corner, keeps explicit coordinates and clears frames', () => {
    const { board, deps } = setup()
    const result = applyCanvasOps(
      board,
      [
        {
          op: 'create',
          item: { kind: 'comment', body: 'attached', attachedTo: 'ci_1', frameId: 'ci_2' }
        },
        {
          op: 'create',
          item: { kind: 'comment', body: 'positioned', attachedTo: 'ci_1', x: 7, y: 8 }
        }
      ],
      USER,
      deps
    )
    expect(result.upserted).toMatchObject([
      { attachedTo: 'ci_1', frameId: null, x: 80, y: 30 },
      { attachedTo: 'ci_1', frameId: null, x: 7, y: 8 }
    ])
    const updated = applyCanvasOps(
      board,
      [
        { op: 'update', id: 'ci_4', expectedRev: 1, patch: { attachedTo: 'ci_1', frameId: 'ci_2' } }
      ],
      USER,
      deps
    ).board
    expect(updated.items[3]).toMatchObject({ attachedTo: 'ci_1', frameId: null })
    const framed = applyCanvasOps(
      updated,
      [{ op: 'update', id: 'ci_4', expectedRev: 2, patch: { frameId: 'ci_2' } }],
      USER,
      deps
    ).board
    expect(framed.items[3]).toMatchObject({ attachedTo: 'ci_1', frameId: null })
    expect(
      applyCanvasOps(
        framed,
        [{ op: 'update', id: 'ci_4', expectedRev: 3, patch: { attachedTo: null, x: 80, y: 30 } }],
        USER,
        deps
      ).upserted[0]
    ).toMatchObject({ attachedTo: null, x: 80, y: 30 })
  })

  it('leaves attachments dangling on target deletion and permits moving or detaching them', () => {
    const { board, deps } = setup()
    const attached = applyCanvasOps(
      board,
      [{ op: 'update', id: 'ci_4', expectedRev: 1, patch: { attachedTo: 'ci_1' } }],
      USER,
      deps
    ).board
    const deleted = applyCanvasOps(
      attached,
      [{ op: 'delete', id: 'ci_1', expectedRev: 1 }],
      USER,
      deps
    )
    expect(deleted.upserted).toEqual([])
    expect(deleted.board.items.find((item) => item.id === 'ci_4')).toMatchObject({
      attachedTo: 'ci_1'
    })
    expect(
      applyCanvasOps(
        deleted.board,
        [{ op: 'update', id: 'ci_4', expectedRev: 2, patch: { x: 42 } }],
        USER,
        deps
      ).upserted[0]
    ).toMatchObject({ attachedTo: 'ci_1', x: 42 })
  })

  it('refuses reply 201 atomically while still loading longer stored threads', () => {
    const { board, deps } = setup()
    const filled = applyCanvasOps(
      board,
      Array.from({ length: 199 }, (): CanvasOp => ({
        op: 'comment-reply',
        id: 'ci_4',
        body: 'reply'
      })),
      USER,
      deps
    ).board
    expect(() =>
      applyCanvasOps(
        filled,
        [
          { op: 'create', item: { kind: 'note', markdown: 'must not persist' } },
          { op: 'comment-reply', id: 'ci_4', body: 'overflow' }
        ],
        USER,
        deps
      )
    ).toThrow(expect.objectContaining({ code: 'limit_exceeded' }))
    expect(filled.items).toHaveLength(4)
    const thread = filled.items.find((item) => item.kind === 'comment')
    if (thread?.kind !== 'comment') {
      throw new Error('Missing comment')
    }
    expect(thread.thread).toHaveLength(200)
    expect(
      CanvasBoardSchema.parse({
        ...filled,
        items: [{ ...thread, thread: [...thread.thread, thread.thread[0]] }]
      }).items
    ).toHaveLength(1)
  })

  it('refuses comment arrow endpoints on both ends for create and update', () => {
    const { board, deps } = setup()
    const attempts: CanvasOp[] = [
      { op: 'create', item: { kind: 'arrow', from: { itemId: 'ci_4' }, to: { x: 0, y: 0 } } },
      { op: 'create', item: { kind: 'arrow', from: { x: 0, y: 0 }, to: { itemId: 'ci_4' } } },
      { op: 'update', id: 'ci_3', expectedRev: 1, patch: { from: { itemId: 'ci_4' } } },
      { op: 'update', id: 'ci_3', expectedRev: 1, patch: { to: { itemId: 'ci_4' } } }
    ]
    for (const op of attempts) {
      expect(() => applyCanvasOps(board, [op], USER, deps)).toThrow(
        expect.objectContaining({ code: 'invalid_argument' })
      )
    }
  })

  it('duplicates attachments to copied target ids', async () => {
    const { store } = memoryCanvasStore()
    let next = 0
    const svc = new CanvasService({
      store: () => store,
      readRun: () => null,
      now: () => 10,
      newId: (prefix) => `${prefix}${++next}`
    })
    const source = svc.createBoard(USER, { name: 'Source' })
    await svc.apply(USER, source.id, [{ op: 'create', item: { kind: 'note', markdown: 'target' } }])
    await svc.apply(USER, source.id, [
      { op: 'create', item: { kind: 'comment', body: 'attached', attachedTo: 'ci_2' } }
    ])
    const copy = await svc.duplicateBoard(USER, source.id)
    expect(copy.items[0].id).toBe('ci_5')
    expect(copy.items[1]).toMatchObject({ id: 'ci_6', attachedTo: 'ci_5' })
  })
})
