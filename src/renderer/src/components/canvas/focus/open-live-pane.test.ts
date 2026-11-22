import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import type { AgentCardData } from '../live/live-node-types'
import { useCanvasLivePane } from './canvas-live-pane'
import { openLivePane } from './open-live-pane'

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

const LEAF = '00000000-0000-4000-8000-000000000001'
const PANE = `ta:${LEAF}`
const state = {
  tabsByWorktree: { wt: [{ id: 'ta' }] },
  terminalLayoutsByTabId: {}
}
const card: AgentCardData = {
  kind: 'agent',
  paneKey: PANE,
  runKey: null,
  itemId: null,
  itemRev: null,
  ended: false,
  endedAt: null,
  fallbackTitle: 'x',
  anchorsFrame: false,
  target: { kind: 'local' }
}

beforeEach(() => {
  useCanvasLivePane.getState().close()
  vi.mocked(toast.error).mockClear()
})

describe('openLivePane', () => {
  it('opens a local card whose tab is open in this window', () => {
    expect(openLivePane('b1', 'n1', card, state)).toBe(true)
    expect(useCanvasLivePane.getState().live).toEqual({ boardId: 'b1', nodeId: 'n1' })
  })

  it('refuses a remote card with a toast and leaves the store alone', () => {
    const remote: AgentCardData = { ...card, target: { kind: 'environment', environmentId: 'e1' } }
    expect(openLivePane('b1', 'n1', remote, state)).toBe(false)
    expect(toast.error).toHaveBeenCalledWith(
      "Live terminals from another host can't open on the board yet."
    )
    expect(useCanvasLivePane.getState().live).toBeNull()
  })

  it('refuses a pane with no tab in this window', () => {
    expect(openLivePane('b1', 'n1', card, { tabsByWorktree: {}, terminalLayoutsByTabId: {} })).toBe(
      false
    )
    expect(toast.error).toHaveBeenCalledWith('This terminal is not open in this window.')
    expect(useCanvasLivePane.getState().live).toBeNull()
  })

  it('does nothing for an ended card, without a toast', () => {
    expect(openLivePane('b1', 'n1', { ...card, ended: true }, state)).toBe(false)
    expect(toast.error).not.toHaveBeenCalled()
    expect(useCanvasLivePane.getState().live).toBeNull()
  })
})
