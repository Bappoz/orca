import { expect, it } from 'vitest'
import { botMotionCue } from './BotNodeMotion'

it('recognizes completion only within one host generation and while active', () => {
  const previous = { generation: 1, paused: false, needsYou: false, running: ['d1'], done: [] }
  const complete = { ...previous, running: [], done: ['d1'] }
  expect(botMotionCue(previous, complete)).toBe('settle')
  expect(botMotionCue(previous, { ...complete, generation: 2 })).toBeNull()
  expect(botMotionCue(previous, { ...complete, paused: true })).toBeNull()
})
