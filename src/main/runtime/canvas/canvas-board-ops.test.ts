import { describe, expect, it } from 'vitest'
import {
  CANVAS_MAX_ITEMS_PER_BOARD,
  CANVAS_MAX_OPS_PER_APPLY,
  type CanvasBoard,
  type CanvasItem
} from '../../../shared/canvas/canvas-model'
import type { CanvasActor, CanvasItemDraft, CanvasOp } from '../../../shared/canvas/canvas-ops'
import { applyCanvasOps } from './canvas-board-ops'

const USER: CanvasActor = { kind: 'user' }
const agentA: CanvasActor = { kind: 'agent', id: 'pane-a', label: null }
const agentB: CanvasActor = { kind: 'agent', id: 'pane-b', label: null }

function seq(prefix: string): () => string {
  let next = 0
  return () => `${prefix}${++next}`
}

const deps = () => ({ now: 10, newItemId: seq('ci_') })

function emptyBoard(): CanvasBoard {
  return {
    schemaVersion: 1,
    id: 'cb_1',
    name: 'B',
    createdAt: 1,
    updatedAt: 1,
    rev: 1,
    defaultWorkspace: null,
    agentsMayEditUserItems: false,
    runs: [],
    pins: {},
    items: []
  }
}

function note(markdown: string): Extract<CanvasItemDraft, { kind: 'note' }> {
  return { kind: 'note', markdown, color: 'default' }
}

function noteItem(id: string): CanvasItem {
  return {
    id,
    kind: 'note',
    markdown: id,
    color: 'default',
    x: 0,
    y: 0,
    w: 240,
    h: 160,
    z: 0,
    frameId: null,
    author: { kind: 'user' },
    createdAt: 1,
    updatedAt: 1,
    rev: 1
  }
}

