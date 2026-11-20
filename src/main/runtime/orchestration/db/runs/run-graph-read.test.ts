import { afterEach, describe, expect, it } from 'vitest'
import { OrchestrationDb } from '../orchestration-db'
import '../contract-constants'
import '../messages/mailbox-routing-page'
import '../dispatch-row-writer'
import '../attempt-outcome-projection'
import { RUN_GRAPH_MESSAGE_LIMIT } from '../../../../../shared/orchestration/orchestration-run-graph'
import { readRunGraph } from './run-graph-read'

describe('readRunGraph', () => {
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

  function createRun(db: OrchestrationDb, objective = 'canvas') {
    return db.createRun({
      objective,
      coordinatorHandle: 'term_c',
      coordinatorPaneKey: 'tab_c:leaf_c',
      coordinatorOrcaSessionId: null
    })
  }

  it('projects tasks, dispatches and recent messages of one run', () => {
    const db = createDb()
    const run = createRun(db)
    const a = db.createTask({ runId: run.id, spec: 'a', taskTitle: 'A' })
    const b = db.createTask({ runId: run.id, spec: 'b', deps: [a.id], parentId: a.id })
    const dispatch = db.createDispatchContext({
      taskId: a.id,
      assigneeHandle: 'term_w',
      assigneePaneKey: 'tab_w:leaf_w',
      creator: { kind: 'system' },
      maxDepth: Number.MAX_SAFE_INTEGER
    })
    db.insertMessage({
      runId: run.id,
      from: 'term_c',
      to: 'term_w',
      subject: 'go',
      body: 'secret body',
      payload: '{"secret":true}',
      type: 'dispatch'
    })
    db.insertMessage({
      runId: run.id,
      from: 'term_w',
      to: 'term_c',
      subject: 'beat',
      type: 'heartbeat'
    })

    const graph = readRunGraph(db, run.id)

    expect(graph?.run).toMatchObject({
      id: run.id,
      objective: 'canvas',
      coordinatorHandle: 'term_c',
      coordinatorPaneKey: 'tab_c:leaf_c'
    })
    expect(graph?.tasks.map((task) => [task.id, task.deps, task.parentId, task.title])).toEqual([
      [a.id, [], null, 'A'],
      [b.id, [a.id], a.id, 'b']
    ])
    expect(graph?.dispatches).toEqual([
      expect.objectContaining({
        id: dispatch.id,
        taskId: a.id,
        depth: 1,
        creatorDispatchId: null,
        assigneeHandle: 'term_w',
        assigneePaneKey: 'tab_w:leaf_w'
      })
    ])
    expect(graph?.messages).toHaveLength(1)
    expect(graph?.messages[0]).toMatchObject({
      type: 'dispatch',
      subject: 'go',
      from: 'term_c',
      to: 'term_w'
    })
    expect(graph?.messages[0]).not.toHaveProperty('body')
    expect(graph?.messages[0]).not.toHaveProperty('payload')
  })

  it('keeps only the newest RUN_GRAPH_MESSAGE_LIMIT messages, oldest first', () => {
    const db = createDb()
    const run = createRun(db, 'busy')
    for (let i = 0; i < RUN_GRAPH_MESSAGE_LIMIT + 5; i++) {
      db.insertMessage({
        runId: run.id,
        from: 'term_c',
        to: 'term_w',
        subject: `m${i}`,
        type: 'status'
      })
    }

    const subjects = readRunGraph(db, run.id)?.messages.map((message) => message.subject)

    expect(subjects).toHaveLength(RUN_GRAPH_MESSAGE_LIMIT)
    expect(subjects?.[0]).toBe('m5')
    expect(subjects?.at(-1)).toBe(`m${RUN_GRAPH_MESSAGE_LIMIT + 4}`)
  })

  it('returns null for an unknown run', () => {
    expect(readRunGraph(createDb(), 'run_missing')).toBeNull()
  })

  it('spells every timestamp as UTC ISO with an explicit Z', () => {
    const db = createDb()
    const run = createRun(db, 'clock')
    const task = db.createTask({ runId: run.id, spec: 'a' })
    db.createDispatchContext({
      taskId: task.id,
      assigneeHandle: 'term_w',
      creator: { kind: 'system' },
      maxDepth: Number.MAX_SAFE_INTEGER
    })
    db.insertMessage({
      runId: run.id,
      from: 'term_c',
      to: 'term_w',
      subject: 'go',
      type: 'dispatch'
    })

    const graph = readRunGraph(db, run.id)
    const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/

    expect(graph?.run.createdAt).toMatch(iso)
    expect(graph?.tasks[0].createdAt).toMatch(iso)
    expect(graph?.dispatches[0].createdAt).toMatch(iso)
    expect(graph?.messages[0].createdAt).toMatch(iso)
  })
})
