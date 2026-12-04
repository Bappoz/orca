import { expect, it } from 'vitest'
import { runKey } from '../live/live-ids'
import { makeNote } from '../state/canvas-board.test-fixture'
import { canvasAskSelection } from './canvas-ask-selection'

const local = { kind: 'local' } as const
const board = {
  items: [makeNote('n')],
  runs: [{ target: local, runId: 'r1', state: 'bound' as const, source: 'manual' as const }]
}
const key = runKey(local, 'r1')
const node = (id: string, data: Record<string, unknown>, x = 0, y = 0) => ({
  id,
  data,
  position: { x, y },
  width: 100
})
const at = (entry: { position: { x: number; y: number } }) => entry.position

it('sends board items by id and every live node of a Run as one Run reference', () => {
  const selected = [
    node('n', { kind: 'note', itemId: 'n' }, 10, 50),
    node(key, { kind: 'run', runKey: key }, 200, 20),
    node('task', { kind: 'task', runKey: key }, 210, 60),
    node('pane', { kind: 'agent', runKey: key, itemId: null }, 220, 90)
  ]
  expect(canvasAskSelection(selected, board, at)).toEqual({
    itemIds: ['n'],
    runs: [{ target: local, runId: 'r1' }],
    at: { x: 344, y: 20 }
  })
})

it('asks nothing for live nodes of no bound Run or items the board no longer has', () => {
  const selected = [
    node('pane', { kind: 'agent', runKey: null, itemId: null }),
    node('gone', { kind: 'note', itemId: 'gone' })
  ]
  expect(canvasAskSelection(selected, board, at)).toBeNull()
})
