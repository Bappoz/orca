import { expect, it } from 'vitest'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { makeNote } from '../state/canvas-board.test-fixture'
import { buildCommentNodes } from './comment-nodes'
import { dragStopOps } from '../live/live-drag-ops'
import { deleteWhiteboardOps } from '../whiteboard/delete-whiteboard-ops'
import { arrowTarget } from '../arrows/arrow-gesture-ops'

export function comment(
  id: string,
  attachedTo: string | null = null
): Extract<CanvasItem, { kind: 'comment' }> {
  return {
    ...makeNote(id),
    kind: 'comment',
    x: 300,
    y: 80,
    attachedTo,
    resolved: false,
    thread: []
  }
}

it('parents pins to whiteboard and live cards, falling back only for missing targets', () => {
  const items = [makeNote('n'), comment('a', 'n'), comment('b', 'pane'), comment('c', 'gone')]
  const nodes = buildCommentNodes(items, [
    { id: 'n', position: { x: 0, y: 0 }, width: 200, data: { kind: 'note', itemId: 'n' } },
    { id: 'live', position: { x: 0, y: 0 }, width: 240, data: { kind: 'agent', itemId: 'pane' } }
  ])
  expect(nodes[0]).toMatchObject({ parentId: 'n', position: { x: 200, y: 0 }, draggable: false })
  expect(nodes[1]).toMatchObject({ parentId: 'live', position: { x: 240, y: 0 }, draggable: false })
  expect(nodes[2]).toMatchObject({ position: { x: 300, y: 80 }, draggable: true })
  expect(nodes[2].parentId).toBeUndefined()
})

it('hides resolved pins and pins on collapsed or hidden targets', () => {
  const hidden = {
    id: 'n',
    hidden: true,
    position: { x: 0, y: 0 },
    data: { kind: 'note', itemId: 'n' }
  }
  expect(buildCommentNodes([makeNote('n'), comment('a', 'n')], [hidden])).toEqual([])
  expect(
    buildCommentNodes(
      [
        {
          ...makeNote('pane'),
          kind: 'pane',
          endedAt: null,
          pane: { target: { kind: 'local' }, worktreeId: 'w', tabId: 't', paneKey: 'p' }
        },
        comment('b', 'pane')
      ],
      []
    )
  ).toEqual([])
  expect(buildCommentNodes([{ ...comment('r'), resolved: true }], [])).toEqual([])
  expect(buildCommentNodes([{ ...comment('r'), resolved: true }], [], true)).toHaveLength(1)
})

it('moves free pins with an item update and never offers comments as arrow ends', () => {
  const pin = comment('c')
  expect(
    dragStopOps(
      [{ id: 'c', position: { x: 41, y: 52 }, data: { kind: 'comment', itemId: 'c', rev: 1 } }],
      (node) => node.position,
      [pin]
    )
  ).toEqual([{ op: 'update', id: 'c', expectedRev: 1, patch: { x: 41, y: 52 } }])
  expect(arrowTarget([pin], { x: 310, y: 90 }, 1)).toEqual({ x: 310, y: 90 })
})

it('detaches surviving comments atomically and ignores selected pins for deletion', () => {
  expect(deleteWhiteboardOps([makeNote('n'), comment('c', 'n')], ['n', 'c'])).toEqual([
    { op: 'update', id: 'c', expectedRev: 1, patch: { attachedTo: null, x: 200, y: 0 } },
    { op: 'delete', id: 'n', expectedRev: 1 }
  ])
})
