import { afterEach, describe, expect, it, vi } from 'vitest'
import { RuntimeClient } from '../runtime/client'
import { CANVAS_HANDLERS } from './canvas-handlers'
import { HANDLER_GROUPS } from '../dispatch/handler-group-manifest'

const NOTE = {
  id: 'ci_1',
  kind: 'note',
  markdown: 'old',
  color: 'default',
  x: 0,
  y: 0,
  w: 240,
  h: 160,
  z: 0,
  frameId: null,
  author: { kind: 'user' },
  createdAt: 1,
  updatedAt: 1,
  rev: 3
}

function host() {
  const calls: { method: string; params: unknown }[] = []
  const call = vi.fn(async (method: string, params?: unknown) => {
    calls.push({ method, params })
    const result =
      method === 'canvas.boardGet'
        ? { board: { id: 'cb_1', name: 'B', rev: 1, runs: [], items: [NOTE] } }
        : { rev: 2, upserted: [{ ...NOTE, rev: 4 }], removed: [] }
    return { id: 'request-1', ok: true as const, result, _meta: { runtimeId: 'runtime-1' } }
  })
  const client = new RuntimeClient('/tmp/orca-canvas-cli-test', 60_000, null, null)
  vi.spyOn(client, 'call').mockImplementation(call)
  return { client, calls }
}

async function run(command: string, flags: [string, string | boolean][]) {
  const { client, calls } = host()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  await CANVAS_HANDLERS[command]!({ client, cwd: '/tmp', flags: new Map(flags), json: true })
  return calls
}

describe('orca canvas handlers', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('note add sends one create op to canvas.apply', async () => {
    vi.stubEnv('ORCA_TERMINAL_HANDLE', '')
    vi.stubEnv('ORCA_AGENT_SESSION_ID', '')
    const calls = await run('canvas note add', [
      ['board', 'cb_1'],
      ['text', 'hi'],
      ['color', 'yellow']
    ])
    expect(calls).toEqual([
      {
        method: 'canvas.apply',
        params: {
          boardId: 'cb_1',
          ops: [{ op: 'create', item: { kind: 'note', markdown: 'hi', color: 'yellow' } }],
          from: undefined
        }
      }
    ])
  })

  it('names the terminal it runs in, but not when its session already identifies it', async () => {
    vi.stubEnv('ORCA_TERMINAL_HANDLE', 'term_7')
    vi.stubEnv('ORCA_AGENT_SESSION_ID', '')
    const [fromTerminal] = await run('canvas text add', [
      ['board', 'cb_1'],
      ['text', 't']
    ])
    expect(fromTerminal.params).toMatchObject({ from: 'term_7' })

    vi.stubEnv('ORCA_AGENT_SESSION_ID', '4a1f6c2e-8b3d-4e7a-9c15-0d2b6e8f1a37')
    const [fromSession] = await run('canvas text add', [
      ['board', 'cb_1'],
      ['text', 't']
    ])
    expect(fromSession.params).toMatchObject({ from: undefined })
  })

  it('item update maps --text onto the field of the item kind, with the rev given', async () => {
    vi.stubEnv('ORCA_TERMINAL_HANDLE', '')
    const calls = await run('canvas item update', [
      ['board', 'cb_1'],
      ['id', 'ci_1'],
      ['rev', '3'],
      ['text', 'new'],
      ['x', '12']
    ])
    expect(calls.at(-1)).toEqual({
      method: 'canvas.apply',
      params: {
        boardId: 'cb_1',
        ops: [{ op: 'update', id: 'ci_1', expectedRev: 3, patch: { markdown: 'new', x: 12 } }],
        from: undefined
      }
    })
  })

  it('refuses a non-numeric coordinate before calling the host', async () => {
    await expect(
      run('canvas note add', [
        ['board', 'cb_1'],
        ['text', 'hi'],
        ['x', 'left']
      ])
    ).rejects.toThrow(/--x/)
  })

  it('focus calls canvas.focus with the resolved board and node', async () => {
    vi.stubEnv('ORCA_CANVAS_BOARD_ID', 'cb_env')
    const { client, calls } = focusHost(1)
    vi.spyOn(console, 'log').mockImplementation(() => {})
    await CANVAS_HANDLERS['canvas focus']!({
      client,
      cwd: '/tmp',
      flags: new Map([['node', 'tc:c']]),
      json: true
    })
    expect(calls).toEqual([
      { method: 'canvas.focus', params: { boardId: 'cb_env', nodeId: 'tc:c' } }
    ])
  })

  it('focus says how to turn Canvas on when no window listens', async () => {
    const { client } = focusHost(0)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await CANVAS_HANDLERS['canvas focus']!({
      client,
      cwd: '/tmp',
      flags: new Map([['board', 'cb_1']]),
      json: false
    })
    expect(String(log.mock.calls[0]?.[0])).toContain('Settings → Experimental')
  })
})

describe('canvas dispatch manifest', () => {
  // A handler missing from the eager keys answers "Unknown command" although its spec and help exist.
  it('routes every canvas handler', () => {
    const keys = HANDLER_GROUPS.find((group) => group.name === 'canvas')?.keys ?? []
    expect([...keys].sort()).toEqual(Object.keys(CANVAS_HANDLERS).sort())
  })
})

function focusHost(delivered: number) {
  const calls: { method: string; params: unknown }[] = []
  const client = new RuntimeClient('/tmp/orca-canvas-cli-test', 60_000, null, null)
  vi.spyOn(client, 'call').mockImplementation(async (method: string, params?: unknown) => {
    calls.push({ method, params })
    return {
      id: 'request-1',
      ok: true as const,
      result: { delivered },
      _meta: { runtimeId: 'runtime-1' }
    }
  })
  return { client, calls }
}
