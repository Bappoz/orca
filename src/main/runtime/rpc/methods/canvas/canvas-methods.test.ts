import { describe, expect, it, vi } from 'vitest'
import type { CanvasBoard, CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { memoryCanvasStore } from '../../../canvas/canvas.test-fixture'
import { OrcaRuntimeService } from '../../../orca-runtime'
import { RpcDispatcher } from '../../dispatcher'
import { eraseRpcMethods, isStreamingMethod } from '../../core'
import {
  createSessionCallerHarness,
  resultOf,
  SESSION_X
} from '../../orchestration/callers/session.test-fixture'
import { CANVAS_METHODS } from './canvas-methods'

const hostRef = vi.hoisted((): { current: unknown } => ({ current: null }))
vi.mock(
  '../../../../native-chat/agent-session-wire/host/structured-agent-session-registry',
  () => ({
    getStructuredAgentSessionHost: () => hostRef.current,
    onStructuredAgentSessionHostChanged: () => () => {}
  })
)

function setup() {
  const { store } = memoryCanvasStore()
  const runtime = new OrcaRuntimeService(store)
  const dispatcher = new RpcDispatcher({ runtime, methods: CANVAS_METHODS })
  let id = 0
  const call = async (
    method: string,
    params: unknown,
    caller: { kind: 'desktop' } | { kind: 'local-cli' } = { kind: 'desktop' }
  ) => {
    const response = await dispatcher.dispatch(
      { id: `r${++id}`, authToken: 'tok', method, params },
      { caller }
    )
    if (!response.ok) {
      throw response.error
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: these tests read only the board and items the canvas methods return.
    return response.result as { board: CanvasBoard; upserted: CanvasItem[] }
  }
  return { call, runtime }
}

describe('canvas methods', () => {
  it('round-trips a note through canvas.apply and preserves error codes', async () => {
    const { call } = setup()
    const { board } = await call('canvas.boardCreate', { name: 'B' })
    const { upserted } = await call('canvas.apply', {
      boardId: board.id,
      ops: [{ op: 'create', item: { kind: 'note', markdown: 'hi', color: 'default' } }]
    })
    expect(upserted).toMatchObject([{ kind: 'note', markdown: 'hi', author: { kind: 'user' } }])
    await expect(
      call('canvas.apply', {
        boardId: board.id,
        ops: [{ op: 'delete', id: upserted[0].id, expectedRev: 9 }]
      })
    ).rejects.toMatchObject({ code: 'stale_rev' })
    await expect(call('canvas.boardGet', { boardId: 'cb_missing' })).rejects.toMatchObject({
      code: 'board_not_found'
    })
  })

  it('stamps a CLI without terminal proof as cli and refuses its board ops', async () => {
    const { call } = setup()
    const { board } = await call('canvas.boardCreate', { name: 'B' })
    const { upserted } = await call(
      'canvas.apply',
      {
        boardId: board.id,
        ops: [{ op: 'create', item: { kind: 'note', markdown: 'x' } }],
        from: 'term_1'
      },
      { kind: 'local-cli' }
    )
    expect(upserted[0].author).toEqual({ kind: 'cli' })
    await expect(
      call('canvas.boardDelete', { boardId: board.id }, { kind: 'local-cli' })
    ).rejects.toMatchObject({ code: 'not_permitted' })
  })

  it('stamps a canvas write with the calling session without terminal proof', async () => {
    const harness = createSessionCallerHarness(hostRef)
    try {
      const { runtime } = setup()
      const canvas = runtime.getCanvasService()
      vi.spyOn(harness.runtime, 'getCanvasService').mockReturnValue(canvas)
      const board = canvas.createBoard({ kind: 'user' }, { name: 'B' })
      const dispatcher = new RpcDispatcher({ runtime: harness.runtime, methods: CANVAS_METHODS })
      const response = await dispatcher.dispatch({
        id: 'canvas-session-write',
        authToken: 'test',
        method: 'canvas.apply',
        params: {
          boardId: board.id,
          ops: [{ op: 'create', item: { kind: 'note', markdown: 'n' } }]
        },
        orchestrationCompatibilityEvidence: { agentSessionId: SESSION_X }
      })
      expect(resultOf(response).upserted).toMatchObject([
        { author: { kind: 'agent', id: expect.stringContaining(SESSION_X) } }
      ])
    } finally {
      harness.close()
    }
  })

  it('ends the board stream on its own when the board is deleted', async () => {
    const { call, runtime } = setup()
    const { board } = await call('canvas.boardCreate', { name: 'B' })
    const method = eraseRpcMethods(CANVAS_METHODS).find((m) => m.name === 'canvas.subscribe')
    if (!method || !isStreamingMethod(method)) {
      throw new Error('canvas.subscribe is not a streaming method')
    }
    const frames: unknown[] = []
    let settled = false
    void Promise.resolve(
      method.handler(
        method.params?.parse({ boardId: board.id }),
        { runtime, connectionId: 'conn_1', requestId: 'req_1' },
        (frame) => frames.push(frame)
      )
    ).then(() => {
      settled = true
    })
    await call('canvas.boardDelete', { boardId: board.id })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(settled).toBe(true)
    // A late unsubscribe from the client finds the stream already released: no trailing `end`.
    runtime.releaseSubscriptionByRequest('conn_1', 'req_1')
    expect(frames).toEqual([expect.objectContaining({ type: 'snapshot' }), { type: 'deleted' }])
  })

  it('streams a snapshot and changes, and canvas.unsubscribe ends the stream its request opened', async () => {
    const { call, runtime } = setup()
    const { board } = await call('canvas.boardCreate', { name: 'B' })
    const method = eraseRpcMethods(CANVAS_METHODS).find((m) => m.name === 'canvas.subscribe')
    if (!method || !isStreamingMethod(method)) {
      throw new Error('canvas.subscribe is not a streaming method')
    }
    const frames: unknown[] = []
    void method.handler(
      method.params?.parse({ boardId: board.id }),
      { runtime, connectionId: 'conn_1', requestId: 'req_1' },
      (frame) => frames.push(frame)
    )
    await call('canvas.apply', {
      boardId: board.id,
      ops: [{ op: 'create', item: { kind: 'text', text: 't' } }]
    })
    runtime.releaseSubscriptionByRequest('conn_1', 'req_1')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(frames).toEqual([
      expect.objectContaining({ type: 'snapshot' }),
      expect.objectContaining({
        type: 'changes',
        upserted: [expect.objectContaining({ text: 't' })]
      }),
      { type: 'end' }
    ])
  })
})
