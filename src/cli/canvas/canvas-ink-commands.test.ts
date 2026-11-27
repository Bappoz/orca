import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CanvasItem } from '../../shared/canvas/canvas-model'
import { parseArgs, validateCommandAndFlags } from '../arguments/args'
import { CANVAS_COMMAND_SPECS } from '../specs/canvas'
import { RuntimeClient } from '../runtime/client'
import { CANVAS_HANDLERS } from './canvas-handlers'

const INK: CanvasItem = {
  id: 'ci_ink',
  kind: 'ink',
  points: [
    [0, 0, 0.25],
    [10, 20, 1]
  ],
  x: 12,
  y: 34,
  w: 10,
  h: 20,
  z: 0,
  frameId: null,
  author: { kind: 'user' },
  createdAt: 1,
  updatedAt: 1,
  rev: 3
}

function cli() {
  const calls: { method: string; params: unknown }[] = []
  const client = new RuntimeClient('/tmp/orca-canvas-ink-cli-test', 60_000, null, null)
  vi.spyOn(client, 'call').mockImplementation(async (method, params) => {
    calls.push({ method, params })
    return {
      id: 'request-ink',
      ok: true,
      result:
        method === 'canvas.boardGet'
          ? { board: { id: 'cb_1', name: 'B', rev: 1, runs: [], items: [INK] } }
          : { rev: 2, upserted: [], removed: [] },
      _meta: { runtimeId: 'runtime-ink' }
    }
  })
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const run = async (argv: string[]) => {
    const parsed = parseArgs(
      argv,
      CANVAS_COMMAND_SPECS.map((spec) => spec.path),
      CANVAS_COMMAND_SPECS
    )
    validateCommandAndFlags(CANVAS_COMMAND_SPECS, parsed)
    const handler = CANVAS_HANDLERS[parsed.commandPath.join(' ')]
    if (!handler) {
      throw new Error('Missing command handler')
    }
    await handler({
      client,
      cwd: '/tmp',
      flags: parsed.flags,
      json: parsed.flags.get('json') === true
    })
  }
  return { run, calls, log }
}

describe('ink CLI commands', () => {
  it('refuses a bare stroke flag on ink creation and item update', async () => {
    const { run, calls } = cli()
    for (const argv of [
      ['canvas', 'ink', 'add', '--board', 'cb_1', '--points', '1,2', '--stroke'],
      [
        'canvas',
        'item',
        'update',
        '--board',
        'cb_1',
        '--id',
        'ci_ink',
        '--rev',
        '3',
        '--x',
        '1',
        '--stroke'
      ]
    ]) {
      await expect(run(argv)).rejects.toMatchObject({
        code: 'invalid_argument',
        message: expect.stringContaining('--stroke')
      })
    }
    expect(calls).toEqual([])
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('parses negative coordinates and pressure into the exact ink create op', async () => {
    vi.stubEnv('ORCA_AGENT_SESSION_ID', '')
    vi.stubEnv('ORCA_TERMINAL_HANDLE', '')
    const { run, calls } = cli()
    await run([
      'canvas',
      'ink',
      'add',
      '--board',
      'cb_1',
      '--points',
      '-1.5,2 3,-4,0.25',
      '--stroke',
      'red',
      '--stroke-width',
      '8',
      '--x',
      '10',
      '--y',
      '-20',
      '--json'
    ])
    expect(calls).toEqual([
      {
        method: 'canvas.apply',
        params: {
          boardId: 'cb_1',
          from: undefined,
          ops: [
            {
              op: 'create',
              item: {
                kind: 'ink',
                points: [
                  [-1.5, 2],
                  [3, -4, 0.25]
                ],
                stroke: 'red',
                strokeWidth: 8,
                x: 10,
                y: -20
              }
            }
          ]
        }
      }
    ])
  })

  it('refuses malformed point tuples before sending an ink create', async () => {
    const { run, calls } = cli()
    for (const points of [
      '',
      '1',
      '1,',
      '1,2,3,4',
      '1,2,-0.1',
      '1,2,1.1',
      'NaN,2',
      'Infinity,0',
      '0x10,2'
    ]) {
      await expect(
        run(['canvas', 'ink', 'add', '--board', 'cb_1', '--points', points])
      ).rejects.toMatchObject({
        code: 'invalid_argument',
        message: expect.stringContaining('--points')
      })
    }
    expect(calls).toEqual([])
  })

  it('refuses an oversized point list before sending an ink create', async () => {
    const { run, calls } = cli()
    await expect(
      run([
        'canvas',
        'ink',
        'add',
        '--board',
        'cb_1',
        '--points',
        Array(2001).fill('0,0').join(' ')
      ])
    ).rejects.toMatchObject({
      code: 'invalid_argument',
      message: expect.stringContaining('--points')
    })
    expect(calls).toEqual([])
  })

  it('summarises ink points in JSON while --points retains the stored tuples', async () => {
    const { run, log } = cli()
    await run(['canvas', 'show', '--board', 'cb_1', '--json'])
    expect(JSON.parse(String(log.mock.calls.at(-1)?.[0]))).toMatchObject({
      id: 'request-ink',
      ok: true,
      _meta: { runtimeId: 'runtime-ink' },
      result: { board: { id: 'cb_1', items: [{ id: 'ci_ink', kind: 'ink', pointCount: 2 }] } }
    })
    expect(JSON.parse(String(log.mock.calls.at(-1)?.[0])).result.board.items[0]).not.toHaveProperty(
      'points'
    )
    await run(['canvas', 'show', '--board', 'cb_1', '--json', '--points'])
    expect(JSON.parse(String(log.mock.calls.at(-1)?.[0])).result.board.items[0]).toMatchObject({
      points: [
        [0, 0, 0.25],
        [10, 20, 1]
      ]
    })
    expect(JSON.parse(String(log.mock.calls.at(-1)?.[0])).result.board.items[0]).not.toHaveProperty(
      'pointCount'
    )
  })

  it('sends stroke and width changes with the supplied revision', async () => {
    vi.stubEnv('ORCA_TERMINAL_HANDLE', '')
    const { run, calls } = cli()
    for (const width of ['0', '65', 'NaN']) {
      await expect(
        run([
          'canvas',
          'item',
          'update',
          '--board',
          'cb_1',
          '--id',
          'ci_ink',
          '--rev',
          '3',
          '--stroke-width',
          width
        ])
      ).rejects.toMatchObject({
        code: 'invalid_argument',
        message: expect.stringContaining('--stroke-width')
      })
    }
    expect(calls).toEqual([])
    await run([
      'canvas',
      'item',
      'update',
      '--board',
      'cb_1',
      '--id',
      'ci_ink',
      '--rev',
      '3',
      '--stroke',
      'blue',
      '--stroke-width',
      '4',
      '--json'
    ])
    expect(calls).toEqual([
      {
        method: 'canvas.apply',
        params: {
          boardId: 'cb_1',
          from: undefined,
          ops: [
            {
              op: 'update',
              id: 'ci_ink',
              expectedRev: 3,
              patch: { stroke: 'blue', strokeWidth: 4 }
            }
          ]
        }
      }
    ])
  })
})
