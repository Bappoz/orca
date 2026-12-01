import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CanvasPaneRef } from '../../../../../shared/canvas/canvas-model'

const client = vi.hoisted(() => ({ getBoard: vi.fn(), applyOps: vi.fn() }))
const app: { state: Record<string, unknown> } = vi.hoisted(() => ({ state: {} }))
vi.mock('../state/canvas-board-client', () => client)
vi.mock('@/store/index', () => ({ useAppStore: { getState: () => app.state } }))

const { placeCanvasPane } = await import('./place-canvas-pane')

const LEAF = '00000000-0000-4000-8000-000000000001'
const ref: CanvasPaneRef = {
  target: { kind: 'local' },
  worktreeId: 'wt-1',
  tabId: 'tab-1',
  paneKey: `tab-1:${LEAF}`
}

describe('placeCanvasPane', () => {
  beforeEach(() => {
    client.getBoard.mockReset()
    client.applyOps.mockReset()
    client.applyOps.mockResolvedValue({ rev: 1, removed: [], upserted: [] })
    app.state = { tabsByWorktree: { 'wt-1': [{ id: 'tab-1' }] }, terminalLayoutsByTabId: {} }
  })

  it('creates one pane item at the point', async () => {
    client.getBoard.mockResolvedValue({ items: [] })
    await expect(placeCanvasPane({ boardId: 'b1', ref, point: { x: 40, y: 80 } })).resolves.toBe(
      'created'
    )
    expect(client.applyOps).toHaveBeenCalledExactlyOnceWith('b1', [
      { op: 'create', item: { kind: 'pane', x: 40, y: 80, pane: ref } }
    ])
  })

  it('skips a pane the board already holds', async () => {
    client.getBoard.mockResolvedValue({
      items: [{ kind: 'pane', pane: { ...ref, tabId: 'other' } }]
    })
    await expect(placeCanvasPane({ boardId: 'b1', ref, point: { x: 0, y: 0 } })).resolves.toBe(
      'skipped'
    )
    expect(client.applyOps).not.toHaveBeenCalled()
  })

  it('skips a pane moved to another tab (new key prefix, same leaf)', async () => {
    client.getBoard.mockResolvedValue({
      items: [{ kind: 'pane', pane: { ...ref, tabId: 'tab-2', paneKey: `tab-2:${LEAF}` } }]
    })
    await expect(placeCanvasPane({ boardId: 'b1', ref, point: { x: 0, y: 0 } })).resolves.toBe(
      'skipped'
    )
    expect(client.applyOps).not.toHaveBeenCalled()
  })

  it('does not take a remote pane with the same key for the local one', async () => {
    client.getBoard.mockResolvedValue({
      items: [
        { kind: 'pane', pane: { ...ref, target: { kind: 'environment', environmentId: 'e1' } } }
      ]
    })
    await expect(placeCanvasPane({ boardId: 'b1', ref, point: { x: 0, y: 0 } })).resolves.toBe(
      'created'
    )
  })

  it('gives a simultaneous second caller the first one real outcome', async () => {
    client.getBoard.mockResolvedValue({ items: [] })
    const point = { x: 0, y: 0 }
    const results = await Promise.all([
      placeCanvasPane({ boardId: 'b1', ref, point }),
      placeCanvasPane({ boardId: 'b1', ref, point })
    ])
    expect(results).toEqual(['created', 'created'])
    expect(client.applyOps).toHaveBeenCalledOnce()
  })

  it('fails a simultaneous second caller when the first one failed', async () => {
    client.getBoard.mockResolvedValue({ items: [] })
    client.applyOps.mockRejectedValue(new Error('refused'))
    const point = { x: 0, y: 0 }
    const results = await Promise.allSettled([
      placeCanvasPane({ boardId: 'b1', ref, point }),
      placeCanvasPane({ boardId: 'b1', ref, point })
    ])
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected'])
  })

  it('refuses without creating when the tab closed while the board was read', async () => {
    client.getBoard.mockImplementation(async () => {
      app.state = { tabsByWorktree: {}, terminalLayoutsByTabId: {} }
      return { items: [] }
    })
    await expect(placeCanvasPane({ boardId: 'b1', ref, point: { x: 0, y: 0 } })).rejects.toThrow()
    expect(client.applyOps).not.toHaveBeenCalled()
  })
})
