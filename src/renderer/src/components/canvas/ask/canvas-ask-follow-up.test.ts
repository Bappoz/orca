// @vitest-environment happy-dom
// With the reply lost, opening the bot's Home would create a chat and show the wrong one.
import { beforeEach, expect, it, vi } from 'vitest'
import { openBotHomePanelFromSidebar } from '@/components/bots/BotRow'
import { openBotHomeTab } from '@/lib/bot-catalog'
import { useAppStore } from '@/store'
import { makeTestBot } from '../../../../../shared/bots/bot.test-fixture'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { useCommentViewStore } from '../comments/comment-view-store'
import { makeBoard } from '../state/canvas-board.test-fixture'
import { useCanvasStore } from '../state/canvas-store'
import { openUncertainAsk } from './canvas-ask-follow-up'

vi.mock('@/lib/bot-catalog', () => ({ openBotHomeTab: vi.fn() }))
vi.mock('@/components/bots/BotRow', () => ({ openBotHomePanelFromSidebar: vi.fn() }))
vi.mock('@/components/bots/bot-session-open', () => ({ openBotSession: vi.fn() }))

const bot = { ...makeTestBot({ id: 'reviewer' }), hostId: 'local' as const }

type CommentItem = Extract<CanvasItem, { kind: 'comment' }>

const asked = (id: string, body: string): CommentItem => ({
  id,
  kind: 'comment',
  x: 0,
  y: 0,
  w: 32,
  h: 32,
  z: 1,
  rev: 1,
  frameId: null,
  author: { kind: 'user' },
  createdAt: 0,
  updatedAt: 0,
  resolved: false,
  thread: [{ id: `${id}-1`, author: { kind: 'user' }, body, createdAt: 0 }],
  askedBot: { botId: 'reviewer', target: { kind: 'local' }, sessionId: 's1' }
})

beforeEach(() => {
  vi.clearAllMocks()
  useAppStore.setState(useAppStore.getInitialState(), true)
  useCommentViewStore.setState({ openByBoardId: {} })
  const items = [asked('old', 'Review this'), asked('new', 'Review this')]
  useCanvasStore.setState({ boardsById: { cb_1: makeBoard({ id: 'cb_1', items }) } })
})

const sent = (before: string[]) => ({
  boardId: 'cb_1',
  objective: 'Review this',
  before: new Set(before)
})

it('opens the thread this ask left, without opening or creating a chat', () => {
  openUncertainAsk(bot, null, sent(['old']))
  expect(useCommentViewStore.getState().openByBoardId.cb_1).toBe('new')
  expect(openBotHomeTab).not.toHaveBeenCalled()
  expect(openBotHomePanelFromSidebar).not.toHaveBeenCalled()
})

it("goes to the bot's history when this ask left no thread", () => {
  openUncertainAsk(bot, null, sent(['old', 'new']))
  expect(openBotHomePanelFromSidebar).toHaveBeenCalledOnce()
  expect(openBotHomeTab).not.toHaveBeenCalled()
  expect(useCommentViewStore.getState().openByBoardId.cb_1).toBeUndefined()
})
