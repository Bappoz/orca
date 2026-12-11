import { expect, it } from 'vitest'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { makeNote } from '../state/canvas-board.test-fixture'
import { deleteWhiteboardOps } from '../whiteboard/delete-whiteboard-ops'
import { arrowTarget } from './arrow-gesture-ops'
import { buildArrowNodes } from './arrow-nodes'

const pane: CanvasItem = {
  ...makeNote('p'),
  kind: 'pane',
  endedAt: null,
  pane: { target: { kind: 'local' }, worktreeId: 'w', tabId: 't', paneKey: 'p' }
}
const arrow: CanvasItem = {
  ...makeNote('a'),
  kind: 'arrow',
  label: '',
  from: { itemId: 'n' },
  to: { itemId: 'p' }
}

it('does not bind the arrow tool to an invisible comment', () => {
  const comment: CanvasItem = { ...makeNote('c'), kind: 'comment', thread: [], resolved: false }
  expect(arrowTarget([comment], { x: 20, y: 20 }, 1)).toEqual({ x: 20, y: 20 })
})

it.each([true, false])(
  'hides connectors to an unavailable pane, without freezing a fake endpoint (hidden=%s)',
  (hidden) => {
    const items = [makeNote('n'), pane, arrow]
    const live = hidden
      ? [
          {
            id: 'card',
            hidden: true,
            position: { x: 400, y: 0 },
            data: { kind: 'agent', itemId: 'p' },
            width: 200,
            height: 120
          }
        ]
      : []
    expect(buildArrowNodes(items, live)).toEqual([])
    expect(arrowTarget([pane], { x: 420, y: 20 }, 1, live)).toEqual({ x: 420, y: 20 })
    // Only the deleted note's end is frozen, at its own edge; the pane end stays attached.
    expect(deleteWhiteboardOps(items, ['n'], live)).toEqual([
      { op: 'update', id: 'a', expectedRev: 1, patch: { from: { x: 204, y: 60 } } },
      { op: 'delete', id: 'n', expectedRev: 1 }
    ])
  }
)

it('still renders a dashed stub for an endpoint whose item was actually deleted', () => {
  expect(buildArrowNodes([{ ...arrow, from: { x: 10, y: 20 } }])[0]).toMatchObject({
    position: { x: 10, y: 20 },
    width: 32
  })
})
