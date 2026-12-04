import { describe, expect, it } from 'vitest'
import type { CanvasActor, CanvasBoardFrame } from '../../../shared/canvas/canvas-ops'
import { memoryCanvasStore } from './canvas.test-fixture'
import type { CanvasBindableRun } from './canvas-run-binding'
import { CanvasService } from './canvas-service'

const USER: CanvasActor = { kind: 'user' }
const AGENT: CanvasActor = { kind: 'agent', id: 'tab_1:leaf_a', label: null }

function service(
  runs: Record<string, string | null> = {},
  coordinators?: Record<string, CanvasBindableRun>
) {
  const { store, boards } = memoryCanvasStore()
  let next = 0
  const svc = new CanvasService({
    store: () => store,
    readRun: (id) =>
      coordinators?.[id] ?? (id in runs ? { id, coordinatorPaneKey: runs[id] } : null),
    now: () => 100,
    newId: (prefix) => `${prefix}${++next}`
  })
  return { svc, saved: boards }
}

describe('CanvasService', () => {
  it('delivers the first ink schema bump in subscriber metadata', async () => {
    const { svc } = service()
    const board = svc.createBoard(USER, { name: 'B' })
    const frames: CanvasBoardFrame[] = []
    svc.subscribe(board.id, (frame) => frames.push(frame))
    await svc.apply(USER, board.id, [{ op: 'create', item: { kind: 'ink', points: [[0, 0]] } }])
    expect(frames[0]).toMatchObject({ type: 'snapshot', board: { schemaVersion: 1 } })
    expect(frames[1]).toMatchObject({
      type: 'changes',
      meta: { schemaVersion: 2 },
      upserted: [{ kind: 'ink' }]
    })
  })
  it('emits a snapshot then item changes to subscribers, and deleted on board removal', async () => {
    const { svc } = service()
    const board = svc.createBoard(USER, { name: 'B' })
    const frames: CanvasBoardFrame[] = []
    svc.subscribe(board.id, (f) => frames.push(f))
    await svc.apply(USER, board.id, [{ op: 'create', item: { kind: 'note', markdown: 'n' } }])
    svc.deleteBoard(USER, board.id)
    expect(frames.map((f) => f.type)).toEqual(['snapshot', 'changes', 'deleted'])
    expect(frames[1]).toMatchObject({
      rev: 2,
      upserted: [{ kind: 'note', markdown: 'n' }],
      removed: []
    })
  })

  it('refuses board ops from agents and answers board_not_found with the runtime hint', () => {
    const { svc } = service()
    const board = svc.createBoard(USER, { name: 'B' })
    expect(() => svc.deleteBoard(AGENT, board.id)).toThrow(
      expect.objectContaining({ code: 'not_permitted' })
    )
    expect(() => svc.createBoard({ kind: 'cli' }, { name: 'X' })).toThrow(
      expect.objectContaining({ code: 'not_permitted' })
    )
    expect(() => svc.getBoard('cb_missing')).toThrow(/not on this runtime/)
  })

  it('binds a new Run to the board holding its coordinator, once, and keeps a detach', async () => {
    const { svc, saved } = service({ run_1: 'tab_1:leaf_c' })
    const board = svc.createBoard(USER, { name: 'B' })
    await svc.apply(USER, board.id, [
      {
        op: 'create',
        item: {
          kind: 'pane',
          pane: {
            target: { kind: 'local' },
            worktreeId: 'wt_1',
            tabId: 'tab_1',
            paneKey: 'tab_1:leaf_c'
          }
        }
      }
    ])
    svc.noteRunsChanged(new Set(['run_1', 'run_unknown']))
    expect(saved()[0].runs).toEqual([
      { target: { kind: 'local' }, runId: 'run_1', state: 'bound', source: 'auto' }
    ])

    svc.detachRun(USER, board.id, 'run_1')
    svc.noteRunsChanged(new Set(['run_1']))
    expect(saved()[0].runs).toEqual([
      { target: { kind: 'local' }, runId: 'run_1', state: 'detached', source: 'auto' }
    ])
  })

  it('binds a Run whose coordinator pane is known only after it starts', async () => {
    const runs: Record<string, string | null> = { run_late: null }
    const { svc, saved } = service(runs)
    const board = svc.createBoard(USER, { name: 'B' })
    await svc.apply(USER, board.id, [
      {
        op: 'create',
        item: {
          kind: 'pane',
          pane: {
            target: { kind: 'local' },
            worktreeId: 'wt_1',
            tabId: 'tab_1',
            paneKey: 'tab_1:leaf_c'
          }
        }
      }
    ])
    svc.noteRunsChanged(new Set(['run_late']))
    runs.run_late = 'tab_1:leaf_c'
    svc.noteRunsChanged(new Set(['run_late']))
    expect(saved()[0].runs).toEqual([
      { target: { kind: 'local' }, runId: 'run_late', state: 'bound', source: 'auto' }
    ])
  })

  it('considers a late coordinator pane without reconsidering its bot', async () => {
    const run: CanvasBindableRun = {
      id: 'run_bot',
      coordinatorBotId: 'bot_a',
      coordinatorPaneKey: null
    }
    const { svc } = service({}, { run_bot: run })
    const addBot = async (name: string) => {
      const board = svc.createBoard(USER, { name })
      await svc.apply(USER, board.id, [
        { op: 'create', item: { kind: 'bot', bot: { target: { kind: 'local' }, botId: 'bot_a' } } }
      ])
      return board.id
    }
    const original = await addBot('Original bot')
    const changed = new Set([run.id])
    svc.noteRunsChanged(changed)
    svc.detachRun(USER, original, run.id)
    const lateBot = await addBot('Late bot')
    const paneBoard = svc.createBoard(USER, { name: 'Coordinator pane' }).id
    const leaf = '00000000-0000-4000-8000-000000000001'
    await svc.apply(USER, paneBoard, [
      {
        op: 'create',
        item: {
          kind: 'pane',
          pane: {
            target: { kind: 'local' },
            worktreeId: 'wt',
            tabId: 'tab_1',
            paneKey: `tab_1:${leaf}`
          }
        }
      }
    ])
    run.coordinatorPaneKey = `tab_2:${leaf}`
    svc.noteRunsChanged(changed)
    expect(svc.getBoard(paneBoard).runs).toEqual([
      { target: { kind: 'local' }, runId: 'run_bot', state: 'bound', source: 'auto' }
    ])
    expect(svc.getBoard(original).runs[0]?.state).toBe('detached')
    expect(svc.getBoard(lateBot).runs).toEqual([])
  })

  it('refuses a rename from an old read', () => {
    const { svc } = service()
    const board = svc.createBoard(USER, { name: 'B' })
    const renamed = svc.renameBoard(USER, board.id, 'C', 1)
    expect(renamed).toMatchObject({ name: 'C', rev: 2 })
    expect(() => svc.renameBoard(USER, board.id, 'D', 1)).toThrow(
      expect.objectContaining({ code: 'stale_rev' })
    )
  })

  it('duplicates items with new ids and keeps frame and arrow links inside the copy', async () => {
    const { svc } = service()
    const board = svc.createBoard(USER, { name: 'B' })
    const { upserted } = await svc.apply(USER, board.id, [
      { op: 'create', item: { kind: 'frame', title: 'F' } }
    ])
    const frameId = upserted[0].id
    const note = (
      await svc.apply(USER, board.id, [
        { op: 'create', item: { kind: 'note', markdown: 'n', frameId } }
      ])
    ).upserted[0]
    await svc.apply(USER, board.id, [
      { op: 'create', item: { kind: 'arrow', from: { itemId: frameId }, to: { itemId: note.id } } }
    ])
    const copy = await svc.duplicateBoard(USER, board.id)
    const ids = new Set(copy.items.map((i) => i.id))
    expect(copy).toMatchObject({ name: 'B copy', rev: 1 })
    expect(copy.items.some((i) => board.items.some((o) => o.id === i.id))).toBe(false)
    for (const item of copy.items) {
      if (item.frameId) {
        expect(ids.has(item.frameId)).toBe(true)
      }
      if (item.kind === 'arrow') {
        expect('itemId' in item.from && ids.has(item.from.itemId)).toBe(true)
        expect('itemId' in item.to && ids.has(item.to.itemId)).toBe(true)
      }
    }
  })
})
