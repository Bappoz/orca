import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import '../../orchestration/db/contract-constants'
import '../../orchestration/db/messages/mailbox-routing-page'
import '../../orchestration/db/dispatch-row-writer'
import '../../orchestration/db/attempt-outcome-projection'

describe('runtime run graph relay', () => {
  const databases: OrchestrationDb[] = []

  afterEach(() => {
    for (const database of databases) {
      database.close()
    }
    databases.length = 0
  })

  function createDb(): OrchestrationDb {
    const database = new OrchestrationDb(':memory:')
    databases.push(database)
    return database
  }

  it('keeps delivering run graph changes after the database is replaced', async () => {
    const runtime = new OrcaRuntimeService()
    const first = createDb()
    runtime.setOrchestrationDb(first)
    const seen: string[] = []
    runtime.watchOrchestrationRunGraph((ids) => seen.push(...ids))

    const next = createDb()
    runtime.setOrchestrationDb(next)
    const run = next.createRun({ objective: 'x', coordinatorHandle: 'c', coordinatorPaneKey: 'p' })
    first.createRun({ objective: 'stale', coordinatorHandle: 'c', coordinatorPaneKey: 'p' })
    await Promise.resolve()

    expect(seen).toEqual([run.id])
  })

  it('keeps telling the other runtime listeners when one throws', async () => {
    const runtime = new OrcaRuntimeService()
    const db = createDb()
    runtime.setOrchestrationDb(db)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const seen: string[] = []
    runtime.watchOrchestrationRunGraph(() => {
      throw new Error('broken stream')
    })
    runtime.watchOrchestrationRunGraph((ids) => seen.push(...ids))
    const run = db.createRun({ objective: 'x', coordinatorHandle: 'c', coordinatorPaneKey: 'p' })
    await Promise.resolve()

    expect(seen).toEqual([run.id])
    warn.mockRestore()
  })
})
