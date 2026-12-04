import { afterEach, describe, expect, it } from 'vitest'
import { memoryCanvasStore } from '../../canvas/canvas.test-fixture'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import '../../orchestration/db/contract-constants'
import '../../orchestration/db/messages/mailbox-routing-page'
import '../../orchestration/db/dispatch-row-writer'
import '../../orchestration/db/attempt-outcome-projection'

describe('runtime canvas run binding', () => {
  const databases: OrchestrationDb[] = []

  afterEach(() => {
    for (const database of databases.splice(0)) {
      database.close()
    }
  })

  it('binds a new Run to the board holding its coordinator with no canvas view open', async () => {
    const { store } = memoryCanvasStore()
    const runtime = new OrcaRuntimeService(store)
    const db = new OrchestrationDb(':memory:')
    databases.push(db)
    runtime.setOrchestrationDb(db)
    const canvas = runtime.getCanvasService()
    const board = canvas.createBoard({ kind: 'user' }, { name: 'B' })
    await canvas.apply({ kind: 'user' }, board.id, [
      {
        op: 'create',
        item: {
          kind: 'pane',
          pane: {
            target: { kind: 'local' },
            worktreeId: 'wt',
            tabId: 'tab_c',
            paneKey: 'tab_c:leaf_c'
          }
        }
      }
    ])

    const run = db.createRun({
      objective: 'x',
      coordinatorHandle: 'term_c',
      coordinatorPaneKey: 'tab_c:leaf_c'
    })
    await Promise.resolve()

    expect(canvas.getBoard(board.id).runs).toEqual([
      { target: { kind: 'local' }, runId: run.id, state: 'bound', source: 'auto' }
    ])
  })
})
