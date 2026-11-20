import { describe, expect, it } from 'vitest'
import type { CanvasBoard } from '../../../shared/canvas/canvas-model'
import { bindRunToBoards } from './canvas-run-binding'
import { boardWith, paneItem } from './canvas.test-fixture'

describe('bindRunToBoards', () => {
  it('binds a new run to every board holding its coordinator pane', () => {
    const withPane = boardWith([paneItem('tab_1:leaf_c')])
    const other = boardWith([paneItem('tab_1:leaf_x')])
    const changed = bindRunToBoards([withPane, other], {
      id: 'run_1',
      coordinatorPaneKey: 'tab_1:leaf_c'
    })
    expect(changed.map((b) => b.id)).toEqual([withPane.id])
    expect(changed[0].runs).toEqual([
      { target: { kind: 'local' }, runId: 'run_1', state: 'bound', source: 'auto' }
    ])
  })

  it('never rebinds a detached run nor binds without a coordinator pane', () => {
    const detached: CanvasBoard = {
      ...boardWith([paneItem('tab_1:leaf_c')]),
      runs: [{ target: { kind: 'local' }, runId: 'run_1', state: 'detached', source: 'auto' }]
    }
    expect(
      bindRunToBoards([detached], { id: 'run_1', coordinatorPaneKey: 'tab_1:leaf_c' })
    ).toEqual([])
    expect(
      bindRunToBoards([boardWith([paneItem('tab_1:leaf_c')])], {
        id: 'run_2',
        coordinatorPaneKey: null
      })
    ).toEqual([])
  })

  it('ignores a pane of another host with the same key', () => {
    const board = boardWith([
      paneItem('tab_1:leaf_c', { kind: 'environment', environmentId: 'env_1' })
    ])
    expect(bindRunToBoards([board], { id: 'run_1', coordinatorPaneKey: 'tab_1:leaf_c' })).toEqual(
      []
    )
  })
})
