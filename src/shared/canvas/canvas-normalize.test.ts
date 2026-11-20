import { describe, expect, it } from 'vitest'
import { CANVAS_MAX_TEXT_CHARS } from './canvas-model'
import { normalizePersistedCanvasBoards } from './canvas-normalize'

const item = {
  id: 'ci_1',
  kind: 'note',
  markdown: 'hi',
  color: 'yellow',
  x: 0,
  y: 0,
  w: 200,
  h: 120,
  z: 0,
  frameId: null,
  author: { kind: 'user' },
  createdAt: 1,
  updatedAt: 1,
  rev: 1
}
const board = {
  schemaVersion: 1,
  id: 'cb_1',
  name: 'B',
  createdAt: 1,
  updatedAt: 1,
  rev: 1,
  defaultWorkspace: null,
  agentsMayEditUserItems: false,
  runs: [],
  pins: {},
  items: [item]
}

describe('normalizePersistedCanvasBoards', () => {
  it('keeps valid boards and drops only invalid items', () => {
    const { boards, dropped } = normalizePersistedCanvasBoards([
      {
        ...board,
        items: [
          item,
          { ...item, id: 'ci_2', kind: 'hologram' },
          { ...item, id: 'ci_3', markdown: 'x'.repeat(CANVAS_MAX_TEXT_CHARS + 1) }
        ]
      }
    ])
    expect(boards).toHaveLength(1)
    expect(boards[0].items.map((i) => i.id)).toEqual(['ci_1'])
    expect(dropped).toBe(2)
  })

  it('drops a board whose shell is invalid and ignores non-arrays', () => {
    expect(normalizePersistedCanvasBoards([{ ...board, id: 42 }]).boards).toEqual([])
    expect(normalizePersistedCanvasBoards({ not: 'array' }).boards).toEqual([])
  })

  it('keeps the board when one run binding is from a newer build', () => {
    const bound = { target: { kind: 'local' }, runId: 'run_1', state: 'bound', source: 'auto' }
    const { boards, dropped } = normalizePersistedCanvasBoards([
      { ...board, runs: [bound, { ...bound, runId: 'run_2', target: { kind: 'satellite' } }] }
    ])
    expect(boards[0].runs).toEqual([bound])
    expect(dropped).toBe(1)
  })
})
