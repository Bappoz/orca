import { afterEach, describe, expect, it } from 'vitest'
import { eraseRpcMethods, isStreamingMethod, type RpcContext } from '../../../core'
import { ORCHESTRATION_METHODS } from '../orchestration'
import { createOrchestrationRpcHarness } from '../rpc-test-harness'
import type { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'

describe('orchestration run graph methods', () => {
  const h = createOrchestrationRpcHarness()

  afterEach(() => {
    h.cleanup()
  })

  // Each change is announced after a microtask; a macrotask lets the stream settle.
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

  function subscribe(params: { id: string }, ctx: RpcContext, emit: (frame: unknown) => void) {
    const method = eraseRpcMethods(ORCHESTRATION_METHODS).find(
      (m) => m.name === 'orchestration.runGraphSubscribe'
    )
    if (!method || !isStreamingMethod(method)) {
      throw new Error('orchestration.runGraphSubscribe is not a streaming method')
    }
    const abort = new AbortController()
    const done = method.handler(
      method.params?.parse(params),
      { ...ctx, signal: abort.signal },
      emit
    )
    return {
      stop: async () => {
        abort.abort()
        await done
      }
    }
  }

  it('runGraph returns the graph and refuses an unknown run with run_not_found', async () => {
    const { db, ctx } = h.setup(false)
    const run = db.createRun({
      objective: 'graph',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: 'p'
    })

    await expect(h.call('orchestration.runGraph', { id: run.id }, ctx)).resolves.toMatchObject({
      graph: { run: { id: run.id, objective: 'graph' }, tasks: [] }
    })
    await expect(
      h.call('orchestration.runGraph', { id: 'run_missing' }, ctx)
    ).rejects.toMatchObject({
      code: 'run_not_found'
    })
  })

  it('runGraphSubscribe re-emits on its own run only, null once removed, end on close', async () => {
    const state = h.setup(false)
    const db: OrchestrationDb = state.db
    const run = db.createRun({
      objective: 'watched',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: 'p'
    })
    await flush()
    const frames: unknown[] = []
    const stream = subscribe({ id: run.id }, state.ctx, (frame) => frames.push(frame))
    await flush()
    expect(frames).toEqual([{ type: 'snapshot', graph: expect.objectContaining({ tasks: [] }) }])

    db.createRun({ objective: 'other', coordinatorHandle: 'term_o', coordinatorPaneKey: 'po' })
    await flush()
    expect(frames).toHaveLength(1)

    const task = db.createTask({ runId: run.id, spec: 't' })
    await flush()
    expect(frames.at(-1)).toMatchObject({
      type: 'snapshot',
      graph: { tasks: [expect.objectContaining({ id: task.id })] }
    })

    db.db.prepare('DELETE FROM tasks WHERE run_id = ?').run(run.id)
    db.db.prepare('DELETE FROM runs WHERE id = ?').run(run.id)
    await flush()
    expect(frames.at(-1)).toEqual({ type: 'snapshot', graph: null })

    await stream.stop()
    expect(frames.at(-1)).toEqual({ type: 'end' })
  })

  it('runGraphUnsubscribe ends the stream its request opened on that connection', async () => {
    const state = h.setup(false)
    const run = state.db.createRun({
      objective: 'remote',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: 'p'
    })
    const frames: unknown[] = []
    const remoteCtx = { ...state.ctx, connectionId: 'conn_1', requestId: 'req_1' }
    void subscribe({ id: run.id }, remoteCtx, (frame) => frames.push(frame))
    await flush()

    await expect(
      h.call('orchestration.runGraphUnsubscribe', { subscriptionId: 'req_1' }, remoteCtx)
    ).resolves.toEqual({ unsubscribed: true })
    await flush()

    expect(frames.at(-1)).toEqual({ type: 'end' })
  })
})
