import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTestBot } from '../../../../shared/bots/bot.test-fixture'
import { ORCHESTRATION_PERSON_APPROVALS_CLIENT_CAPABILITY } from '../../../../shared/orchestration/orchestration-runtime-capabilities'
import type * as BotChatSession from '../../../bots/bot-chat-session'
import { CanvasAssetStore, type CanvasAsset } from '../../canvas/canvas-asset-store'
import { CanvasService } from '../../canvas/canvas-service'
import { memoryCanvasStore } from '../../canvas/canvas.test-fixture'
import { OrcaRuntimeService } from '../../orca-runtime'
import { eraseRpcMethods } from '../core'
import { RpcDispatcher } from '../dispatcher'
import {
  createSessionCallerHarness,
  SESSION_X,
  type SessionHostRef
} from '../orchestration/callers/session.test-fixture'
import { BOT_CANVAS_ASK_METHOD } from './bots-canvas-ask'

type ChatStub = {
  sends: { sessionId: string; personsMessage?: boolean }[]
  closed: string[]
  closeResult: { stopped: boolean; reason?: string }
  recordFault: boolean
  whileStarting: () => unknown
  /** What the host does with a turn; set per test. */
  take: () => Promise<unknown>
  hostRef: SessionHostRef
}

const chat = vi.hoisted((): ChatStub => ({
  sends: [],
  closed: [],
  closeResult: { stopped: true },
  recordFault: false,
  whileStarting: () => undefined,
  take: async () => ({}),
  hostRef: { current: null }
}))

vi.mock('../../../native-chat/agent-session-wire/host/structured-agent-session-registry', () => ({
  getStructuredAgentSessionHost: () => chat.hostRef.current,
  onStructuredAgentSessionHostChanged: () => () => {}
}))

// The real bot chat send over a fake host; only the chat's creation and close are stubbed.
vi.mock('../../../bots/bot-chat-session', async (actual) => {
  const real = await actual<typeof BotChatSession>()
  return {
    ...real,
    startBotSession: async () => {
      await chat.whileStarting()
      return 'chat-new'
    },
    closeBotSession: async (_runtime: unknown, sessionId: string) => {
      chat.closed.push(sessionId)
      return chat.closeResult
    },
    requireStructuredHost: async () => ({ setUserConversationName: async () => {} }),
    runtimeBotChats: (runtime: OrcaRuntimeService) =>
      real.botChatSessions({
        bots: { list: () => runtime.bots.list(), setChatSession: async () => BOT },
        host: () => real.requireStructuredHost(runtime),
        createChat: async () => {},
        showTab: async () => {},
        closeChat: async () => ({ stopped: true }),
        dropUnreadMail: async () => {}
      })
  }
})

const BOT = makeTestBot({
  id: 'b1',
  agent: 'claude',
  chatSessionId: 'chat-home',
  folderWorkspaceId: 'home-1'
})

const FAKE_HOST = {
  deps: {
    store: {
      getConversation: (sessionId: string) => ({ sessionId, provider: 'claude' }),
      requireWritableRecord: () => {
        if (chat.recordFault) {
          throw new Error('record missing')
        }
        return { lease: { runtimeFence: 1 } }
      }
    }
  },
  send: async (_caller: unknown, input: { envelope: { sessionId: string } }) => {
    chat.sends.push({ ...input, sessionId: input.envelope.sessionId })
    return chat.take()
  },
  waitForSendSettlement: async () => undefined
}

const queued = async () => ({ ok: true, value: { clientMessageId: 'm1', queued: {} } })
const refused = async () => ({
  ok: false,
  refusal: { code: 'agent_session_busy', message: 'The chat refused.' }
})
chat.take = queued

afterEach(() => {
  chat.sends.length = 0
  chat.closed.length = 0
  chat.closeResult = { stopped: true }
  chat.recordFault = false
  chat.whileStarting = () => undefined
  chat.take = queued
  chat.hostRef.current = null
})

type DispatchContext = Parameters<RpcDispatcher['dispatch']>[1]
type PairedOverrides = Partial<NonNullable<DispatchContext>>

