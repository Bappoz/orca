import { expect, it } from 'vitest'
import { canvasBotHostOfTarget, canvasTargetOfBotHost } from './BotNodeTarget'

it('round-trips the paired browser’s board host without aliasing another host', () => {
  const local = { kind: 'local' } as const
  const other = { kind: 'environment', environmentId: 'server' } as const
  expect(canvasTargetOfBotHost('runtime:server', 'runtime:server')).toEqual(local)
  expect(canvasTargetOfBotHost('runtime:server', 'local')).toEqual(other)
  expect(canvasBotHostOfTarget(local, 'runtime:server')).toBe('runtime:server')
  expect(canvasBotHostOfTarget(local, 'local')).toBe('local')
  expect(canvasBotHostOfTarget(other, 'local')).toBe('runtime:server')
  expect(canvasBotHostOfTarget(other, 'runtime:server')).toBeNull()
})
