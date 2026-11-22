// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TerminalLegacyTerminalPanes } from './TerminalLegacyTerminalPanes'
import type { TerminalPortalTarget } from '../portal-host/terminal-portal-host'
import type { LegacyPanesController } from './TerminalLegacyTerminalPanes'

const probes: Record<string, unknown>[] = []
vi.mock('../../terminal-pane/TerminalPane', () => ({
  default: (props: Record<string, unknown>) => {
    probes.push(props)
    return <div data-testid="pane-probe" />
  }
}))
vi.mock('../../terminal-pane/mounting/TerminalRestoringPlaceholder', () => ({
  TerminalRestoringPlaceholder: () => null
}))

function controllerWith(activityTerminalPortals: TerminalPortalTarget[]): LegacyPanesController {
  return {
    activeTabId: null,
    activeTabType: 'terminal',
    activeView: 'activity',
    activityTerminalPortals,
    backgroundMountTabIdsByWorktreeRef: { current: new Map() },
    effectiveParkedTerminalWorktreeIds: new Set(),
    evictionExemptTerminalTabIds: new Set(),
    handleCloseTab: vi.fn(),
    handlePtyExit: vi.fn(),
    measurableBackgroundWorktreeIdsRef: { current: new Set() },
    mountedWorktreeIdsRef: { current: new Set(['wt-1']) },
    renderedActiveWorktreeId: 'wt-1',
    tabsByWorktree: {
      'wt-1': [
        {
          id: 'tab-1',
          ptyId: null,
          worktreeId: 'wt-1',
          title: 'zsh',
          customTitle: null,
          color: null,
          sortOrder: 0,
          createdAt: 0,
          generation: 0
        }
      ]
    },
    worktreeBrowserTabs: [],
    worktreeFiles: [],
    workspaceSurfaces: [{ id: 'wt-1', path: '/tmp/wt-1' }]
  }
}

let root: Root | null = null
afterEach(() => {
  act(() => root?.unmount())
  root = null
  probes.length = 0
})

describe('TerminalLegacyTerminalPanes Activity portal', () => {
  it('renders the pane inside the target with isolation, visibility and activity', async () => {
    const target = document.createElement('div')
    const portal = {
      slotId: 'slot',
      requestToken: 'req',
      target,
      worktreeId: 'wt-1',
      tabId: 'tab-1',
      paneKey: 'tab-1:leaf-1',
      active: true
    }
    root = createRoot(document.createElement('div'))
    await act(async () =>
      root?.render(<TerminalLegacyTerminalPanes controller={controllerWith([portal])} />)
    )
    expect(target.querySelector('[data-testid="pane-probe"]')).not.toBeNull()
    const last = probes.at(-1)
    expect(last).toMatchObject({
      isolatedPaneKey: 'tab-1:leaf-1',
      isVisible: true,
      isActive: true
    })
  })
})