async function setup(runtime = new OrcaRuntimeService(memoryCanvasStore().store)) {
  chat.hostRef.current ??= FAKE_HOST
  vi.spyOn(runtime, 'ensureStructuredAgentSessionHost').mockResolvedValue()
  vi.spyOn(runtime.bots, 'assertEnabled').mockImplementation(() => {})
  vi.spyOn(runtime.bots, 'list').mockReturnValue([BOT])
  const canvas: CanvasService = runtime.getCanvasService()
  const board = canvas.createBoard({ kind: 'user' }, { name: 'B' })
  const { upserted } = await canvas.apply({ kind: 'user' }, board.id, [
    { op: 'create', item: { kind: 'note', markdown: 'hi', color: 'default' } }
  ])
  const noteId = upserted[0].id
  const dispatcher = new RpcDispatcher({
    runtime,
    methods: eraseRpcMethods([BOT_CANVAS_ASK_METHOD])
  })
  const ask = (
    where: 'home' | 'new',
    context: DispatchContext = { caller: { kind: 'desktop' } },
    extra: Record<string, unknown> = {}
  ) =>
    dispatcher.dispatch(
      {
        id: 'r1',
        authToken: 'tok',
        method: 'bots.canvasAsk',
        params: {
          botId: 'b1',
          chat: where,
          ask: { boardId: board.id, itemIds: [noteId], runs: [], objective: 'why?' }
        },
        ...extra
      },
      context
    )
  const comments = () => canvas.getBoard(board.id).items.filter((item) => item.kind === 'comment')
  const replyFirst = (then: () => Promise<unknown>) => async () => {
    const [comment] = comments()
    await canvas.apply({ kind: 'cli' }, board.id, [
      { op: 'comment-reply', id: comment.id, body: 'on it' }
    ])
    return then()
  }
  return { ask, comments, canvas, board, noteId, replyFirst }
}

const paired = (over: PairedOverrides = {}): DispatchContext => ({
  caller: { kind: 'paired-device', deviceId: 'd1' },
  clientCapabilities: [ORCHESTRATION_PERSON_APPROVALS_CLIENT_CAPABILITY],
  ...over
})

describe('bots.canvasAsk authority', () => {
  it('takes a person at the desktop or a paired window that says it is one', async () => {
    for (const context of [{ caller: { kind: 'desktop' as const } }, paired()]) {
      const { ask, comments } = await setup()
      await expect(ask('home', context)).resolves.toMatchObject({ ok: true })
      expect(comments()).toHaveLength(1)
    }
  })

  it('refuses every other caller before any chat, send or board write', async () => {
    const refusedCallers: DispatchContext[] = [
      { caller: { kind: 'local-cli' } },
      paired({ caller: { kind: 'paired-device', deviceId: 'd1', agent: true } }),
      paired({ clientCapabilities: [] }),
      paired({ callerScope: { kind: 'mobile' } }),
      paired({ callerScope: { kind: 'runtime-paired', grants: [] }, clientCapabilities: [] })
    ]
    for (const context of refusedCallers) {
      const { ask, comments } = await setup()
      await expect(ask('new', context)).resolves.toMatchObject({ ok: false })
      expect(comments()).toHaveLength(0)
    }
    expect(chat.sends).toHaveLength(0)
    expect(chat.closed).toHaveLength(0)
  })

  it("refuses an agent session that reaches it over the desktop's own route", async () => {
    const harness = createSessionCallerHarness(chat.hostRef)
    try {
      const boards = new OrcaRuntimeService(memoryCanvasStore().store)
      vi.spyOn(harness.runtime, 'getCanvasService').mockReturnValue(boards.getCanvasService())
      const { ask, comments } = await setup(harness.runtime)
      await expect(
        ask('home', undefined, {
          orchestrationCompatibilityEvidence: { agentSessionId: SESSION_X }
        })
      ).resolves.toMatchObject({ ok: false })
      expect(comments()).toHaveLength(0)
      expect(chat.sends).toHaveLength(0)
    } finally {
      harness.close()
    }
  })
})

