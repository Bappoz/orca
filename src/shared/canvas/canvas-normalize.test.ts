import { describe, expect, it } from 'vitest'
import { CANVAS_MAX_TEXT_CHARS } from './canvas-model'
import { mergeCanvasBoardForSave, normalizePersistedCanvasBoards } from './canvas-normalize'

const itemBase = {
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
const item = { ...itemBase, id: 'ci_1', kind: 'note', markdown: 'hi', color: 'yellow' }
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

const local = { kind: 'local' }
const remote = { kind: 'environment', environmentId: 'env_1' }
const assetId = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
const bot = {
  ...itemBase,
  id: 'ci_bot',
  kind: 'bot',
  bot: { target: local, botId: 'bot_1' },
  display: 'avatar'
}
const worktreeFile = {
  ...itemBase,
  id: 'ci_worktree_file',
  kind: 'file',
  source: { kind: 'worktree', target: remote, worktreeId: 'wt_1', path: 'docs/plan.md' }
}
const assetFile = {
  ...itemBase,
  id: 'ci_asset_file',
  kind: 'file',
  source: { kind: 'asset', assetId, name: 'plan.png', mime: 'image/png', bytes: 2048 }
}
const browser = {
  ...itemBase,
  id: 'ci_browser',
  kind: 'browser',
  page: { target: remote, worktreeId: 'wt_1', browserTabId: 'tab_1' },
  url: 'https://example.test/plan',
  title: 'Plan',
  snapshot: { assetId, width: 800, height: 600, scrollX: -4, scrollY: 200, dpr: 1.5, capturedAt: 5 }
}
const comment = {
  ...itemBase,
  id: 'ci_pin',
  kind: 'comment',
  resolved: false,
  thread: [{ id: 'e1', author: { kind: 'user' }, body: 'Align the button', createdAt: 6 }]
}
const pin = {
  ...comment,
  askedBot: { target: remote, botId: 'bot_1', sessionId: 'session_1' },
  pageRef: {
    itemId: 'ci_browser',
    rect: { x: 5, y: 10, w: 0, h: 20 },
    selector: '#save',
    rectPage: { x: 1, y: 210, width: 0, height: 20 },
    sourceFile: null,
    intent: 'fix',
    priority: 'blocking'
  }
}

describe('normalizePersistedCanvasBoards', () => {
  it('loads a v1 board unchanged and a v2 board including its ink', () => {
    const inkBoard = {
      ...board,
      id: 'cb_ink',
      schemaVersion: 2,
      items: [
        {
          ...item,
          kind: 'ink',
          points: [
            [0, 0],
            [10, 20]
          ],
          markdown: undefined,
          color: undefined
        }
      ]
    }
    const result = normalizePersistedCanvasBoards([board, inkBoard])
    expect(result.dropped).toBe(0)
    expect(result.boards[0]).toEqual(board)
    expect(result.boards[1]).toMatchObject({
      schemaVersion: 2,
      items: [
        {
          kind: 'ink',
          points: [
            [0, 0],
            [10, 20]
          ]
        }
      ]
    })
  })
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

  it('keeps an item stored before the optional style fields and reads the new ones', () => {
    const frame = {
      ...item,
      id: 'ci_f',
      kind: 'frame',
      title: 'F',
      markdown: undefined,
      color: undefined
    }
    const styled = { ...frame, id: 'ci_s', color: 'blue', stroke: 'red', locked: true }
    const { boards, dropped } = normalizePersistedCanvasBoards([
      { ...board, items: [item, frame, styled] }
    ])
    expect(dropped).toBe(0)
    expect(boards[0].items[0]).toMatchObject({ markdown: 'hi', color: 'yellow', rev: 1 })
    expect(boards[0].items[0]).not.toHaveProperty('locked')
    expect(boards[0].items[1]).toMatchObject({ kind: 'frame', title: 'F' })
    expect(boards[0].items[2]).toMatchObject({ color: 'blue', stroke: 'red', locked: true })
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

describe('mergeCanvasBoardForSave', () => {
  const bound = { target: { kind: 'local' }, runId: 'run_1', state: 'bound', source: 'auto' }
  const read = (raw: unknown) => normalizePersistedCanvasBoards([raw]).boards[0]

  it('keeps unknown fields of run bindings and of an item author through a rename', () => {
    const raw = {
      ...board,
      runs: [{ ...bound, tag: 't', target: { kind: 'local', zone: 'z' } }],
      items: [{ ...item, author: { kind: 'user', avatar: 'a' } }]
    }
    const saved = mergeCanvasBoardForSave(raw, { ...read(raw), name: 'Renamed', rev: 2 })
    expect(saved).toEqual({ ...raw, name: 'Renamed', rev: 2 })
  })

  it('keeps unknown fields nested in pane refs, comment threads and the default workspace', () => {
    const pane = {
      ...item,
      id: 'ci_pane',
      kind: 'pane',
      pane: {
        target: { kind: 'local', zone: 'z' },
        worktreeId: 'w',
        tabId: 't',
        paneKey: 'k',
        badge: 1
      },
      endedAt: null
    }
    const comment = {
      ...item,
      id: 'ci_comment',
      kind: 'comment',
      resolved: false,
      thread: [{ id: 'e1', author: { kind: 'cli', via: 'v' }, body: 'b', createdAt: 1, mood: 'x' }]
    }
    const raw = {
      ...board,
      defaultWorkspace: { target: { kind: 'local' }, worktreeId: 'w', pinned: true },
      pins: { ci_1: { x: 1, y: 2, snap: true } },
      items: [pane, comment]
    }
    const next = read(raw)
    const edited = {
      ...next,
      items: next.items.map((entry) => (entry.kind === 'pane' ? { ...entry, endedAt: 5 } : entry))
    }
    expect(mergeCanvasBoardForSave(raw, edited)).toEqual({
      ...raw,
      items: [{ ...pane, endedAt: 5 }, comment]
    })
  })

  it('drops extensions of a nested object whose variant the edit replaced', () => {
    const raw = { ...board, items: [{ ...item, author: { kind: 'user', avatar: 'a' } }] }
    const next = read(raw)
    const agent = { kind: 'agent', id: 'a1', label: null } as const
    const saved = mergeCanvasBoardForSave(raw, {
      ...next,
      items: [{ ...next.items[0], author: agent }]
    })
    expect(saved).toEqual({ ...raw, items: [{ ...item, author: agent }] })
  })

  it('keeps the extensions of the other pins when a pin is added or removed', () => {
    const raw = {
      ...board,
      pins: { ci_1: { x: 1, y: 2, snap: true }, ci_2: { x: 3, y: 4, lock: 'l' } }
    }
    const next = read(raw)
    const added = mergeCanvasBoardForSave(raw, {
      ...next,
      pins: { ...next.pins, ci_3: { x: 5, y: 6 } }
    })
    expect(added).toEqual({ ...raw, pins: { ...raw.pins, ci_3: { x: 5, y: 6 } } })
    const removed = mergeCanvasBoardForSave(raw, { ...next, pins: { ci_2: next.pins.ci_2 } })
    expect(removed).toEqual({ ...raw, pins: { ci_2: raw.pins.ci_2 } })
  })

  it('does not bring back a readable duplicate of an item the edit deleted', () => {
    const other = { ...item, id: 'ci_2' }
    const raw = { ...board, items: [item, { ...item, markdown: 'twin' }, other] }
    const next = read(raw)
    const saved = mergeCanvasBoardForSave(raw, {
      ...next,
      items: next.items.filter((entry) => entry.id !== item.id)
    })
    expect(saved).toEqual({ ...raw, items: [other] })
    expect(read(saved).items.map((entry) => entry.id)).toEqual(['ci_2'])
  })

  it('keeps an occurrence this build cannot read when the readable item with its id is deleted', () => {
    const ink = { id: item.id, kind: 'sketch', points: [[0, 0]], rev: 1 }
    const raw = { ...board, items: [item, ink] }
    const saved = mergeCanvasBoardForSave(raw, { ...read(raw), items: [] })
    expect(saved).toEqual({ ...raw, items: [ink] })
  })

  it.each([
    ['note first', true],
    ['unknown item first', false]
  ])('keeps both occurrences of a duplicated item id (%s)', (_label, noteFirst) => {
    const note = { ...item, glow: true }
    const ink = { id: item.id, kind: 'sketch', points: [[0, 0]], rev: 1 }
    const raw = { ...board, items: noteFirst ? [note, ink] : [ink, note] }
    const saved = mergeCanvasBoardForSave(raw, { ...read(raw), name: 'Renamed', rev: 2 })
    // Readable items stay first; what this build rejected follows, whatever the raw order was.
    expect(saved).toEqual({ ...raw, items: [note, ink], name: 'Renamed', rev: 2 })
  })
})

describe('persisted media and bot items', () => {
  it('round-trips the persisted fields and nested extensions through an edit', () => {
    const unsnapped = { ...browser, id: 'ci_browser_live', snapshot: null }
    const plainComment = { ...comment, id: 'ci_comment' }
    const items = [bot, worktreeFile, assetFile, browser, unsnapped, pin, plainComment]
    const extendedBrowser = { ...browser, snapshot: { ...browser.snapshot, encoding: 'png' } }
    const extendedPin = {
      ...pin,
      pageRef: { ...pin.pageRef, rectPage: { ...pin.pageRef.rectPage, writingMode: 'horizontal' } }
    }
    const raw = {
      ...board,
      schemaVersion: 2,
      items: [bot, worktreeFile, assetFile, extendedBrowser, unsnapped, extendedPin, plainComment]
    }
    const persisted = JSON.parse(JSON.stringify(raw))
    const { boards, dropped } = normalizePersistedCanvasBoards([persisted])
    expect(dropped).toBe(0)
    expect(boards[0].items).toEqual(items)

    const next = {
      ...boards[0],
      items: boards[0].items.map((entry) =>
        entry.kind === 'bot' ? { ...entry, display: 'card' as const } : entry
      )
    }
    const saved = JSON.parse(JSON.stringify(mergeCanvasBoardForSave(persisted, next)))
    expect(saved).toEqual({ ...raw, items: [{ ...bot, display: 'card' }, ...raw.items.slice(1)] })
    expect(normalizePersistedCanvasBoards([saved])).toEqual({
      dropped: 0,
      boards: [{ ...raw, items: [{ ...bot, display: 'card' }, ...items.slice(1)] }]
    })
  })

  it.each([
    ['empty bot id', { ...bot, bot: { ...bot.bot, botId: '' } }],
    ['empty worktree id', { ...worktreeFile, source: { ...worktreeFile.source, worktreeId: '' } }],
    ['empty path', { ...worktreeFile, source: { ...worktreeFile.source, path: '' } }],
    [
      'uppercase asset id',
      { ...assetFile, source: { ...assetFile.source, assetId: assetId.toUpperCase() } }
    ],
    [
      'short snapshot asset id',
      { ...browser, snapshot: { ...browser.snapshot, assetId: assetId.slice(1) } }
    ],
    ['empty browser tab id', { ...browser, page: { ...browser.page, browserTabId: '' } }],
    ['empty session id', { ...pin, askedBot: { ...pin.askedBot, sessionId: '' } }],
    ['empty referenced item id', { ...pin, pageRef: { ...pin.pageRef, itemId: '' } }]
  ])('drops an item with an invalid persisted reference (%s)', (_label, invalid) => {
    expect(normalizePersistedCanvasBoards([{ ...board, items: [item, invalid] }])).toEqual({
      dropped: 1,
      boards: [board]
    })
  })
})
