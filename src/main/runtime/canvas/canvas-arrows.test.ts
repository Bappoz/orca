import { describe, expect, it } from 'vitest'
import { CanvasBoardSchema } from '../../../shared/canvas/canvas-model'
import type { CanvasActor, CanvasOp } from '../../../shared/canvas/canvas-ops'
import { applyCanvasOps } from './canvas-board-ops'
import { boardWith } from './canvas.test-fixture'

function setup() {
  let id = 0
  const actor: CanvasActor = { kind: 'user' }
  return {
    board: boardWith([], 'cb_arrows'),
    deps: { now: 10, newItemId: () => `ci_${++id}` },
    actor
  }
}

describe('arrow host', () => {
  it('preserves frame membership in arrow create drafts without changing endpoint geometry', () => {
    const { board, deps, actor } = setup()
    const framed = applyCanvasOps(
      board,
      [{ op: 'create', item: { kind: 'frame', title: 'F' } }],
      actor,
      deps
    ).board
    const result = applyCanvasOps(
      framed,
      [
        {
          op: 'create',
          item: { kind: 'arrow', frameId: 'ci_1', from: { x: 10, y: 20 }, to: { x: 200, y: 20 } }
        }
      ],
      actor,
      deps
    )
    expect(result.board.items[1]).toMatchObject({
      frameId: 'ci_1',
      x: 0,
      y: 0,
      from: { x: 10, y: 20 }
    })
  })
  it('reads a v1 arrow without style fields and retains its version on update', () => {
    const { board, deps, actor } = setup()
    const created = applyCanvasOps(
      board,
      [
        {
          op: 'create',
          item: {
            kind: 'arrow',
            from: { x: -5, y: 3 },
            to: { x: 40, y: 50 }
          }
        }
      ],
      actor,
      deps
    ).board
    const stored = CanvasBoardSchema.parse(created)
    expect(stored.items[0]).toMatchObject({ kind: 'arrow', label: '', from: { x: -5, y: 3 } })
    expect(stored.items[0]).not.toHaveProperty('strokeWidth')
    expect(
      applyCanvasOps(
        stored,
        [{ op: 'update', id: 'ci_1', expectedRev: 1, patch: { label: 'next' } }],
        actor,
        deps
      ).board.schemaVersion
    ).toBe(1)
  })

  it('persists style and heads on create and patch without changing board version', () => {
    const { board, deps, actor } = setup()
    const created = applyCanvasOps(
      board,
      [
        {
          op: 'create',
          item: {
            kind: 'arrow',
            from: { x: 0, y: 0 },
            to: { x: 10, y: 20 },
            stroke: 'red',
            strokeWidth: 4,
            startHead: 'arrow',
            endHead: 'none'
          }
        }
      ],
      actor,
      deps
    ).board
    expect(created.items[0]).toMatchObject({
      stroke: 'red',
      strokeWidth: 4,
      startHead: 'arrow',
      endHead: 'none'
    })
    const updated = applyCanvasOps(
      created,
      [
        {
          op: 'update',
          id: 'ci_1',
          expectedRev: 1,
          patch: { stroke: 'blue', strokeWidth: 8, startHead: 'none', endHead: 'arrow' }
        }
      ],
      actor,
      deps
    ).board
    expect(updated.items[0]).toMatchObject({
      stroke: 'blue',
      strokeWidth: 8,
      startHead: 'none',
      endHead: 'arrow',
      rev: 2
    })
    expect(updated.schemaVersion).toBe(1)
    expect(
      applyCanvasOps(
        { ...created, schemaVersion: 2 },
        [{ op: 'update', id: 'ci_1', expectedRev: 1, patch: { strokeWidth: 2 } }],
        actor,
        deps
      ).board.schemaVersion
    ).toBe(2)
  })

  it('refuses binding either end to an arrow on create or update atomically', () => {
    const { board, deps, actor } = setup()
    const created = applyCanvasOps(
      board,
      [
        {
          op: 'create',
          item: {
            kind: 'arrow',
            from: { x: 0, y: 0 },
            to: { x: 10, y: 20 }
          }
        },
        { op: 'create', item: { kind: 'note', markdown: 'target' } }
      ],
      actor,
      deps
    ).board
    const attempts: CanvasOp[] = [
      { op: 'create', item: { kind: 'arrow', from: { itemId: 'ci_1' }, to: { x: 1, y: 2 } } },
      { op: 'create', item: { kind: 'arrow', from: { x: 1, y: 2 }, to: { itemId: 'ci_1' } } },
      { op: 'update', id: 'ci_1', expectedRev: 1, patch: { from: { itemId: 'ci_1' } } }
    ]
    const second = applyCanvasOps(
      created,
      [
        {
          op: 'create',
          item: {
            kind: 'arrow',
            from: { itemId: 'ci_2' },
            to: { x: 1, y: 2 }
          }
        }
      ],
      actor,
      deps
    ).board
    attempts.push({ op: 'update', id: 'ci_3', expectedRev: 1, patch: { to: { itemId: 'ci_1' } } })
    const before = structuredClone(second)
    for (const op of attempts) {
      expect(() => applyCanvasOps(second, [op], actor, deps)).toThrow(
        expect.objectContaining({ code: 'invalid_argument' })
      )
      expect(second).toEqual(before)
    }
  })
})
