import { describe, expect, it } from 'vitest'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { reuseStableNodes } from '../live/reuse-stable-nodes'
import { buildWhiteboardNodes } from './whiteboard-nodes'

const base = {
  w: 100,
  h: 50,
  z: 0,
  frameId: null,
  author: { kind: 'user' },
  createdAt: 1,
  updatedAt: 1,
  rev: 3
} as const

const note = (
  id: string,
  over: Partial<Extract<CanvasItem, { kind: 'note' }>> = {}
): CanvasItem => ({
  ...base,
  id,
  x: 10,
  y: 20,
  kind: 'note',
  markdown: 'hi',
  color: 'yellow',
  ...over
})
const frame = (
  id: string,
  over: Partial<Extract<CanvasItem, { kind: 'frame' }>> = {}
): CanvasItem => ({
  ...base,
  id,
  x: 100,
  y: 200,
  w: 400,
  h: 300,
  kind: 'frame',
  title: 'F',
  ...over
})

describe('buildWhiteboardNodes', () => {
  it('maps each whiteboard kind to a typed node with flat data', () => {
    const items: CanvasItem[] = [
      note('n'),
      {
        ...base,
        id: 't',
        x: 1,
        y: 2,
        kind: 'text',
        text: 'T',
        fontSize: 18
      },
      { ...base, id: 's', x: 3, y: 4, kind: 'shape', shape: 'ellipse', label: 'L', color: 'blue' },
      frame('f')
    ]
    const nodes = buildWhiteboardNodes(items)
    expect(nodes.map((n) => [n.id, n.type])).toEqual([
      ['f', 'canvasFrame'],
      ['n', 'canvasNote'],
      ['t', 'canvasText'],
      ['s', 'canvasShape']
    ])
    expect(nodes.find((n) => n.id === 'n')).toMatchObject({
      position: { x: 10, y: 20 },
      width: 100,
      height: 50,
      data: { kind: 'note', itemId: 'n', rev: 3, markdown: 'hi', color: 'yellow' }
    })
    expect(nodes.find((n) => n.id === 's')?.data).toEqual({
      kind: 'shape',
      itemId: 's',
      rev: 3,
      shape: 'ellipse',
      label: 'L',
      color: 'blue',
      stroke: undefined,
      locked: false
    })
  })

  it('converts a member to frame-relative coordinates and lists frames first', () => {
    const nodes = buildWhiteboardNodes([note('n', { x: 130, y: 250, frameId: 'f' }), frame('f')])
    expect(nodes.map((n) => n.id)).toEqual(['f', 'n'])
    expect(nodes[1]).toMatchObject({ parentId: 'f', position: { x: 30, y: 50 } })
    expect(nodes[0]?.parentId).toBeUndefined()
  })

  it('renders a dangling or non-frame frameId as free at its absolute position', () => {
    const nodes = buildWhiteboardNodes([
      note('a', { frameId: 'gone' }),
      note('b', { frameId: 'a', x: 5, y: 6 })
    ])
    expect(nodes.map((n) => n.parentId)).toEqual([undefined, undefined])
    expect(nodes[1]?.position).toEqual({ x: 5, y: 6 })
  })

  it('puts a parent frame before a nested frame whatever the item order', () => {
    const nodes = buildWhiteboardNodes([
      frame('inner', { frameId: 'outer', x: 150, y: 250 }),
      frame('outer')
    ])
    expect(nodes.map((n) => n.id)).toEqual(['outer', 'inner'])
    expect(nodes[1]).toMatchObject({ parentId: 'outer', position: { x: 50, y: 50 } })
  })

  it('treats a frame cycle as free instead of emitting a parent loop', () => {
    const nodes = buildWhiteboardNodes([
      frame('a', { frameId: 'b', x: 7, y: 8 }),
      frame('b', { frameId: 'a', x: 70, y: 80 })
    ])
    expect(nodes.map((n) => [n.id, n.parentId, n.position])).toEqual([
      ['a', undefined, { x: 7, y: 8 }],
      ['b', undefined, { x: 70, y: 80 }]
    ])
  })

  it('ignores kinds the board draws elsewhere and orders by z with item order as tiebreak', () => {
    const pane: CanvasItem = {
      ...base,
      id: 'p',
      x: 0,
      y: 0,
      kind: 'pane',
      pane: { target: { kind: 'local' }, worktreeId: 'w', tabId: 't', paneKey: 'k' },
      endedAt: null
    }
    const nodes = buildWhiteboardNodes([
      pane,
      note('top', { z: 5 }),
      note('low-a', { z: 1 }),
      note('low-b', { z: 1 })
    ])
    expect(nodes.map((n) => [n.id, n.zIndex])).toEqual([
      ['low-a', 1],
      ['low-b', 1],
      ['top', 5]
    ])
  })
  it('marks a locked item as not draggable and carries the new fields', () => {
    const items: CanvasItem[] = [
      note('n', { locked: true }),
      note('free'),
      frame('f', { color: 'blue', stroke: 'red' })
    ]
    const [framed, locked, free] = buildWhiteboardNodes(items)
    expect(locked).toMatchObject({ id: 'n', draggable: false, data: { locked: true } })
    expect(framed).toMatchObject({ id: 'f', data: { color: 'blue', stroke: 'red', locked: false } })
    expect(free).toMatchObject({ id: 'free', data: { locked: false } })
    expect(free?.draggable).toBeUndefined()
  })
})