describe('applyCanvasOps', () => {
  it('refuses a stale rev and leaves the item as the first writer left it', () => {
    const d = deps()
    const { board: b1, upserted } = applyCanvasOps(
      emptyBoard(),
      [{ op: 'create', item: note('v0') }],
      USER,
      d
    )
    const id = upserted[0].id
    const { board: b2 } = applyCanvasOps(
      b1,
      [{ op: 'update', id, expectedRev: 1, patch: { markdown: 'v1' } }],
      USER,
      d
    )
    expect(() =>
      applyCanvasOps(b2, [{ op: 'update', id, expectedRev: 1, patch: { markdown: 'v2' } }], USER, d)
    ).toThrow(expect.objectContaining({ code: 'stale_rev' }))
    expect(b2.items[0]).toMatchObject({ markdown: 'v1', rev: 2 })
  })

  it('discards the whole batch when an agent touches a user item without permission', () => {
    const d = deps()
    const { board, upserted } = applyCanvasOps(
      emptyBoard(),
      [{ op: 'create', item: note('mine') }],
      USER,
      d
    )
    const ops: CanvasOp[] = [
      { op: 'create', item: note('agent note') },
      { op: 'delete', id: upserted[0].id, expectedRev: 1 }
    ]
    expect(() => applyCanvasOps(board, ops, agentA, d)).toThrow(
      expect.objectContaining({ code: 'not_permitted' })
    )
    expect(board.items).toHaveLength(1)
  })

  it('lets the agent edit user items once the board allows it, and its own items always', () => {
    const d = deps()
    const { board, upserted } = applyCanvasOps(
      { ...emptyBoard(), agentsMayEditUserItems: true },
      [{ op: 'create', item: note('mine') }],
      USER,
      d
    )
    const edited = applyCanvasOps(
      board,
      [{ op: 'update', id: upserted[0].id, expectedRev: 1, patch: { markdown: 'edited' } }],
      agentA,
      d
    ).upserted[0]
    expect(edited).toMatchObject({ markdown: 'edited', author: { kind: 'user' } })

    const own = applyCanvasOps(emptyBoard(), [{ op: 'create', item: note('a') }], agentA, d)
    const id = own.upserted[0].id
    expect(
      applyCanvasOps(own.board, [{ op: 'delete', id, expectedRev: 1 }], agentA, d).removed
    ).toEqual([id])
    expect(() =>
      applyCanvasOps(own.board, [{ op: 'delete', id, expectedRev: 1 }], agentB, d)
    ).toThrow(expect.objectContaining({ code: 'not_permitted' }))
  })

  it('lets an unverified cli create but never update', () => {
    const d = deps()
    const { board, upserted } = applyCanvasOps(
      emptyBoard(),
      [{ op: 'create', item: note('x') }],
      { kind: 'cli' },
      d
    )
    expect(upserted[0].author).toEqual({ kind: 'cli' })
    expect(() =>
      applyCanvasOps(
        board,
        [{ op: 'delete', id: upserted[0].id, expectedRev: 1 }],
        { kind: 'cli' },
        d
      )
    ).toThrow(expect.objectContaining({ code: 'not_permitted' }))
  })

  it('enforces item and batch limits', () => {
    const d = deps()
    const full = {
      ...emptyBoard(),
      items: Array.from({ length: CANVAS_MAX_ITEMS_PER_BOARD }, (_, i) => noteItem(`ci_x${i}`))
    }
    expect(() => applyCanvasOps(full, [{ op: 'create', item: note('one more') }], USER, d)).toThrow(
      expect.objectContaining({ code: 'limit_exceeded' })
    )
    const many = Array.from({ length: CANVAS_MAX_OPS_PER_APPLY + 1 }, () => ({
      op: 'create' as const,
      item: note('n')
    }))
    expect(() => applyCanvasOps(emptyBoard(), many, USER, d)).toThrow(
      expect.objectContaining({ code: 'limit_exceeded' })
    )
  })

  it('places a new item right of the others and refuses a patch field its kind lacks', () => {
    const d = deps()
    const { board } = applyCanvasOps(
      emptyBoard(),
      [{ op: 'create', item: { ...note('a'), x: 100, y: 50 } }],
      USER,
      d
    )
    const { upserted } = applyCanvasOps(board, [{ op: 'create', item: note('b') }], USER, d)
    expect(upserted[0]).toMatchObject({
      x: 380,
      y: 50,
      w: 240,
      h: 160,
      z: 1,
      rev: 1,
      createdAt: 10
    })
    expect(() =>
      applyCanvasOps(
        board,
        [{ op: 'update', id: board.items[0].id, expectedRev: 1, patch: { title: 'nope' } }],
        USER,
        d
      )
    ).toThrow(expect.objectContaining({ code: 'invalid_argument' }))
  })

  it('opens a comment thread with the writer, lets anyone reply and only its opener resolve', () => {
    const d = deps()
    const opened = applyCanvasOps(
      emptyBoard(),
      [{ op: 'create', item: { kind: 'comment', body: 'why?' } }],
      agentA,
      d
    )
    const id = opened.upserted[0].id
    expect(opened.upserted[0]).toMatchObject({
      kind: 'comment',
      resolved: false,
      thread: [{ author: agentA, body: 'why?', createdAt: 10 }]
    })
    const replied = applyCanvasOps(
      opened.board,
      [{ op: 'comment-reply', id, body: 'because' }],
      agentB,
      d
    )
    expect(replied.upserted[0]).toMatchObject({
      rev: 2,
      thread: [{ body: 'why?' }, { body: 'because' }]
    })
    expect(() =>
      applyCanvasOps(replied.board, [{ op: 'comment-resolve', id, resolved: true }], agentB, d)
    ).toThrow(expect.objectContaining({ code: 'not_permitted' }))
    expect(
      applyCanvasOps(replied.board, [{ op: 'comment-resolve', id, resolved: true }], agentA, d)
        .upserted[0]
    ).toMatchObject({ resolved: true, rev: 3 })
  })

  it('refuses an agent reply or resolve on a locked comment and still lets the user', () => {
    const d = deps()
    const opened = applyCanvasOps(
      emptyBoard(),
      [{ op: 'create', item: { kind: 'comment', body: 'why?' } }],
      agentA,
      d
    )
    const locked: CanvasBoard = {
      ...opened.board,
      items: opened.board.items.map((item) => ({ ...item, locked: true }))
    }
    const id = opened.upserted[0].id
    const reply: CanvasOp = { op: 'comment-reply', id, body: 'hi' }
    const resolve: CanvasOp = { op: 'comment-resolve', id, resolved: true }
    for (const op of [reply, resolve]) {
      expect(() => applyCanvasOps(locked, [op], agentA, d)).toThrow(
        expect.objectContaining({ code: 'not_permitted' })
      )
      expect(() => applyCanvasOps(locked, [op], agentB, d)).toThrow(
        expect.objectContaining({ code: 'not_permitted' })
      )
    }
    expect(applyCanvasOps(locked, [reply], USER, d).upserted[0]).toMatchObject({ rev: 2 })
    expect(applyCanvasOps(locked, [resolve], USER, d).upserted[0]).toMatchObject({ resolved: true })
  })

  it('keeps pins for the user only and bumps the board rev once per apply', () => {
    const d = deps()
    const pinned = applyCanvasOps(
      emptyBoard(),
      [{ op: 'pin', nodeId: 'pane:p1', position: { x: 5, y: 6 } }],
      USER,
      d
    )
    expect(pinned.board).toMatchObject({ rev: 2, pins: { 'pane:p1': { x: 5, y: 6 } } })
    expect(() =>
      applyCanvasOps(emptyBoard(), [{ op: 'pin', nodeId: 'n', position: null }], agentA, d)
    ).toThrow(expect.objectContaining({ code: 'not_permitted' }))
  })

  it('keeps an agent the author of its items after its pane moves to another tab', () => {
    const d = deps()
    const leaf = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const before: CanvasActor = { kind: 'agent', id: `tab_1:${leaf}`, label: null }
    const after: CanvasActor = { kind: 'agent', id: `tab_2:${leaf}`, label: null }
    const opened = applyCanvasOps(
      emptyBoard(),
      [
        { op: 'create', item: note('mine') },
        { op: 'create', item: { kind: 'comment', body: 'q' } }
      ],
      before,
      d
    )
    const [noteId, commentId] = opened.upserted.map((item) => item.id)
    const moved = applyCanvasOps(
      opened.board,
      [
        { op: 'delete', id: noteId, expectedRev: 1 },
        { op: 'comment-resolve', id: commentId, resolved: true }
      ],
      after,
      d
    )
    expect(moved.removed).toEqual([noteId])
    expect(moved.upserted[0]).toMatchObject({ resolved: true })
  })
  describe('style fields and the lock', () => {
    const frameDraft: CanvasItemDraft = { kind: 'frame', title: 'F' }

    function boardWithKinds(): { board: CanvasBoard; ids: string[] } {
      const { board, upserted } = applyCanvasOps(
        emptyBoard(),
        [
          { op: 'create', item: frameDraft },
          { op: 'create', item: { kind: 'text', text: 't' } },
          { op: 'create', item: { kind: 'shape', shape: 'rectangle' } },
          { op: 'create', item: note('n') }
        ],
        USER,
        deps()
      )
      return { board, ids: upserted.map((item) => item.id) }
    }

    it('patches locked, color and stroke for the user and can unlock', () => {
      const { board, ids } = boardWithKinds()
      const [frameId, textId, shapeId, noteId] = ids
      const styled = applyCanvasOps(
        board,
        [
          { op: 'update', id: frameId, expectedRev: 1, patch: { color: 'blue', stroke: 'red' } },
          { op: 'update', id: textId, expectedRev: 1, patch: { color: 'green' } },
          { op: 'update', id: shapeId, expectedRev: 1, patch: { stroke: 'purple' } },
          { op: 'update', id: noteId, expectedRev: 1, patch: { locked: true } }
        ],
        USER,
        deps()
      )
      expect(styled.upserted).toMatchObject([
        { color: 'blue', stroke: 'red' },
        { color: 'green' },
        { stroke: 'purple' },
        { locked: true }
      ])
      const unlocked = applyCanvasOps(
        styled.board,
        [{ op: 'update', id: noteId, expectedRev: 2, patch: { locked: false } }],
        USER,
        deps()
      )
      expect(unlocked.upserted[0]).toMatchObject({ locked: false, rev: 3 })
    })

    it('refuses an agent update or delete of a locked item and changes nothing', () => {
      const { board: created } = applyCanvasOps(
        emptyBoard(),
        [{ op: 'create', item: { ...note('mine'), locked: true } }],
        agentA,
        deps()
      )
      const target = created.items[0]
      expect(target).toMatchObject({ locked: true })
      for (const op of [
        { op: 'update', id: target.id, expectedRev: 1, patch: { markdown: 'x' } },
        { op: 'update', id: target.id, expectedRev: 1, patch: { locked: false } },
        { op: 'delete', id: target.id, expectedRev: 1 }
      ] satisfies CanvasOp[]) {
        expect(() => applyCanvasOps(created, [op], agentA, deps())).toThrow(
          expect.objectContaining({ code: 'not_permitted' })
        )
      }
      expect(created.items[0]).toEqual(target)
      const byUser = applyCanvasOps(
        created,
        [{ op: 'delete', id: target.id, expectedRev: 1 }],
        USER,
        deps()
      )
      expect(byUser.removed).toEqual([target.id])
    })

    it('refuses a style field its kind lacks', () => {
      const { board, ids } = boardWithKinds()
      const [, textId, , noteId] = ids
      for (const [id, patch] of [
        [noteId, { stroke: 'red' }],
        [textId, { stroke: 'red' }]
      ] as const) {
        expect(() =>
          applyCanvasOps(board, [{ op: 'update', id, expectedRev: 1, patch }], USER, deps())
        ).toThrow(expect.objectContaining({ code: 'invalid_argument' }))
      }
    })
  })
})
