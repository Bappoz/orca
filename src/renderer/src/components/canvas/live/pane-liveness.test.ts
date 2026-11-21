import { describe, expect, it } from 'vitest'
import { currentPaneKey, paneLiveness, type PaneLivenessState } from './pane-liveness'

const LEAF = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const local = (tabId: string) => ({
  target: { kind: 'local' } as const,
  paneKey: `${tabId}:${LEAF}`
})

function state(overrides: Partial<PaneLivenessState> = {}): PaneLivenessState {
  return {
    workspaceSessionReady: true,
    hydrationSucceeded: true,
    tabsByWorktree: { wt: [{ id: 't1' }] },
    terminalLayoutsByTabId: { t1: { root: { type: 'leaf', leafId: LEAF } } },
    ...overrides
  }
}

describe('paneLiveness', () => {
  it('is unknown before the workspace session hydrates or after a degraded restore', () => {
    expect(paneLiveness(local('t1'), state({ workspaceSessionReady: false }))).toBe('unknown')
    expect(
      paneLiveness(local('t1'), state({ hydrationSucceeded: false, tabsByWorktree: {} }))
    ).toBe('unknown')
  })

  it('is live while its leaf is in any open tab, gone once no tab holds it', () => {
    expect(paneLiveness(local('t1'), state())).toBe('live')
    expect(paneLiveness(local('t1'), state({ tabsByWorktree: { wt: [] } }))).toBe('gone')
  })

  it('follows a pane moved to another tab by its leaf', () => {
    const moved = state({
      tabsByWorktree: { other: [{ id: 't9' }] },
      terminalLayoutsByTabId: {
        t9: {
          root: {
            type: 'split',
            direction: 'horizontal',
            first: { type: 'leaf', leafId: OTHER },
            second: { type: 'leaf', leafId: LEAF }
          }
        }
      }
    })
    expect(paneLiveness(local('t1'), moved)).toBe('live')
  })

  it('is gone when its split closed inside a tab that stays open', () => {
    expect(
      paneLiveness(
        local('t1'),
        state({ terminalLayoutsByTabId: { t1: { root: { type: 'leaf', leafId: OTHER } } } })
      )
    ).toBe('gone')
  })

  it('trusts the tab when it has no layout snapshot yet', () => {
    expect(paneLiveness(local('t1'), state({ terminalLayoutsByTabId: {} }))).toBe('live')
  })

  it('never decides for a remote pane', () => {
    const remote = {
      target: { kind: 'environment', environmentId: 'e1' } as const,
      paneKey: `t1:${LEAF}`
    }
    expect(paneLiveness(remote, state({ tabsByWorktree: {} }))).toBe('unknown')
  })

  it('resolves the current key of a pane moved to another tab, and keeps the key otherwise', () => {
    const moved = state({
      tabsByWorktree: { wt: [{ id: 't9' }] },
      terminalLayoutsByTabId: { t9: { root: { type: 'leaf', leafId: LEAF } } }
    })
    expect(currentPaneKey(`t1:${LEAF}`, moved)).toBe(`t9:${LEAF}`)
    expect(currentPaneKey(`t1:${LEAF}`, state())).toBe(`t1:${LEAF}`)
    expect(currentPaneKey(`t1:${LEAF}`, state({ tabsByWorktree: {} }))).toBe(`t1:${LEAF}`)
    expect(currentPaneKey('not-a-pane-key', state())).toBe('not-a-pane-key')
  })
})
