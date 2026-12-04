// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createBotNodeLinks, publishBotLinks, useBotNodeEdges } from './BotNodeEdges'

const host = vi.hoisted(() => ({ live: true, listeners: new Set<() => void>() }))
vi.mock('@/lib/bot-catalog-snapshot', () => ({
  readBotHostState: () => (host.live ? 'live' : 'offline'),
  readHostBots: () => [{ id: 'bot_a' }],
  subscribeToBotChanges: (listener: () => void) => {
    host.listeners.add(listener)
    return () => host.listeners.delete(listener)
  }
}))

it('retires a culled bot’s edges when its host goes offline', () => {
  const workers = new Set(['tab:leaf'])
  const board = createBotNodeLinks()
  const remountedBoard = createBotNodeLinks()
  const nodes = new Set(['ci_bot'])
  publishBotLinks(board, 'ci_bot', {
    bot: { hostId: 'local', id: 'bot_a' },
    generation: 0,
    targets: ['tab:leaf']
  })
  const { result } = renderHook(() => useBotNodeEdges(board, nodes, workers, true))
  expect(remountedBoard.getState().size).toBe(0)
  expect(result.current.map((e) => e.id)).toEqual(['bot:ci_bot:tab:leaf'])
  act(() => {
    host.live = false
    host.listeners.forEach((listener) => listener())
  })
  expect(result.current).toEqual([])
  expect(board.getState().size).toBe(0)
})
