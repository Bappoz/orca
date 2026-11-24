import { describe, expect, it } from 'vitest'
import { makeFrame } from '../state/canvas-board.test-fixture'
import { whiteboardCreateOp } from './place-whiteboard-item'

const point = { x: 10, y: 20 }

describe('whiteboardCreateOp', () => {
  it('creates a note at the clicked point', () => {
    expect(whiteboardCreateOp('note', point, 'rectangle', [])).toEqual({
      op: 'create',
      item: { kind: 'note', x: 10, y: 20, markdown: '' }
    })
  })

  it('creates text at the clicked point', () => {
    expect(whiteboardCreateOp('text', point, 'rectangle', [])).toEqual({
      op: 'create',
      item: { kind: 'text', x: 10, y: 20, text: '' }
    })
  })

  it('creates the selected shape variant at the clicked point', () => {
    expect(whiteboardCreateOp('shape', point, 'ellipse', [])).toEqual({
      op: 'create',
      item: { kind: 'shape', x: 10, y: 20, shape: 'ellipse' }
    })
  })

  it('creates a frame at the clicked point', () => {
    expect(whiteboardCreateOp('frame', point, 'rectangle', [])).toEqual({
      op: 'create',
      item: { kind: 'frame', x: 10, y: 20, title: '' }
    })
  })

  it('places an item in the smallest frame containing the clicked point', () => {
    const outer = makeFrame('outer', { w: 100, h: 100 })
    const inner = makeFrame('inner', { x: 5, y: 10, w: 20, h: 30 })
    const elsewhere = makeFrame('elsewhere', { x: 50, y: 10, w: 10, h: 30 })
    expect(whiteboardCreateOp('note', point, 'rectangle', [outer, inner, elsewhere])).toEqual({
      op: 'create',
      item: { kind: 'note', x: 10, y: 20, markdown: '', frameId: 'inner' }
    })
  })
})
