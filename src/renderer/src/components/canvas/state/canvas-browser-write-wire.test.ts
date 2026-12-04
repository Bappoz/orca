import { expect, it, vi } from 'vitest'
import type {
  CanvasBrowserItem,
  CanvasItem,
  CanvasPageRef
} from '../../../../../shared/canvas/canvas-model'
import { CanvasApplyParams } from '../../../../../shared/rpc-contract/canvas/canvas-params'
import { deleteWhiteboardOps } from '../whiteboard/delete-whiteboard-ops'
import { applyOps, applyOpsOnRuntime, applyOpsWithBoardItems } from './canvas-board-client'

const request = vi.hoisted(() => vi.fn())
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: request }))

const placement: Pick<
  CanvasBrowserItem,
  'x' | 'y' | 'w' | 'h' | 'z' | 'frameId' | 'createdAt' | 'updatedAt' | 'rev' | 'author'
> = {
  x: 0,
  y: 0,
  w: 100,
  h: 80,
  z: 0,
  frameId: null,
  createdAt: 1,
  updatedAt: 1,
  rev: 1,
  author: { kind: 'user' }
}
const ref: CanvasPageRef = {
  itemId: 'browser',
  rect: { x: 1, y: 2, w: 3, h: 4 },
  rectPage: { x: 1, y: 2, width: 3, height: 4 },
  selector: '#pin',
  sourceFile: null,
  intent: 'fix',
  priority: 'important'
}
const items: CanvasItem[] = [
  {
    ...placement,
    kind: 'browser',
    id: 'browser',
    page: { target: { kind: 'local' }, worktreeId: 'wt', browserTabId: 'tab' },
    url: 'https://example.test',
    title: 'Example',
    snapshot: null
  },
  {
    ...placement,
    kind: 'comment',
    id: 'pin',
    attachedTo: 'browser',
    pageRef: ref,
    resolved: false,
    thread: []
  }
]

it('sends a legacy-incompatible batch for an undo or deletion that detaches a browser pin', async () => {
  const ops = deleteWhiteboardOps(items, ['browser'])
  request.mockImplementation((_target, _method, body) => {
    expect(body.ops.map((op: { op: string }) => op.op)).toEqual(['browser-write', 'browser-write'])
    expect(CanvasApplyParams.parse(body).ops).toEqual(ops)
    return { rev: 2, removed: ['browser'], upserted: [] }
  })
  await Promise.all([applyOps('board', ops), applyOpsOnRuntime('board', ops, 'runtime')])
})

it('fences an id-only browser delete while preserving plain W2 canvas batches', async () => {
  request.mockReset()
  request.mockResolvedValue({ rev: 2, removed: ['browser'], upserted: [] })
  await applyOpsWithBoardItems('board', deleteWhiteboardOps(items.slice(0, 1), ['browser']), items)
  await applyOps('board', [{ op: 'delete', id: 'note', expectedRev: 1 }])
  expect(request.mock.calls.map(([, , body]) => body.ops)).toEqual([
    [{ op: 'browser-write', write: { op: 'delete', id: 'browser', expectedRev: 1 } }],
    [{ op: 'delete', id: 'note', expectedRev: 1 }]
  ])
})
