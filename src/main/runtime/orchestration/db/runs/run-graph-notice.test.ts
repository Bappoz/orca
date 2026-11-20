import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrchestrationDb } from '../orchestration-db'
import '../contract-constants'
import '../messages/mailbox-routing-page'
import '../dispatch-row-writer'
import '../attempt-outcome-projection'
import { readRunGraph } from './run-graph-read'

describe('run graph change notice', () => {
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

  function createRun(db: OrchestrationDb, pane: string) {
    return db.createRun({
      objective: pane,
      coordinatorHandle: `term_${pane}`,
      coordinatorPaneKey: `tab_${pane}:leaf_${pane}`,
      coordinatorOrcaSessionId: null
    })
  }

  it('announces each touched run once per tick, after the writes', async () => {
    const db = createDb()
    const seen: string[][] = []
    db.runGraphChanges.subscribe((ids) => seen.push([...ids].sort()))
    const r1 = createRun(db, 'one')
    const r2 = createRun(db, 'two')
    db.createTask({ runId: r1.id, spec: 't' })
    db.insertMessage({
      runId: r1.id,
      from: 'term_one',
      to: 'term_w',
      subject: 's',
      type: 'dispatch'
    })

    expect(seen).toEqual([])
    await Promise.resolve()

    expect(seen).toEqual([[r1.id, r2.id].sort()])
  })

  it('still announces a rolled-back write and the reread sees committed rows only', async () => {
    const db = createDb()
    const run = createRun(db, 'one')
    await Promise.resolve()
    const seen: string[] = []
    db.runGraphChanges.subscribe((ids) => seen.push(...ids))

    db.db.exec('BEGIN')
    db.createTask({ runId: run.id, spec: 'gone' })
    db.db.exec('ROLLBACK')
    await Promise.resolve()

    expect(seen).toEqual([run.id])
    expect(readRunGraph(db, run.id)?.tasks).toEqual([])
  })

  it('stays silent once the database is closed', async () => {
    const db = new OrchestrationDb(':memory:')
    const seen: string[] = []
    db.runGraphChanges.subscribe((ids) => seen.push(...ids))
    createRun(db, 'one')
    db.close()
    await Promise.resolve()

    expect(seen).toEqual([])
  })

  it('puts no per-row trigger on message deletes, so a reset keeps SQLite truncate', () => {
    const db = createDb()
    const triggers = db.db
      .prepare(
        "SELECT name FROM sqlite_temp_master WHERE type = 'trigger' AND tbl_name = 'messages' AND name LIKE 'orca_run_graph_%'"
      )
      .all()
    expect(triggers).toEqual([{ name: 'orca_run_graph_messages_insert' }])
  })

  it('announces every run after resetMessages', async () => {
    const db = createDb()
    const r1 = createRun(db, 'one')
    const r2 = createRun(db, 'two')
    db.insertMessage({ runId: r1.id, from: 'term_one', to: 'term_w', subject: 's', type: 'status' })
    await Promise.resolve()
    const seen: string[] = []
    db.runGraphChanges.subscribe((ids) => seen.push(...ids))

    db.resetMessages()
    await Promise.resolve()

    // Every Run, the built-in legacy one included: none keeps mail after the reset.
    expect(seen).toEqual(expect.arrayContaining([r1.id, r2.id]))
    expect(new Set(seen).size).toBe(seen.length)
  })

  it('keeps telling the other listeners when one throws', async () => {
    const db = createDb()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const seen: string[] = []
    db.runGraphChanges.subscribe(() => {
      throw new Error('broken reader')
    })
    db.runGraphChanges.subscribe((ids) => seen.push(...ids))
    const run = createRun(db, 'one')
    await Promise.resolve()

    expect(seen).toEqual([run.id])
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})
