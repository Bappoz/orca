import { expect, it } from 'vitest'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import type { Node } from '@xyflow/react'
import { makeNote } from '../state/canvas-board.test-fixture'
import { arrowEndpointNodes } from './arrow-nodes'

// RC11 m6: pane geometry rebuilds must index live cards once, rather than scan per pane.
it('resolves fifty pane endpoints with at most two hundred live-card reads', () => {
  let reads = 0
  const items: CanvasItem[] = Array.from({ length: 50 }, (_, i) => ({
    ...makeNote(`p${i}`),
    kind: 'pane',
    endedAt: null,
    pane: { target: { kind: 'local' }, worktreeId: 'w', tabId: 't', paneKey: `p${i}` }
  }))
  const live: Node[] = items.map((item) => ({
    id: `card-${item.id}`,
    position: { x: 0, y: 0 },
    get data() {
      reads++
      return { kind: 'agent', itemId: item.id }
    }
  }))
  expect(arrowEndpointNodes(items, live).size).toBe(50)
  expect(reads).toBeLessThanOrEqual(200)
})
