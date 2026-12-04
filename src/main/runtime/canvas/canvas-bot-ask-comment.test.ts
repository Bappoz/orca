import { describe, expect, it } from 'vitest'
import type { CanvasBoard, CanvasItem } from '../../../shared/canvas/canvas-model'
import type { BotCanvasAsk } from '../../../shared/bots/bot-canvas-ask'
import {
  mergeCanvasBoardForSave,
  normalizePersistedCanvasBoards
} from '../../../shared/canvas/canvas-normalize'
import { boardWithAskComment, canvasAskAnchor } from './canvas-bot-ask-comment'
import { boardWith } from './canvas.test-fixture'

const item = { x: 0, y: 0, w: 100, h: 50, z: 0, frameId: null, createdAt: 0, updatedAt: 0, rev: 1 }
const user: CanvasItem['author'] = { kind: 'user' }
const base = { ...item, author: user }
const point = { x: 0, y: 0 }
const items: CanvasItem[] = [
  { ...base, id: 'ci_note', kind: 'note', markdown: 'n', color: 'yellow' },
  { ...base, id: 'ci_arrow', kind: 'arrow', from: point, to: point, label: '' },
  {
    ...base,
    id: 'ci_comment',
    kind: 'comment',
    attachedTo: 'ci_note',
    resolved: false,
    thread: []
  }
]
const board: CanvasBoard = {
  ...boardWith(items, 'cb_1'),
  runs: [
    { target: { kind: 'local' }, runId: 'run_on', state: 'bound', source: 'manual' },
    { target: { kind: 'local' }, runId: 'run_off', state: 'detached', source: 'manual' }
  ]
}
const ask = (over: Partial<BotCanvasAsk>): BotCanvasAsk => ({
  boardId: 'cb_1',
  itemIds: [],
  runs: [],
  objective: 'why?',
  ...over
})
const run = (runId: string) => ({ target: { kind: 'local' } as const, runId })

describe('canvas ask comment', () => {
  it('attaches past arrows and comments, and refuses what the board no longer holds', () => {
    expect(canvasAskAnchor(board, ask({ itemIds: ['ci_arrow', 'ci_note'] }))).toBe('ci_note')
    expect(canvasAskAnchor(board, ask({ itemIds: ['ci_comment'] }))).toBe('ci_note')
    expect(canvasAskAnchor(board, ask({ runs: [run('run_on')] }))).toBeNull()
    expect(() => canvasAskAnchor(board, ask({ runs: [run('run_off')] }))).toThrow()
    expect(() =>
      canvasAskAnchor(
        board,
        ask({ runs: [{ target: { kind: 'environment', environmentId: 'e' }, runId: 'run_on' }] })
      )
    ).toThrow()
    expect(() => canvasAskAnchor(board, ask({ itemIds: ['ci_gone'] }))).toThrow()
  })

  it('places a loose comment beside the board and keeps askedBot through normalize', () => {
    const askedBot = { target: { kind: 'local' } as const, botId: 'bot_1', sessionId: 's_1' }
    let next = 0
    const result = boardWithAskComment(
      board,
      { commentId: 'ci_asked', askedBot, ask: ask({ runs: [run('run_on')] }) },
      { now: 5, newItemId: () => `ci_${(next += 1)}` }
    )
    expect(result.upserted[0]).toMatchObject({ id: 'ci_asked', x: 140, y: 0, askedBot })
    const saved = mergeCanvasBoardForSave(board, result.board)
    expect(
      normalizePersistedCanvasBoards(structuredClone([saved])).boards[0]?.items.find(
        (entry) => entry.id === 'ci_asked'
      )
    ).toMatchObject({ askedBot, thread: [{ body: 'why?', author: user }] })
  })
})
