import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseArgs, validateCommandAndFlags } from '../arguments/args'
import { CANVAS_COMMAND_SPECS } from '../specs/canvas'
import { RuntimeClient } from '../runtime/client'
import { CANVAS_HANDLERS } from './canvas-handlers'

function cli() {
  const calls: { method: string; params: unknown }[] = []
  const client = new RuntimeClient('/tmp/orca-canvas-arrow-cli-test', 60_000, null, null)
  vi.spyOn(client, 'call').mockImplementation(async (method, params) => {
    calls.push({ method, params })
    return {
      id: 'request-arrow',
      ok: true,
      result: { rev: 2, upserted: [], removed: [] },
      _meta: { runtimeId: 'runtime-arrow' }
    }
  })
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.stubEnv('ORCA_AGENT_SESSION_ID', '')
  vi.stubEnv('ORCA_TERMINAL_HANDLE', '')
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
    await handler({ client, cwd: '/tmp', flags: parsed.flags, json: true })
  }
  return { run, calls }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('arrow CLI commands', () => {
  it('sends style flags and negative coordinates in the exact create op', async () => {
    const { run, calls } = cli()
    await run([
      'canvas',
      'arrow',
      'add',
      '--board',
      'cb_1',
      '--from',
      '-5,3',
      '--to',
      'ci_x',
      '--label',
      'handoff',
      '--stroke',
      'blue',
      '--stroke-width',
      '4',
      '--start-head',
      'arrow',
      '--end-head',
      'none'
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
                kind: 'arrow',
                from: { x: -5, y: 3 },
                to: { itemId: 'ci_x' },
                label: 'handoff',
                stroke: 'blue',
                strokeWidth: 4,
                startHead: 'arrow',
                endHead: 'none'
              }
            }
          ]
        }
      }
    ])
  })

  it('sends endpoint and head updates with the supplied revision', async () => {
    const { run, calls } = cli()
    await run([
      'canvas',
      'item',
      'update',
      '--board',
      'cb_1',
      '--id',
      'ci_arrow',
      '--rev',
      '3',
      '--from',
      '-5,3',
      '--to',
      'ci_x',
      '--end-head',
      'none'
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
              id: 'ci_arrow',
              expectedRev: 3,
              patch: { from: { x: -5, y: 3 }, to: { itemId: 'ci_x' }, endHead: 'none' }
            }
          ]
        }
      }
    ])
  })

  it('refuses malformed or missing arrow flags before writing', async () => {
    const { run, calls } = cli()
    for (const flag of ['from', 'to', 'start-head', 'end-head']) {
      for (const value of [[], ['invalid']]) {
        await expect(
          run([
            'canvas',
            'item',
            'update',
            '--board',
            'cb_1',
            '--id',
            'ci_arrow',
            '--rev',
            '3',
            '--x',
            '1',
            `--${flag}`,
            ...value
          ])
        ).rejects.toMatchObject({ code: 'invalid_argument' })
      }
    }
    expect(calls).toEqual([])
  })
})
