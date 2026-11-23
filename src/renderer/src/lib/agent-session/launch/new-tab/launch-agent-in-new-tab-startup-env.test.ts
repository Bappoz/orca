import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createLaunchFunnelStore,
  resetLaunchFunnelStore,
  type LaunchFunnelStore
} from './agent-launch-funnel-test-harness'

const mocks: { store: LaunchFunnelStore | undefined } = vi.hoisted(() => ({ store: undefined }))

function funnelStore(): LaunchFunnelStore {
  mocks.store ??= createLaunchFunnelStore()
  return mocks.store
}

vi.mock('@/store/index', () => ({ useAppStore: { getState: () => mocks.store } }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), message: vi.fn() } }))
vi.mock('@/diagnostics/telemetry/telemetry', () => ({ track: vi.fn() }))

const { launchAgentInNewTabWithOutcome } = await import('./launch-agent-in-new-tab')

function launchedStartupEnv(): Record<string, string> | undefined {
  const options: { pendingStartup?: { env?: Record<string, string> } } | undefined =
    funnelStore().createTab.mock.calls[0]?.[3]
  return options?.pendingStartup?.env
}

describe('launchAgentInNewTabWithOutcome startupEnv', () => {
  beforeEach(() => {
    resetLaunchFunnelStore(funnelStore())
    funnelStore().createTab.mockClear()
  })

  it('merges startupEnv into the pending startup env', () => {
    launchAgentInNewTabWithOutcome(
      {
        requestId: 'req-1',
        agent: 'claude',
        worktreeId: 'wt-1',
        startupEnv: { ORCA_CANVAS_BOARD_ID: 'b1' }
      },
      false
    )
    expect(launchedStartupEnv()?.ORCA_CANVAS_BOARD_ID).toBe('b1')
  })

  it('leaves the env without it when no startupEnv is given', () => {
    launchAgentInNewTabWithOutcome(
      { requestId: 'req-2', agent: 'claude', worktreeId: 'wt-1' },
      false
    )
    expect(funnelStore().createTab).toHaveBeenCalled()
    expect(launchedStartupEnv()?.ORCA_CANVAS_BOARD_ID).toBeUndefined()
  })
})
