import { afterEach, expect, it } from 'vitest'
import { OrchestrationDb } from '../orchestration-db'
import '../contract-constants'
import '../messages/mailbox-routing-page'
import '../dispatch-row-writer'
import '../attempt-outcome-projection'
import { RUN_GRAPH_MESSAGES_SQL, readRunGraph } from './run-graph-read'

// Perf contract (Codex review of orchestration.runGraph): a Run with a few visible messages and a long
// heartbeat history made every graph read walk the heartbeats through idx_messages_run_sequence to fill
// its LIMIT. The newest-mail query must run on the partial index that holds no heartbeats.

const HEARTBEATS = 1000
const databases: OrchestrationDb[] = []

afterEach(() => {
  for (const database of databases.splice(0)) {
    database.close()
  }
})

it('reads the newest mail through an index that holds no heartbeats', () => {
  const db = new OrchestrationDb(':memory:')
  databases.push(db)
  const run = db.createRun({
    objective: 'beats',
    coordinatorHandle: 'term_c',
    coordinatorPaneKey: 'tab_c:leaf_c',
    coordinatorOrcaSessionId: null
  })
  db.insertMessage({ runId: run.id, from: 'term_c', to: 'term_w', subject: 'go', type: 'dispatch' })
  for (let beat = 0; beat < HEARTBEATS; beat++) {
    db.insertMessage({
      runId: run.id,
      from: 'term_w',
      to: 'term_c',
      subject: 'beat',
      type: 'heartbeat'
    })
  }

  const plan = db.db.prepare(`EXPLAIN QUERY PLAN ${RUN_GRAPH_MESSAGES_SQL}`).all(run.id, 100)

  expect(plan).toEqual([
    expect.objectContaining({
      detail: 'SEARCH messages USING INDEX idx_messages_run_visible_sequence (run_id=?)'
    })
  ])
  expect(readRunGraph(db, run.id)?.messages.map((message) => message.subject)).toEqual(['go'])
})
