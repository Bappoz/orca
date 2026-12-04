import { describe, expect, it } from 'vitest'
import type { CanvasBoard } from '../../../shared/canvas/canvas-model'
import { bindRunToBoards } from './canvas-run-binding'
import { boardWith, botItem, paneItem } from './canvas.test-fixture'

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

  it('binds a bot coordinator without a pane only on the Run host, and keeps a detach', () => {
    const local = boardWith([botItem('bot_a')], 'cb_local')
    const remote = boardWith(
      [botItem('bot_a', { kind: 'environment', environmentId: 'env_1' })],
      'cb_remote'
    )
    const detached: CanvasBoard = {
      ...boardWith([botItem('bot_a')], 'cb_detached'),
      runs: [{ target: { kind: 'local' }, runId: 'run_1', state: 'detached', source: 'auto' }]
    }
    const run = { id: 'run_1', coordinatorPaneKey: null, coordinatorBotId: 'bot_a' }
    const changed = bindRunToBoards([local, remote, detached], run)
    expect(changed.map((b) => b.id)).toEqual(['cb_local'])
    expect(bindRunToBoards(changed, run)).toEqual([])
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