const ink = (over: Partial<Extract<CanvasItem, { kind: 'ink' }>> = {}): CanvasItem => ({
  ...base,
  id: 'i',
  x: 130,
  y: 250,
  kind: 'ink',
  points: [
    [0, 0],
    [100, 50, 0.5]
  ],
  ...over
})

describe('buildWhiteboardNodes ink', () => {
  it('maps ink to a click-through canvasInk node', () => {
    const [node] = buildWhiteboardNodes([ink({ stroke: 'red', strokeWidth: 8 })])
    expect(node).toMatchObject({
      id: 'i',
      type: 'canvasInk',
      position: { x: 130, y: 250 },
      width: 100,
      height: 50,
      style: { pointerEvents: 'none' },
      data: {
        kind: 'ink',
        itemId: 'i',
        rev: 3,
        locked: false,
        points: [
          [0, 0],
          [100, 50, 0.5]
        ],
        stroke: 'red',
        strokeWidth: 8
      }
    })
  })

  it('places a framed stroke relative to its frame', () => {
    const nodes = buildWhiteboardNodes([ink({ frameId: 'f' }), frame('f')])
    expect(nodes[1]).toMatchObject({ id: 'i', parentId: 'f', position: { x: 30, y: 50 } })
  })

  it('keeps a stroke node when a snapshot brings equal points in new arrays', () => {
    const previous = buildWhiteboardNodes([ink()])
    expect(reuseStableNodes(previous, buildWhiteboardNodes(structuredClone([ink()])))).toBe(
      previous
    )
  })
})

describe('buildWhiteboardNodes arrows', () => {
  it('uses resolved endpoint bounds and keeps bindings flat and non-draggable', () => {
    const arrow: CanvasItem = {
      ...base,
      id: 'a',
      x: 0,
      y: 0,
      kind: 'arrow',
      label: 'Link',
      from: { itemId: 'n' },
      to: { x: 210, y: 45 }
    }
    const node = buildWhiteboardNodes([note('n'), arrow]).find((entry) => entry.id === 'a')
    expect(node).toMatchObject({
      type: 'canvasArrow',
      position: { x: 114, y: 45 },
      width: 96,
      height: 1,
      draggable: false,
      style: { pointerEvents: 'none' },
      data: { fromItemId: 'n', fromNodeId: 'n', toX: 210, toY: 45, label: 'Link' }
    })
    expect(
      buildWhiteboardNodes([{ ...arrow, from: { itemId: 'gone' }, to: { itemId: 'missing' } }])
    ).toEqual([])
  })
})

it('projects a compact bot tile and arrow endpoint without changing the saved card', () => {
  const bot: CanvasItem = {
    ...base,
    id: 'bot',
    x: 10,
    y: 20,
    w: 256,
    h: 176,
    kind: 'bot',
    bot: { target: { kind: 'local' }, botId: 'bot_a' },
    display: 'card'
  }
  const arrow: CanvasItem = {
    ...base,
    id: 'arrow',
    kind: 'arrow',
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    from: { itemId: 'bot' },
    to: { x: 350, y: 36 },
    label: ''
  }
  const items = [bot, arrow]
  expect(buildWhiteboardNodes(items, [], [], true).map(({ id, width }) => [id, width])).toEqual([
    ['bot', 32],
    ['arrow', 304]
  ])
  expect(buildWhiteboardNodes(items)[0]?.width).toBe(256)
  expect(bot.w).toBe(256)
})
