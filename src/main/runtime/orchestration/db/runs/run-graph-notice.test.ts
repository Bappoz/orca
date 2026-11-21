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
    expect(triggers).toContainEqual({ name: 'orca_run_graph_messages_insert' })
    expect(triggers).not.toContainEqual({ name: expect.stringMatching(/_delete$/) })
  })

  describe('writes that cannot change the projected graph', () => {
    async function settled(db: OrchestrationDb) {
      const run = createRun(db, 'one')
      const task = db.createTask({ runId: run.id, spec: 't' })
      const dispatch = db.createDispatchContext({
        taskId: task.id,
        assigneeHandle: 'term_w',
        creator: { kind: 'system' },
        maxDepth: Number.MAX_SAFE_INTEGER
      })
      await Promise.resolve()
      const seen: string[][] = []
      db.runGraphChanges.subscribe((ids) => seen.push([...ids]))
      return { run, dispatch, seen }
    }

    it('stays silent for a heartbeat message insert', async () => {
      const db = createDb()
      const { run, seen } = await settled(db)

      db.insertMessage({
        runId: run.id,
        from: 'term_w',
        to: 'term_c',
        subject: 'beat',
        type: 'heartbeat'
      })
      await Promise.resolve()

      expect(seen).toEqual([])
    })

    it('stays silent for a last_heartbeat_at-only dispatch update', async () => {
      const db = createDb()
      const { dispatch, seen } = await settled(db)

      db.recordHeartbeat(dispatch.id, '2026-01-01 00:00:00')
      await Promise.resolve()

      expect(seen).toEqual([])
    })

    it('still announces a status message insert and a dispatch status change', async () => {
      const db = createDb()
      const { run, dispatch, seen } = await settled(db)

      db.insertMessage({
        runId: run.id,
        from: 'term_w',
        to: 'term_c',
        subject: 's',
        type: 'status'
      })
      await Promise.resolve()
      db.db
        .prepare("UPDATE dispatch_contexts SET status = 'completed' WHERE id = ?")
        .run(dispatch.id)
      await Promise.resolve()

      expect(seen).toEqual([[run.id], [run.id]])
    })
  })

  describe('message updates', () => {
    function mail(db: OrchestrationDb) {
      const run = createRun(db, 'one')
      const message = db.insertMessage({
        runId: run.id,
        from: 'term_c',
        to: 'term_w',
        subject: 's',
        type: 'status'
      })
      return { run, message }
    }

    async function watch(db: OrchestrationDb) {
      await Promise.resolve()
      const seen: string[][] = []
      db.runGraphChanges.subscribe((ids) => seen.push([...ids].sort()))
      return seen
    }

    it.each([
      ['to_handle', "to_handle = 'dispatch:ctx_1'"],
      ['from_handle', "from_handle = 'term_x'"],
      ['type', "type = 'escalation'"],
      ['subject', "subject = 'renamed'"],
      ['thread_id', "thread_id = 'msg_thread'"]
    ])('announces the run when a projected column (%s) changes', async (_column, assignment) => {
      const db = createDb()
      const { run, message } = mail(db)
      const seen = await watch(db)

      db.db.prepare(`UPDATE messages SET ${assignment} WHERE id = ?`).run(message.id)
      await Promise.resolve()

      expect(seen).toEqual([[run.id]])
    })

    it('announces both runs when a message moves between runs', async () => {
      const db = createDb()
      const { run, message } = mail(db)
      const other = createRun(db, 'two')
      const seen = await watch(db)

      db.db.prepare('UPDATE messages SET run_id = ? WHERE id = ?').run(other.id, message.id)
      await Promise.resolve()

      expect(seen).toEqual([[run.id, other.id].sort()])
    })

    it('stays silent for delivery and read-state updates', async () => {
      const db = createDb()
      const { message } = mail(db)
      const seen = await watch(db)

      db.db
        .prepare(
          "UPDATE messages SET read = 1, delivered_at = datetime('now'), pointer_enter_pending = 0, body = 'x' WHERE id = ?"
        )
        .run(message.id)
      await Promise.resolve()

      expect(seen).toEqual([])
    })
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