describe('bots.canvasAsk delivery', () => {
  for (const where of ['home', 'new'] as const) {
    const sessionId = where === 'home' ? 'chat-home' : 'chat-new'

    it(`writes the comment before the ${where} chat is told, so the bot can answer at once`, async () => {
      const { ask, comments, replyFirst } = await setup()
      chat.take = replyFirst(queued)
      await expect(ask(where)).resolves.toMatchObject({
        ok: true,
        result: { sessionId, delivery: 'accepted' }
      })
      expect(comments()).toMatchObject([
        { askedBot: { botId: 'b1', sessionId }, thread: [{ body: 'why?' }, { body: 'on it' }] }
      ])
      expect(chat.sends).toMatchObject([{ sessionId, personsMessage: true }])
    })

    it(`takes the comment back when the ${where} chat refuses the turn`, async () => {
      const { ask, comments } = await setup()
      chat.take = refused
      await expect(ask(where)).resolves.toMatchObject({ ok: false })
      expect(comments()).toHaveLength(0)
      expect(chat.closed).toEqual(where === 'new' ? ['chat-new'] : [])
    })

    it(`keeps an answered comment and its ${where} chat even when the turn is refused`, async () => {
      const { ask, comments, replyFirst } = await setup()
      chat.take = replyFirst(refused)
      await expect(ask(where)).resolves.toMatchObject({ ok: false })
      expect(comments()).toHaveLength(1)
      expect(chat.closed).toHaveLength(0)
    })

    it(`keeps both and says unknown when the ${where} send fails after it started`, async () => {
      const { ask, comments } = await setup()
      chat.take = async () => {
        throw new Error('host socket closed')
      }
      await expect(ask(where)).resolves.toMatchObject({
        ok: true,
        result: { sessionId, delivery: 'unknown' }
      })
      expect(comments()).toHaveLength(1)
      expect(chat.closed).toHaveLength(0)
      expect(chat.sends).toHaveLength(1)
    })
  }

  it('takes the comment back when the chat fails before the send starts', async () => {
    const { ask, comments } = await setup()
    chat.recordFault = true
    await expect(ask('new')).resolves.toMatchObject({ ok: false })
    expect(comments()).toHaveLength(0)
    expect(chat.sends).toHaveLength(0)
    expect(chat.closed).toEqual(['chat-new'])
  })

  it('sends nothing when the selected item is deleted while the new chat is made', async () => {
    const { ask, canvas, board, noteId } = await setup()
    chat.whileStarting = () =>
      canvas.apply({ kind: 'user' }, board.id, [{ op: 'delete', id: noteId, expectedRev: 1 }])
    await expect(ask('new')).resolves.toMatchObject({ ok: false })
    expect(chat.sends).toHaveLength(0)
    expect(chat.closed).toEqual(['chat-new'])
  })
})

describe('bots.canvasAsk compensation', () => {
  const answered = (dispatchState: string) => async () => ({
    ok: true,
    value: { clientMessageId: 'm1', submission: { dispatchState } }
  })

  it('takes back a turn the provider rejected and keeps an unconfirmed one', async () => {
    const rejected = await setup()
    chat.take = answered('rejected')
    await expect(rejected.ask('new')).resolves.toMatchObject({ ok: false })
    expect(rejected.comments()).toHaveLength(0)
    const pending = await setup()
    chat.take = answered('pending')
    await expect(pending.ask('new')).resolves.toMatchObject({
      ok: true,
      result: { delivery: 'unknown' }
    })
    expect(pending.comments()).toHaveLength(1)
  })

  it('keeps the new chat when its comment cannot be taken back', async () => {
    const { ask, canvas, comments } = await setup()
    chat.take = async () => {
      vi.spyOn(canvas, 'change').mockRejectedValueOnce(new Error('disk full'))
      return refused()
    }
    await expect(ask('new')).resolves.toMatchObject({ ok: false })
    expect(comments()).toHaveLength(1)
    expect(chat.closed).toHaveLength(0)
  })

  it('says so when the refused new chat would not stop', async () => {
    const { ask } = await setup()
    chat.take = refused
    chat.closeResult = { stopped: false, reason: 'busy' }
    await expect(ask('new')).resolves.toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('could not be stopped') }
    })
  })

  it('waits for a board asset write instead of making it conflict', async () => {
    const profile = mkdtempSync(join(tmpdir(), 'canvas-ask-'))
    const assets = new CanvasAssetStore(profile)
    const source: CanvasAsset = {
      kind: 'asset',
      assetId: 'a'.repeat(64),
      name: 'file',
      bytes: 1,
      mime: 'application/octet-stream'
    }
    let release = (): void => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    // Holds the asset apply between reading the board and writing it.
    assets.describe = async () => held.then(() => source)
    assets.canAttach = () => true
    assets.claim = async () => {}
    const runtime = new OrcaRuntimeService(memoryCanvasStore().store)
    const { store } = memoryCanvasStore()
    let sequence = 0
    const service = new CanvasService({
      store: () => store,
      assets,
      readRun: () => null,
      now: () => 1,
      newId: (prefix) => `${prefix}${++sequence}`
    })
    vi.spyOn(runtime, 'getCanvasService').mockReturnValue(service)
    try {
      const { ask, canvas, board, comments } = await setup(runtime)
      const queued = vi.spyOn(assets, 'runExclusive')
      const attach = canvas.apply({ kind: 'user' }, board.id, [
        { op: 'create', item: { kind: 'file', source } }
      ])
      const asked = ask('home')
      const attached = expect(attach).resolves.toMatchObject({ upserted: [{ source }] })
      // The ask has either joined the asset queue or already written past it.
      await vi.waitFor(() =>
        expect(queued.mock.calls.length >= 2 || comments().length === 1).toBe(true)
      )
      release()
      await attached
      await expect(asked).resolves.toMatchObject({ ok: true })
      expect(comments()).toHaveLength(1)
    } finally {
      release()
      await assets.dispose()
      rmSync(profile, { recursive: true, force: true })
    }
  })
})
