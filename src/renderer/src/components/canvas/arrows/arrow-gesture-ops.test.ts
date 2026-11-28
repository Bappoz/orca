import { describe, expect, it } from 'vitest'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { makeNote, makeFrame } from '../state/canvas-board.test-fixture'
import { arrowBodyDragOp, arrowCreateOp, arrowEndOp, arrowTarget } from './arrow-gesture-ops'

const arrow: Extract<CanvasItem, { kind: 'arrow' }> = {
  ...makeNote('a', 3),
  kind: 'arrow',
  label: '',
  from: { x: 0, y: 0 },
  to: { x: 100, y: 0 }
}

describe('arrow gestures', () => {
  it('does not write a stationary body drag', () => {
    expect(arrowBodyDragOp(arrow, { x: 0, y: 0 })).toBeNull()
  })
  it('chooses the topmost item, skips arrows and only hits frame borders in screen units', () => {
    const items: CanvasItem[] = [
      makeFrame('f'),
      makeNote('low'),
      { ...makeNote('top'), z: 2 },
      { ...arrow, z: 9 }
    ]
    expect(arrowTarget(items, { x: 50, y: 50 }, 1)).toEqual({ itemId: 'top' })
    expect(arrowTarget([makeFrame('f')], { x: 100, y: 100 }, 1)).toEqual({ x: 100, y: 100 })
    expect(arrowTarget([makeFrame('f')], { x: 10, y: 100 }, 1)).toEqual({ itemId: 'f' })
    expect(arrowTarget([makeFrame('f')], { x: 10, y: 100 }, 4)).toEqual({ x: 10, y: 100 })
    expect(arrowTarget([makeFrame('f')], { x: 40, y: 100 }, 0.25)).toEqual({ itemId: 'f' })
  })

  it('drops short drags and same-item bindings; creates one arrow otherwise', () => {
    expect(
      arrowCreateOp({ x: 0, y: 0 }, { x: 7, y: 0 }, { x: 0, y: 0 }, { x: 7, y: 0 }, 1)
    ).toBeNull()
    expect(
      arrowCreateOp({ itemId: 'n' }, { itemId: 'n' }, { x: 0, y: 0 }, { x: 100, y: 0 }, 1)
    ).toBeNull()
    expect(
      arrowCreateOp({ itemId: 'n' }, { x: 100, y: 0 }, { x: 0, y: 0 }, { x: 100, y: 0 }, 1)
    ).toEqual({
      op: 'create',
      item: { kind: 'arrow', from: { itemId: 'n' }, to: { x: 100, y: 0 }, label: '' }
    })
  })

  it('rebinds or frees exactly one end using its captured revision, refusing locks and same-item ends', () => {
    expect(arrowEndOp(arrow, 'to', { itemId: 'n' })).toEqual({
      op: 'update',
      id: 'a',
      expectedRev: 3,
      patch: { to: { itemId: 'n' } }
    })
    expect(arrowEndOp({ ...arrow, to: { itemId: 'n' } }, 'to', { x: -20, y: 30 })).toEqual({
      op: 'update',
      id: 'a',
      expectedRev: 3,
      patch: { to: { x: -20, y: 30 } }
    })
    expect(arrowEndOp({ ...arrow, from: { itemId: 'n' } }, 'to', { itemId: 'n' })).toBeNull()
    expect(arrowEndOp({ ...arrow, locked: true }, 'to', { itemId: 'n' })).toBeNull()
  })
})
