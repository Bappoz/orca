import { describe, expect, it } from 'vitest'
import type { CanvasItemPatch, CanvasOp } from '../../../shared/canvas/canvas-ops'
import { CanvasService } from './canvas-service'
import { memoryCanvasStore } from './canvas.test-fixture'

function setup() {
  const { store } = memoryCanvasStore()
  let id = 0
  const svc = new CanvasService({
    store: () => store,
    readRun: () => null,
    now: () => 10,
    newId: (prefix) => `${prefix}${++id}`
  })
  const board = svc.createBoard({ kind: 'user' }, { name: 'Ink' })
  const apply = (ops: CanvasOp[]) => svc.apply({ kind: 'user' }, board.id, ops)
  return { svc, board, apply }
}

describe('ink host', () => {
  it('accepts 2000 points but refuses 2001 points before writing anything', async () => {
    const { svc, board, apply } = setup()
    const points = Array.from({ length: 2000 }, (): [number, number] => [0, 0])
    await apply([{ op: 'create', item: { kind: 'ink', points } }])
    await expect(
      apply([{ op: 'create', item: { kind: 'ink', points: [...points, [1, 1]] } }])
    ).rejects.toThrow(/points/)
    expect(svc.getBoard(board.id).items).toHaveLength(1)
  })

  it('refuses a create past 100000 board points atomically and frees capacity on delete', async () => {
    const { svc, board, apply } = setup()
    const points = Array.from({ length: 2000 }, (): [number, number] => [0, 0])
    await apply(Array.from({ length: 50 }, () => ({ op: 'create', item: { kind: 'ink', points } })))
    const full = structuredClone(svc.getBoard(board.id))
    const extra: CanvasOp[] = [
      { op: 'create', item: { kind: 'note', markdown: 'discard me' } },
      { op: 'create', item: { kind: 'ink', points: [[0, 0]] } }
    ]
    await expect(apply(extra)).rejects.toThrow(expect.objectContaining({ code: 'limit_exceeded' }))
    expect(svc.getBoard(board.id)).toEqual(full)
    await apply([
      { op: 'delete', id: full.items[0].id, expectedRev: 1 },
      { op: 'create', item: { kind: 'ink', points } }
    ])
    expect(svc.getBoard(board.id).items).toHaveLength(50)
  })

  it('refuses points and size patches but allows ink movement and styling', async () => {
    const { svc, board, apply } = setup()
    await apply([
      {
        op: 'create',
        item: {
          kind: 'ink',
          points: [
            [0, 0],
            [10, 20]
          ]
        }
      }
    ])
    const id = svc.getBoard(board.id).items[0].id
    const patches: CanvasItemPatch[] = [{ points: [[1, 2]] }, { w: 500 }, { h: 500 }]
    for (const patch of patches) {
      await expect(apply([{ op: 'update', id, expectedRev: 1, patch }])).rejects.toThrow(
        expect.objectContaining({ code: 'invalid_argument' })
      )
    }
    await apply([
      { op: 'update', id, expectedRev: 1, patch: { x: 50, y: 60, stroke: 'blue', strokeWidth: 4 } }
    ])
    expect(svc.getBoard(board.id).items[0]).toMatchObject({
      x: 50,
      y: 60,
      w: 10,
      h: 20,
      points: [
        [0, 0],
        [10, 20]
      ],
      stroke: 'blue',
      strokeWidth: 4
    })
  })
  it('rounds fractional ink bounds and pressure and recreates stored geometry exactly', async () => {
    const { svc, board, apply } = setup()
    await apply([
      {
        op: 'create',
        item: {
          kind: 'ink',
          x: 100.12345,
          y: 200.45678,
          w: 999,
          h: 999,
          points: [
            [0.1, 20.4, 0.23456],
            [30.4, -5.1, 0.87654]
          ],
          stroke: 'red',
          strokeWidth: 8
        }
      }
    ])
    const stored = svc.getBoard(board.id).items[0]
    if (stored.kind !== 'ink') {
      throw new Error('Expected the created ink item')
    }
    expect(stored).toMatchObject({
      kind: 'ink',
      x: 100.22,
      y: 195.36,
      w: 30.3,
      h: 25.5,
      points: [
        [0, 25.5, 0.23],
        [30.3, 0, 0.88]
      ],
      stroke: 'red',
      strokeWidth: 8
    })
    await apply([{ op: 'create', item: stored }])
    expect(svc.getBoard(board.id).items[1]).toMatchObject({
      x: 100.22,
      y: 195.36,
      w: 30.3,
      h: 25.5,
      points: [
        [0, 25.5, 0.23],
        [30.3, 0, 0.88]
      ]
    })
  })

  it('places a dot at the draft origin rather than beside existing items', async () => {
    const { svc, board, apply } = setup()
    await apply([{ op: 'create', item: { kind: 'note', markdown: 'n', x: 800, y: 900 } }])
    await apply([{ op: 'create', item: { kind: 'ink', points: [[4, -2]] } }])
    expect(svc.getBoard(board.id).items[1]).toMatchObject({
      x: 4,
      y: -2,
      w: 1,
      h: 1,
      points: [[0, 0]]
    })
  })

  it('stamps v2 only after ink and never lowers it after deletion', async () => {
    const { svc, board, apply } = setup()
    expect(board.schemaVersion).toBe(1)
    await apply([{ op: 'create', item: { kind: 'note', markdown: 'n' } }])
    expect(svc.getBoard(board.id).schemaVersion).toBe(1)
    await apply([{ op: 'create', item: { kind: 'ink', points: [[0, 0]] } }])
    expect(svc.getBoard(board.id).schemaVersion).toBe(2)
    const ink = svc.getBoard(board.id).items[1]
    await apply([{ op: 'delete', id: ink.id, expectedRev: 1 }])
    expect(svc.getBoard(board.id).schemaVersion).toBe(2)
  })
})
