// @vitest-environment happy-dom
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { toast } from 'sonner'
import type { applyOps, getBoard } from '../state/canvas-board-client'
import {
  CANVAS_MAX_ITEMS_PER_BOARD,
  type CanvasItem
} from '../../../../../shared/canvas/canvas-model'
import { makeBoard, makeFrame, makeNote } from '../state/canvas-board.test-fixture'
import { createFakeCanvasHost } from '../undo/fake-canvas-host.test-fixture'
import { serializeRemoteRuntimeRpcRequest } from '../../../../../shared/remote-runtime/remote-runtime-memory-limits'
import { redoBoard, undoBoard } from '../undo/canvas-undo-actions'

const client = vi.hoisted(() => ({
  applyOps: vi.fn<typeof applyOps>(),
  getBoard: vi.fn<typeof getBoard>()
}))
const viewport = vi.hoisted(() => ({ zoom: 1 }))
vi.mock('../state/canvas-board-client', () => client)
vi.mock('sonner', () => ({ toast: { info: vi.fn(), error: vi.fn() } }))
vi.mock('@xyflow/react', () => ({
  useReactFlow: () => ({
    screenToFlowPosition: ({ x, y }: { x: number; y: number }) => ({ x, y }),
    getNodes: () => [],
    getZoom: () => viewport.zoom
  }),
  ViewportPortal: ({ children }: { children: React.ReactNode }) => children
}))

import { InkDraftLayer } from './InkDraftLayer'
import { makeInk } from './ink-item.test-fixture'
import { useInkErasePreview } from './ink-erase-preview-store'
import { useCanvasStore } from '../state/canvas-store'
import { forgetCanvasHistory } from '../undo/canvas-undo-history'

function Drawing({
  eraser,
  enabled,
  boardId = 'b1'
}: {
  eraser: boolean
  enabled: boolean
  boardId?: string
}) {
  const root = React.useRef<HTMLDivElement>(null)
  return (
    <div ref={root} tabIndex={-1} data-testid="root">
      <div className="react-flow__pane" data-testid="pane" />
      <InkDraftLayer
        key={boardId}
        root={root}
        boardId={boardId}
        enabled={enabled}
        eraser={eraser}
      />
    </div>
  )
}

beforeEach(() => {
  viewport.zoom = 1
  useInkErasePreview.setState(useInkErasePreview.getInitialState(), true)
  forgetCanvasHistory('b1')
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  client.applyOps.mockReset()
  client.getBoard.mockReset()
  vi.mocked(toast.info).mockClear()
  vi.mocked(toast.error).mockClear()
})
afterEach(cleanup)

/** Horizontal strokes 100 wide at the given heights. */
const strokeAt = (id: string, y: number, over: Parameters<typeof makeInk>[1] = {}) =>
  makeInk(id, { y, ...over })

const dotAt = (id: string, x: number, y: number, over: Parameters<typeof makeInk>[1] = {}) =>
  makeInk(id, { x, y, w: 1, h: 1, points: [[0, 0]], ...over })

function setup(items: CanvasItem[], eraser = true) {
  const board = makeBoard({ items })
  useCanvasStore.getState().applyFrame('b1', { type: 'snapshot', board })
  const host = createFakeCanvasHost(board, (frame) =>
    useCanvasStore.getState().applyFrame('b1', frame)
  )
  client.applyOps.mockImplementation(host.applyOps)
  client.getBoard.mockImplementation(async () => host.snapshot())
  const view = render(<Drawing eraser={eraser} enabled />)
  const pane = view.getByTestId('pane')
  const send = async (type: string, y: number, over: PointerEventInit = {}) => {
    await act(async () => {
      pane.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button: 0,
          buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
          clientX: 50,
          clientY: y,
          ...over
        })
      )
    })
  }
  const drag = async (from: number, to: number, over: PointerEventInit = {}) => {
    await send('pointerdown', from, over)
    await send('pointermove', to, over)
    await send('pointerup', to, over)
  }
  return { send, drag, host, view }
}

