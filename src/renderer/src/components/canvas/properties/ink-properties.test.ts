import { describe, expect, it } from 'vitest'
import { makeInk } from '../ink/ink-item.test-fixture'
import { makeFrame, makeNote } from '../state/canvas-board.test-fixture'
import { colorOps, strokeOps, strokeWidthOps } from './properties-bar-actions'

describe('ink property operations', () => {
  it('styles unlocked ink without filling it or changing locked strokes', () => {
    const items = [
      makeInk('ink', { rev: 7 }),
      makeInk('locked', { rev: 8, locked: true }),
      makeNote('note', 3)
    ]
    expect(strokeOps(items, 'blue')).toEqual([
      { op: 'update', id: 'ink', expectedRev: 7, patch: { stroke: 'blue' } }
    ])
    expect(colorOps(items, 'green')).toEqual([
      { op: 'update', id: 'note', expectedRev: 3, patch: { color: 'green' } }
    ])
  })

  it('changes width only on unlocked ink at its own revision', () => {
    expect(
      strokeWidthOps(
        [
          makeInk('ink', { rev: 7 }),
          makeInk('locked', { locked: true }),
          makeFrame('frame'),
          makeNote('note')
        ],
        8
      )
    ).toEqual([{ op: 'update', id: 'ink', expectedRev: 7, patch: { strokeWidth: 8 } }])
  })
})
