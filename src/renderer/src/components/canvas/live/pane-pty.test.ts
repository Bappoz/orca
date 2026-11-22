import { describe, expect, it } from 'vitest'
import { livePaneLocation, type PanePtyState } from './pane-pty'

const LEAF = '00000000-0000-4000-8000-000000000001'

function state(overrides: Partial<PanePtyState> = {}): PanePtyState {
  return {
    tabsByWorktree: { wt1: [{ id: 't1' }], wt2: [{ id: 't2' }] },
    terminalLayoutsByTabId: {
      t1: { root: { type: 'leaf', leafId: LEAF }, ptyIdsByLeafId: { [LEAF]: 'pty-1' } }
    },
    ...overrides
  }
}

describe('livePaneLocation', () => {
  it('resolves the worktree, tab and pty of a pane', () => {
    expect(livePaneLocation(`t1:${LEAF}`, state())).toEqual({
      worktreeId: 'wt1',
      tabId: 't1',
      paneKey: `t1:${LEAF}`,
      ptyId: 'pty-1'
    })
  })

  it('follows a pane moved to another tab', () => {
    const moved = state({
      tabsByWorktree: { wt2: [{ id: 't2' }] },
      terminalLayoutsByTabId: {
        t2: { root: { type: 'leaf', leafId: LEAF }, ptyIdsByLeafId: { [LEAF]: 'pty-2' } }
      }
    })
    expect(livePaneLocation(`t1:${LEAF}`, moved)).toEqual({
      worktreeId: 'wt2',
      tabId: 't2',
      paneKey: `t2:${LEAF}`,
      ptyId: 'pty-2'
    })
  })

  it('is null without a pty id or an open tab', () => {
    const noPty = state({
      terminalLayoutsByTabId: { t1: { root: { type: 'leaf', leafId: LEAF } } }
    })
    expect(livePaneLocation(`t1:${LEAF}`, noPty)).toBeNull()
    expect(livePaneLocation(`t9:${LEAF}`, state({ tabsByWorktree: {} }))).toBeNull()
  })
})