describe('ink eraser', () => {
  it('refuses a 200-op erase when connector inverse bytes exceed the undo envelope', async () => {
    const arrows: CanvasItem[] = Array.from({ length: 199 }, (_, index) => ({
      ...makeNote(`a${index}-${'x'.repeat(4000)}`),
      kind: 'arrow',
      label: '',
      from: { itemId: 'ink' },
      to: { x: 400, y: 100 }
    }))
    const { drag, host } = setup([dotAt('ink', 50, 100), ...arrows])
    await drag(80, 120)
    expect(client.applyOps).not.toHaveBeenCalled()
    expect(host.current().items).toHaveLength(200)
    expect(useInkErasePreview.getState().previews).toEqual({})
  })

  it('splits a stroke at exactly 200 ops with bound arrows and serializes both undo phases within budget', async () => {
    const arrows: CanvasItem[] = Array.from({ length: 197 }, (_, index) => ({
      ...makeNote(`a${index}`),
      kind: 'arrow',
      label: '',
      from: { itemId: 'ink' },
      to: { x: 400, y: 100 }
    }))
    const { drag, host } = setup([strokeAt('ink', 100), ...arrows])
    const requests: string[] = []
    client.applyOps.mockImplementation((boardId, ops) => {
      requests.push(
        serializeRemoteRuntimeRpcRequest({
          requestId: 'r',
          deviceToken: 'd',
          method: 'canvas.apply',
          params: { boardId, ops },
          maxBytes: 786304
        })
      )
      expect(ops.length).toBeLessThanOrEqual(200)
      return host.applyOps(boardId, ops)
    })
    await drag(80, 120)
    // 197 arrows + 2 ink fragments = 199 items.
    expect(host.current().items).toHaveLength(199)
    expect(host.current().items.filter((item) => item.kind === 'ink')).toHaveLength(2)
    await act(async () => undoBoard('b1'))
    const restored = host.current().items.filter((item) => item.kind === 'ink')
    expect(restored).toHaveLength(1)
    expect(restored[0]).toMatchObject({
      x: 0,
      y: 100,
      w: 100,
      points: [
        [0, 0],
        [100, 0]
      ]
    })
    expect(host.current().items.filter((item) => item.kind === 'arrow')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'a0', from: { itemId: restored[0].id } }),
        expect.objectContaining({ id: 'a196', from: { itemId: restored[0].id } })
      ])
    )
    expect(requests.every((request) => Buffer.byteLength(request, 'utf8') <= 786304)).toBe(true)
  })

  it('refuses the entire erase when connector detaches plus fragment creates exceed the batch limit', async () => {
    const arrows: CanvasItem[] = Array.from({ length: 198 }, (_, index) => ({
      ...makeNote(`a${index}`),
      kind: 'arrow',
      label: '',
      from: { itemId: 'ink' },
      to: { x: 400, y: 100 }
    }))
    const { drag, host } = setup([strokeAt('ink', 100), ...arrows])
    await drag(80, 120)
    expect(client.applyOps).not.toHaveBeenCalled()
    expect(host.current().items).toHaveLength(199)
    expect(useInkErasePreview.getState().previews).toEqual({})
    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining('erase limit'))
    expect(toast.info).not.toHaveBeenCalledWith(expect.stringContaining('selection'))
  })

  it('splits crossed unlocked strokes in one batch, skips locked and notes, and restores identically on one undo', async () => {
    const { drag, host } = setup([
      makeFrame('frame-1'),
      strokeAt('low', 100, { z: 1, rev: 2, stroke: 'red', strokeWidth: 4, frameId: 'frame-1' }),
      strokeAt('locked', 150, { z: 2, locked: true }),
      { ...makeNote('note'), y: 120 },
      strokeAt('high', 200, {
        z: 3,
        rev: 4,
        strokeWidth: 4,
        author: { kind: 'agent', id: 'a', label: null }
      }),
      strokeAt('far', 900)
    ])
    await drag(80, 220)
    expect(client.applyOps).toHaveBeenCalledTimes(1)
    expect(client.applyOps.mock.calls[0]).toEqual([
      'b1',
      [
        { op: 'delete', id: 'high', expectedRev: 4 },
        { op: 'delete', id: 'low', expectedRev: 2 },
        {
          op: 'create',
          item: {
            kind: 'ink',
            x: 0,
            y: 100,
            w: 40,
            h: 1,
            frameId: 'frame-1',
            stroke: 'red',
            strokeWidth: 4,
            points: [
              [0, 0],
              [40, 0]
            ]
          }
        },
        {
          op: 'create',
          item: {
            kind: 'ink',
            x: 60,
            y: 100,
            w: 40,
            h: 1,
            frameId: 'frame-1',
            stroke: 'red',
            strokeWidth: 4,
            points: [
              [0, 0],
              [40, 0]
            ]
          }
        },
        {
          op: 'create',
          item: {
            kind: 'ink',
            x: 0,
            y: 200,
            w: 40,
            h: 1,
            frameId: null,
            strokeWidth: 4,
            points: [
              [0, 0],
              [40, 0]
            ]
          }
        },
        {
          op: 'create',
          item: {
            kind: 'ink',
            x: 60,
            y: 200,
            w: 40,
            h: 1,
            frameId: null,
            strokeWidth: 4,
            points: [
              [0, 0],
              [40, 0]
            ]
          }
        }
      ]
    ])
    await act(async () => undoBoard('b1'))
    const inksAfterUndo = host.current().items.filter((item) => item.kind === 'ink')
    expect(inksAfterUndo).toHaveLength(4)
    expect(inksAfterUndo).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          x: 0,
          y: 100,
          w: 100,
          frameId: 'frame-1',
          stroke: 'red',
          strokeWidth: 4,
          points: [
            [0, 0],
            [100, 0]
          ]
        }),
        expect.objectContaining({
          x: 0,
          y: 200,
          w: 100,
          frameId: null,
          strokeWidth: 4,
          points: [
            [0, 0],
            [100, 0]
          ]
        }),
        expect.objectContaining({ id: 'locked', locked: true }),
        expect.objectContaining({ id: 'far' })
      ])
    )
    await act(async () => redoBoard('b1'))
    expect(host.current().items.filter((item) => item.kind === 'ink')).toHaveLength(6)
  })

  it('supports multiple cuts on the same stroke in one drag with live fragment preview and one-step undo', async () => {
    const { send, host } = setup([strokeAt('multi', 100, { strokeWidth: 4 })])
    await send('pointerdown', 80, { clientX: 30 })
    await send('pointermove', 120, { clientX: 30 })
    expect(useInkErasePreview.getState().previews.multi).toEqual([
      [
        [0, 0],
        [20, 0]
      ],
      [
        [40, 0],
        [100, 0]
      ]
    ])
    await send('pointermove', 120, { clientX: 70 })
    await send('pointermove', 80, { clientX: 70 })
    expect(useInkErasePreview.getState().previews.multi).toEqual([
      [
        [0, 0],
        [20, 0]
      ],
      [
        [40, 0],
        [60, 0]
      ],
      [
        [80, 0],
        [100, 0]
      ]
    ])
    await send('pointerup', 80, { clientX: 70 })
    expect(client.applyOps).toHaveBeenCalledTimes(1)
    expect(host.current().items.filter((item) => item.kind === 'ink')).toHaveLength(3)
    await act(async () => undoBoard('b1'))
    expect(host.current().items.filter((item) => item.kind === 'ink')).toEqual([
      expect.objectContaining({
        x: 0,
        y: 100,
        w: 100,
        points: [
          [0, 0],
          [100, 0]
        ]
      })
    ])
  })

  it('trims a tip into one fragment and deletes a one-point dot completely', async () => {
    const { send, host } = setup([strokeAt('tip', 100, { strokeWidth: 4 }), dotAt('dot', 5, 160)])
    await send('pointerdown', 90, { clientX: 5 })
    await send('pointermove', 170, { clientX: 5 })
    await send('pointerup', 170, { clientX: 5 })
    const inks = host.current().items.filter((item) => item.kind === 'ink')
    expect(inks).toEqual([
      expect.objectContaining({
        x: 15,
        y: 100,
        w: 85,
        points: [
          [0, 0],
          [85, 0]
        ]
      })
    ])
  })

  it('uses screen reach at 25% zoom', async () => {
    viewport.zoom = 0.25
    const wide = setup([
      strokeAt('wide', 100, {
        w: 200,
        points: [
          [0, 0],
          [200, 0]
        ],
        strokeWidth: 4
      })
    ])
    await wide.send('pointerdown', 60, { clientX: 100 })
    await wide.send('pointermove', 140, { clientX: 100 })
    await wide.send('pointerup', 140, { clientX: 100 })
    expect(
      wide.host
        .current()
        .items.filter((item) => item.kind === 'ink')
        .map((item) => [item.x, item.w])
    ).toEqual([
      [0, 66],
      [134, 66]
    ])
  })

  it('uses screen reach at 400% zoom', async () => {
    viewport.zoom = 4
    const narrow = setup([
      strokeAt('narrow', 100, {
        w: 200,
        points: [
          [0, 0],
          [200, 0]
        ],
        strokeWidth: 4
      })
    ])
    await narrow.send('pointerdown', 90, { clientX: 100 })
    await narrow.send('pointermove', 110, { clientX: 100 })
    await narrow.send('pointerup', 110, { clientX: 100 })
    expect(
      narrow.host
        .current()
        .items.filter((item) => item.kind === 'ink')
        .map((item) => [item.x, item.w])
    ).toEqual([
      [0, 96],
      [104, 96]
    ])
  })

  it('sends nothing after Escape, a tool switch, board switch, pointercancel or a second touch', async () => {
    const { send, view } = setup([strokeAt('a', 100)])
    await send('pointerdown', 100)
    expect(useInkErasePreview.getState().previews.a).toBeDefined()
    await act(async () => {
      view
        .getByTestId('root')
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(useInkErasePreview.getState().previews).toEqual({})
    await send('pointerup', 100)
    await send('pointerdown', 100)
    expect(useInkErasePreview.getState().previews.a).toBeDefined()
    view.rerender(<Drawing eraser={false} enabled={false} />)
    expect(useInkErasePreview.getState().previews).toEqual({})
    await send('pointerup', 100)
    view.rerender(<Drawing eraser enabled />)
    await send('pointerdown', 100)
    expect(useInkErasePreview.getState().previews.a).toBeDefined()
    view.rerender(<Drawing eraser={false} enabled />)
    expect(useInkErasePreview.getState().previews).toEqual({})
    await send('pointerup', 100)
    view.rerender(<Drawing eraser enabled />)
    await send('pointerdown', 100)
    expect(useInkErasePreview.getState().previews.a).toBeDefined()
    view.rerender(<Drawing eraser enabled boardId="b2" />)
    expect(useInkErasePreview.getState().previews).toEqual({})
    await send('pointerup', 100)
    view.rerender(<Drawing eraser enabled boardId="b1" />)
    await send('pointerdown', 100)
    expect(useInkErasePreview.getState().previews.a).toBeDefined()
    await send('pointercancel', 100)
    expect(useInkErasePreview.getState().previews).toEqual({})
    await send('pointerup', 100)
    await send('pointerdown', 100, { pointerType: 'touch' })
    expect(useInkErasePreview.getState().previews.a).toBeDefined()
    await send('pointerdown', 100, { pointerType: 'touch', pointerId: 2, isPrimary: false })
    expect(useInkErasePreview.getState().previews).toEqual({})
    await send('pointerup', 100, { pointerType: 'touch' })
    await send('pointerup', 100, { pointerType: 'touch', pointerId: 2 })
    expect(client.applyOps).not.toHaveBeenCalled()
    expect(useInkErasePreview.getState().previews).toEqual({})
  })

  it('leaves a stroke that changed after it was hit without emitting creates for it', async () => {
    const { send, host } = setup([strokeAt('a', 100), strokeAt('b', 200)])
    await send('pointerdown', 100)
    await act(async () => host.agentPatch('a', { x: 1 }))
    await send('pointermove', 200)
    await send('pointerup', 200)
    expect(client.applyOps.mock.calls[0]).toEqual([
      'b1',
      [
        { op: 'delete', id: 'b', expectedRev: 1 },
        {
          op: 'create',
          item: {
            kind: 'ink',
            x: 0,
            y: 200,
            w: 40,
            h: 1,
            frameId: null,
            points: [
              [0, 0],
              [40, 0]
            ]
          }
        },
        {
          op: 'create',
          item: {
            kind: 'ink',
            x: 60,
            y: 200,
            w: 40,
            h: 1,
            frameId: null,
            points: [
              [0, 0],
              [40, 0]
            ]
          }
        }
      ]
    ])
    expect(
      host
        .current()
        .items.filter((item) => item.kind === 'ink' && item.y === 100)
        .map((item) => ({ id: item.id, rev: item.rev }))
    ).toEqual([{ id: 'a', rev: 2 }])
    await send('pointerdown', 100)
    await send('pointerup', 100)
    expect(client.applyOps.mock.calls[1]?.[1].filter((op) => op.op === 'delete')).toEqual([
      { op: 'delete', id: 'a', expectedRev: 2 }
    ])
  })

  it('erases a stroke again after the drag that hit it was cancelled', async () => {
    const { send, drag } = setup([strokeAt('cancelled', 100)])
    await send('pointerdown', 100)
    await send('pointercancel', 100)
    await drag(80, 120)
    expect(client.applyOps.mock.calls[0]?.[1].filter((op) => op.op === 'delete')).toEqual([
      { op: 'delete', id: 'cancelled', expectedRev: 1 }
    ])
    expect(client.applyOps.mock.calls[0]?.[1].filter((op) => op.op === 'create')).toHaveLength(2)
  })

  it('sends no second erase while one is in flight across a board switch, and retries after a refusal', async () => {
    const { drag, view } = setup([strokeAt('refused', 100)])
    let refuse = (_error: Error): void => {}
    client.applyOps.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          refuse = reject
        })
    )
    await drag(80, 120)
    view.rerender(<Drawing eraser enabled boardId="b2" />)
    view.rerender(<Drawing eraser enabled />)
    await drag(80, 120)
    await act(async () => refuse(new Error('refused by host')))
    // Writes queue per board, so a duplicate would only reach the host after the refusal.
    expect(client.applyOps).toHaveBeenCalledTimes(1)
    await drag(80, 120)
    expect(client.applyOps.mock.calls[1]?.[1].filter((op) => op.op === 'delete')).toEqual([
      { op: 'delete', id: 'refused', expectedRev: 1 }
    ])
  })

  it('erases with a pen eraser end while Pen is active and draws nothing', async () => {
    const { drag, host } = setup([strokeAt('a', 100)], false)
    await drag(80, 120, { pointerType: 'pen', button: 5, buttons: 32 })
    expect(client.applyOps).toHaveBeenCalledTimes(1)
    expect(host.current().items.filter((item) => item.kind === 'ink')).toHaveLength(2)
  })

  it('stops marking at 200 ops in one drag for whole dots', async () => {
    const { drag, host } = setup(
      Array.from({ length: 201 }, (_unused, index) => dotAt(`s${index}`, 50, 100, { z: index }))
    )
    await drag(80, 120)
    expect(client.applyOps.mock.calls[0]?.[1]).toHaveLength(200)
    expect(host.current().items.map((item) => item.id)).toEqual(['s200'])
  })

  it('stops marking at 200 ops in one drag for split strokes and reports an accurate limit message', async () => {
    const { drag, host } = setup(
      Array.from({ length: 70 }, (_unused, index) => strokeAt(`k${index}`, 100, { z: index }))
    )
    await drag(80, 120)
    // Each split stroke costs 3 ops (1 delete + 2 creates): floor(200 / 3) = 66 strokes = 198 ops.
    expect(client.applyOps.mock.calls[0]?.[1]).toHaveLength(198)
    expect(host.current().items.filter((item) => item.id.startsWith('k'))).toHaveLength(4)
    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining('erase limit'))
    expect(toast.info).not.toHaveBeenCalledWith(expect.stringContaining('200 strokes'))
  })

  it('explains that the board is full when splitting would exceed the 2000-item cap', async () => {
    const fillers = Array.from({ length: CANVAS_MAX_ITEMS_PER_BOARD - 1 }, (_, i) =>
      makeNote(`n${i}`)
    )
    const { drag, host } = setup([strokeAt('full', 100), ...fillers])
    await drag(80, 120)
    expect(client.applyOps).not.toHaveBeenCalled()
    expect(host.current().items).toHaveLength(CANVAS_MAX_ITEMS_PER_BOARD)
    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining('board is full'))
    expect(toast.info).not.toHaveBeenCalledWith(expect.stringContaining('Drag again'))
  })

  it('keeps trimming an already-admitted stroke after the drag hits the 200-op cap', async () => {
    const strokes = Array.from({ length: 70 }, (_unused, index) =>
      strokeAt(`k${index}`, 100, { z: index })
    )
    const { send, host } = setup(strokes)
    // Split k0..k65 at x=50 (198 ops), hitting the cap on k66.
    await send('pointerdown', 80, { clientX: 50 })
    await send('pointermove', 120, { clientX: 50 })
    // Now trim the left tip of k0..k65 at x=5 (still 2 fragments per stroke -> 198 ops, fits!).
    await send('pointermove', 120, { clientX: 5 })
    await send('pointermove', 80, { clientX: 5 })
    await send('pointerup', 80, { clientX: 5 })
    expect(client.applyOps.mock.calls[0]?.[1]).toHaveLength(198)
    const leftFragments = host
      .current()
      .items.filter((item) => item.kind === 'ink' && !item.id.startsWith('k') && item.x === 15)
    expect(leftFragments).toHaveLength(66)
  })
})
