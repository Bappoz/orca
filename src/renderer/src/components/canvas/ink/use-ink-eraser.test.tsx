// @vitest-environment happy-dom
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import type { applyOps, getBoard } from '../state/canvas-board-client'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { makeBoard, makeNote } from '../state/canvas-board.test-fixture'
import { createFakeCanvasHost } from '../undo/fake-canvas-host.test-fixture'
import { serializeRemoteRuntimeRpcRequest } from '../../../../../shared/remote-runtime/remote-runtime-memory-limits'
import { undoBoard } from '../undo/canvas-undo-actions'

const client = vi.hoisted(() => ({
  applyOps: vi.fn<typeof applyOps>(),
  getBoard: vi.fn<typeof getBoard>()
}))
vi.mock('../state/canvas-board-client', () => client)
vi.mock('@xyflow/react', () => ({
  useReactFlow: () => ({
    screenToFlowPosition: ({ x, y }: { x: number; y: number }) => ({ x, y }),
    getNodes: () => [],
    getZoom: () => 1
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
  useInkErasePreview.setState(useInkErasePreview.getInitialState(), true)
  forgetCanvasHistory('b1')
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  client.applyOps.mockReset()
  client.getBoard.mockReset()
})
afterEach(cleanup)

/** Horizontal strokes 100 wide at the given heights. */
const strokeAt = (id: string, y: number, over: Parameters<typeof makeInk>[1] = {}) =>
  makeInk(id, { y, ...over })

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
    const { drag, host } = setup([strokeAt('ink', 100), ...arrows])
    await drag(80, 120)
    expect(client.applyOps).not.toHaveBeenCalled()
    expect(host.current().items).toHaveLength(200)
    expect(useInkErasePreview.getState().marked).toEqual({})
  })

  it('erases at exactly 200 ops and serializes both undo phases within the paired budget', async () => {
    const arrows: CanvasItem[] = Array.from({ length: 199 }, (_, index) => ({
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
    expect(host.current().items).toHaveLength(199)
    await act(async () => undoBoard('b1'))
    expect(host.current().items).toHaveLength(200)
    expect(host.current().items.filter((item) => item.kind === 'arrow')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'a0', from: { itemId: 'fake-1' } }),
        expect.objectContaining({ id: 'a198', from: { itemId: 'fake-1' } })
      ])
    )
    expect(requests.every((request) => Buffer.byteLength(request, 'utf8') <= 786304)).toBe(true)
  })

  it('refuses the entire erase when connector detaches exceed the batch limit', async () => {
    const arrows: CanvasItem[] = Array.from({ length: 200 }, (_, index) => ({
      ...makeNote(`a${index}`),
      kind: 'arrow',
      label: '',
      from: { itemId: 'ink' },
      to: { x: 400, y: 100 }
    }))
    const { drag, host } = setup([strokeAt('ink', 100), ...arrows])
    await drag(80, 120)
    expect(client.applyOps).not.toHaveBeenCalled()
    expect(host.current().items).toHaveLength(201)
    expect(useInkErasePreview.getState().marked).toEqual({})
  })

  it('deletes the crossed unlocked strokes in one batch, topmost first', async () => {
    const { drag } = setup([
      strokeAt('low', 100, { z: 1, rev: 2 }),
      strokeAt('locked', 150, { z: 2, locked: true }),
      { ...makeNote('note'), y: 120 },
      strokeAt('high', 200, { z: 3, rev: 4, author: { kind: 'agent', id: 'a', label: null } }),
      strokeAt('far', 900)
    ])
    await drag(80, 220)
    expect(client.applyOps.mock.calls).toEqual([
      [
        'b1',
        [
          { op: 'delete', id: 'high', expectedRev: 4 },
          { op: 'delete', id: 'low', expectedRev: 2 }
        ]
      ]
    ])
  })

  it('sends nothing after Escape, a tool switch, pointercancel or a second touch', async () => {
    const { send, view } = setup([strokeAt('a', 100)])
    await send('pointerdown', 100)
    await act(async () => {
      view
        .getByTestId('root')
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    await send('pointerup', 100)
    await send('pointerdown', 100)
    view.rerender(<Drawing eraser={false} enabled={false} />)
    await send('pointerup', 100)
    view.rerender(<Drawing eraser enabled />)
    await send('pointerdown', 100)
    view.rerender(<Drawing eraser={false} enabled />)
    await send('pointerup', 100)
    view.rerender(<Drawing eraser enabled />)
    await send('pointerdown', 100)
    await send('pointercancel', 100)
    await send('pointerup', 100)
    await send('pointerdown', 100, { pointerType: 'touch' })
    await send('pointerdown', 100, { pointerType: 'touch', pointerId: 2, isPrimary: false })
    await send('pointerup', 100, { pointerType: 'touch' })
    await send('pointerup', 100, { pointerType: 'touch', pointerId: 2 })
    expect(client.applyOps).not.toHaveBeenCalled()
  })

  it('leaves a stroke that changed after it was hit', async () => {
    const { send, host } = setup([strokeAt('a', 100), strokeAt('b', 200)])
    await send('pointerdown', 100)
    await act(async () => host.agentPatch('a', { x: 1 }))
    await send('pointermove', 200)
    await send('pointerup', 200)
    expect(client.applyOps.mock.calls).toEqual([
      ['b1', [{ op: 'delete', id: 'b', expectedRev: 1 }]]
    ])
    await send('pointerdown', 100)
    await send('pointerup', 100)
    expect(client.applyOps.mock.calls[1]).toEqual([
      'b1',
      [{ op: 'delete', id: 'a', expectedRev: 2 }]
    ])
  })

  it('erases a stroke again after the drag that hit it was cancelled', async () => {
    const { send, drag } = setup([strokeAt('cancelled', 100)])
    await send('pointerdown', 100)
    await send('pointercancel', 100)
    await drag(80, 120)
    expect(client.applyOps.mock.calls).toEqual([
      ['b1', [{ op: 'delete', id: 'cancelled', expectedRev: 1 }]]
    ])
  })

  it('sends no second delete while one is in flight across a board switch, and retries after a refusal', async () => {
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
    expect(client.applyOps.mock.calls[1]).toEqual([
      'b1',
      [{ op: 'delete', id: 'refused', expectedRev: 1 }]
    ])
  })

  it('erases with a pen eraser end while Pen is active and draws nothing', async () => {
    const { drag } = setup([strokeAt('a', 100)], false)
    await drag(80, 120, { pointerType: 'pen', button: 5, buttons: 32 })
    expect(client.applyOps.mock.calls).toEqual([
      ['b1', [{ op: 'delete', id: 'a', expectedRev: 1 }]]
    ])
  })

  it('stops marking at 200 strokes in one drag', async () => {
    const { drag, host } = setup(
      Array.from({ length: 201 }, (_unused, index) => strokeAt(`s${index}`, 100, { z: index }))
    )
    await drag(80, 120)
    expect(client.applyOps.mock.calls[0]?.[1]).toHaveLength(200)
    expect(host.current().items.map((item) => item.id)).toEqual(['s200'])
  })
})
