// @vitest-environment happy-dom
import { useRef } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { makeBoard } from '../state/canvas-board.test-fixture'

const LEAF = '11111111-1111-4111-8111-111111111111'

const launch = vi.hoisted(() => ({ launchAgentInNewTabWithOutcome: vi.fn() }))
const client = vi.hoisted(() => ({
  getBoard: vi.fn(),
  applyOps: vi.fn(),
  setBoardSettings: vi.fn()
}))
const appStore: {
  createTab: Mock
  terminalLayoutsByTabId: Record<string, unknown>
  tabsByWorktree: Record<string, { id: string }[]>
} = vi.hoisted(() => ({
  createTab: vi.fn(),
  terminalLayoutsByTabId: {},
  tabsByWorktree: {}
}))
const mount = vi.hoisted(() => ({ requestBackgroundTerminalWorktreeMount: vi.fn() }))
const workspaceModel: {
  state: { workspaces: { id: string; name: string }[]; activeId: string | null }
} = vi.hoisted(() => ({
  state: {
    workspaces: [
      { id: 'wt-1', name: 'main' },
      { id: 'wt-2', name: 'feature' }
    ],
    activeId: 'wt-1'
  }
}))
const agentModel: { queries: string[]; extra: unknown[]; base: unknown[] } = vi.hoisted(() => ({
  queries: [],
  extra: [],
  base: [
    {
      agent: 'claude',
      label: 'Claude',
      aliases: [],
      id: 'agent:claude',
      row: { agent: 'claude', kind: 'terminal' }
    },
    {
      agent: 'codex',
      label: 'Codex',
      aliases: [],
      id: 'agent:codex',
      disabled: true,
      row: { agent: 'codex', kind: 'chat-unavailable' }
    }
  ]
}))
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))

vi.mock('@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab', () => launch)
vi.mock('../state/canvas-board-client', () => client)
vi.mock('@/components/terminal/workspace-mounting/background-terminal-worktree-mount', () => mount)
vi.mock('@/runtime/hosted-terminals/mounted-surfaces/mounted-terminal-tab-registry', () => ({
  hasRegisteredRuntimeTerminalTab: () => false
}))
vi.mock('sonner', () => ({ toast }))
vi.mock('@/store', () => ({ useAppStore: { getState: () => appStore } }))
vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback: string) => fallback
}))
vi.mock('@/i18n/i18n', async () => ({
  ...(await vi.importActual<Record<string, unknown>>('@/i18n/i18n')),
  translate: (_key: string, fallback: string) => fallback
}))
vi.mock('@xyflow/react', () => ({
  useReactFlow: () => ({ flowToScreenPosition: ({ x, y }: { x: number; y: number }) => ({ x, y }) })
}))
vi.mock('./use-canvas-create', async () => ({
  ...(await vi.importActual<Record<string, unknown>>('./use-canvas-create')),
  useCanvasWorkspaces: () => workspaceModel.state,
  useCanvasAgentOptions: (_worktreeId: string, _open: boolean, query: string) => {
    agentModel.queries.push(query)
    return [...agentModel.extra, ...agentModel.base]
  }
}))

const { CanvasCreatePopover } = await import('./CanvasCreatePopover')
const { focusSurfaceOnPointerDown } = await import('./surface-pointer-focus')
const { useCanvasStore } = await import('../state/canvas-store')

const board = makeBoard({ id: 'b1' })

beforeEach(() => {
  vi.clearAllMocks()
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  useCanvasStore.setState({ boardsById: { b1: board } })
  client.getBoard.mockResolvedValue({ items: [] })
  client.applyOps.mockResolvedValue({ rev: 1, removed: [], upserted: [] })
  workspaceModel.state = {
    workspaces: [
      { id: 'wt-1', name: 'main' },
      { id: 'wt-2', name: 'feature' }
    ],
    activeId: 'wt-1'
  }
  agentModel.extra = []
  appStore.terminalLayoutsByTabId = {
    'tab-1': { root: { type: 'leaf', leafId: LEAF } }
  }
  appStore.tabsByWorktree = { 'wt-1': [{ id: 'tab-1' }] }
})
afterEach(cleanup)

function openAgent(): void {
  useCanvasStore.getState().requestCreate('agent', { x: 120, y: 80 })
}

describe('CanvasCreatePopover', () => {
  it('launches the picked agent with the board env, then writes one pane item', async () => {
    launch.launchAgentInNewTabWithOutcome.mockReturnValue({
      surface: { kind: 'local-terminal', tabId: 'tab-1' },
      pasteDraftAfterLaunch: false
    })
    openAgent()
    render(<CanvasCreatePopover boardId="b1" />)
    fireEvent.click(await screen.findByText('Claude'))
    await waitFor(() => expect(client.applyOps).toHaveBeenCalledTimes(1))
    expect(launch.launchAgentInNewTabWithOutcome).toHaveBeenCalledWith(
      expect.objectContaining({
        agent: 'claude',
        worktreeId: 'wt-1',
        startupEnv: { ORCA_CANVAS_BOARD_ID: 'b1' }
      })
    )
    expect(client.applyOps).toHaveBeenCalledWith('b1', [
      {
        op: 'create',
        item: {
          kind: 'pane',
          x: 120,
          y: 80,
          pane: {
            target: { kind: 'local' },
            worktreeId: 'wt-1',
            tabId: 'tab-1',
            paneKey: `tab-1:${LEAF}`
          }
        }
      }
    ])
    expect(useCanvasStore.getState().createRequest).toBeNull()
  })

  it('writes nothing when the launch is refused', async () => {
    launch.launchAgentInNewTabWithOutcome.mockReturnValue({ refused: 'unavailable' })
    openAgent()
    render(<CanvasCreatePopover boardId="b1" />)
    fireEvent.click(await screen.findByText('Claude'))
    await waitFor(() => expect(launch.launchAgentInNewTabWithOutcome).toHaveBeenCalled())
    expect(client.applyOps).not.toHaveBeenCalled()
  })

  it('toasts and leaves the tab open when the board write fails', async () => {
    launch.launchAgentInNewTabWithOutcome.mockReturnValue({
      surface: { kind: 'local-terminal', tabId: 'tab-1' },
      pasteDraftAfterLaunch: false
    })
    client.applyOps.mockRejectedValue(new Error('boom'))
    openAgent()
    render(<CanvasCreatePopover boardId="b1" />)
    fireEvent.click(await screen.findByText('Claude'))
    await waitFor(() => expect(toast.error).toHaveBeenCalled())
  })

  it('opens a terminal tab with the board env and places it', async () => {
    appStore.createTab.mockReturnValue({ id: 'tab-1' })
    useCanvasStore.getState().requestCreate('terminal', { x: 5, y: 6 })
    render(<CanvasCreatePopover boardId="b1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open terminal' }))
    await waitFor(() => expect(client.applyOps).toHaveBeenCalledTimes(1))
    expect(appStore.createTab).toHaveBeenCalledWith(
      'wt-1',
      undefined,
      undefined,
      expect.objectContaining({ pendingStartup: { env: { ORCA_CANVAS_BOARD_ID: 'b1' } } })
    )
    expect(launch.launchAgentInNewTabWithOutcome).not.toHaveBeenCalled()
  })

  it('closes on Escape without launching', async () => {
    openAgent()
    render(<CanvasCreatePopover boardId="b1" />)
    await screen.findByText('Claude')
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(useCanvasStore.getState().createRequest).toBeNull())
    expect(launch.launchAgentInNewTabWithOutcome).not.toHaveBeenCalled()
    expect(appStore.createTab).not.toHaveBeenCalled()
  })

  it('does not select a disabled agent row', async () => {
    openAgent()
    render(<CanvasCreatePopover boardId="b1" />)
    fireEvent.click(await screen.findByText('Codex'))
    expect(launch.launchAgentInNewTabWithOutcome).not.toHaveBeenCalled()
  })

  it('saves the picked workspace as the board default', async () => {
    client.setBoardSettings.mockResolvedValue({ ...board, rev: 2 })
    openAgent()
    render(<CanvasCreatePopover boardId="b1" />)
    fireEvent.click(await screen.findByRole('button', { name: /main/ }))
    fireEvent.click(await screen.findByText('feature'))
    fireEvent.click(await screen.findByRole('button', { name: 'Use as board default' }))
    await waitFor(() =>
      expect(client.setBoardSettings).toHaveBeenCalledWith('b1', {
        defaultWorkspace: { target: { kind: 'local' }, worktreeId: 'wt-2' }
      })
    )
  })
})

describe('CanvasCreatePopover workspace and launch details', () => {
  it('asks the terminal tab to mount in the background after an agent launch', async () => {
    launch.launchAgentInNewTabWithOutcome.mockReturnValue({
      surface: { kind: 'local-terminal', tabId: 'tab-1' },
      pasteDraftAfterLaunch: false
    })
    openAgent()
    render(<CanvasCreatePopover boardId="b1" />)
    fireEvent.click(await screen.findByText('Claude'))
    await waitFor(() => expect(client.applyOps).toHaveBeenCalledTimes(1))
    expect(mount.requestBackgroundTerminalWorktreeMount).toHaveBeenCalledWith({
      worktreeId: 'wt-1',
      tabIds: ['tab-1']
    })
  })

  it('asks a new terminal tab to mount in the background too', async () => {
    appStore.createTab.mockReturnValue({ id: 'tab-1' })
    useCanvasStore.getState().requestCreate('terminal', { x: 5, y: 6 })
    render(<CanvasCreatePopover boardId="b1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open terminal' }))
    await waitFor(() => expect(client.applyOps).toHaveBeenCalledTimes(1))
    expect(mount.requestBackgroundTerminalWorktreeMount).toHaveBeenCalledWith({
      worktreeId: 'wt-1',
      tabIds: ['tab-1']
    })
  })

  it('offers the picker when the active workspace is not eligible', async () => {
    workspaceModel.state = { ...workspaceModel.state, activeId: 'remote-wt' }
    launch.launchAgentInNewTabWithOutcome.mockReturnValue(null)
    openAgent()
    render(<CanvasCreatePopover boardId="b1" />)
    expect(screen.queryByText('No local workspace to open it in.')).toBeNull()
    fireEvent.click(await screen.findByText('feature'))
    fireEvent.click(await screen.findByText('Claude'))
    await waitFor(() =>
      expect(launch.launchAgentInNewTabWithOutcome).toHaveBeenCalledWith(
        expect.objectContaining({ worktreeId: 'wt-2' })
      )
    )
  })

  it('launches a saved setup with its own arguments', async () => {
    launch.launchAgentInNewTabWithOutcome.mockReturnValue(null)
    agentModel.extra = [
      {
        agent: 'claude',
        label: 'Claude · Opus · High',
        aliases: [],
        id: 'setup:claude:opus:high:terminal',
        row: { agent: 'claude', kind: 'cli' },
        setup: {
          agent: 'claude',
          surface: 'terminal',
          choices: { model: 'opus', options: { effort: 'high' } }
        }
      }
    ]
    openAgent()
    render(<CanvasCreatePopover boardId="b1" />)
    fireEvent.click(await screen.findByText('Claude · Opus · High'))
    await waitFor(() => expect(launch.launchAgentInNewTabWithOutcome).toHaveBeenCalled())
    expect(launch.launchAgentInNewTabWithOutcome.mock.calls[0]?.[0]).toMatchObject({
      agent: 'claude',
      sessionOptions: { effort: 'high', model: 'opus' }
    })
  })
})

function SurfaceHarness(): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null)
  return (
    <div
      ref={root}
      tabIndex={-1}
      onPointerDownCapture={(event) => focusSurfaceOnPointerDown(root.current, event)}
    >
      <CanvasCreatePopover boardId="b1" />
    </div>
  )
}

describe('CanvasCreatePopover inside the canvas surface', () => {
  it('stays open and selects when a portaled row is pressed with a pointer', async () => {
    launch.launchAgentInNewTabWithOutcome.mockReturnValue(null)
    openAgent()
    render(<SurfaceHarness />)
    const row = await screen.findByText('Claude')
    fireEvent.pointerDown(row)
    await waitFor(() => expect(useCanvasStore.getState().createRequest).not.toBeNull())
    fireEvent.click(row)
    await waitFor(() => expect(launch.launchAgentInNewTabWithOutcome).toHaveBeenCalled())
  })

  it('picks the highlighted agent with Enter, no pointer needed', async () => {
    launch.launchAgentInNewTabWithOutcome.mockReturnValue(null)
    openAgent()
    render(<CanvasCreatePopover boardId="b1" />)
    const input = await screen.findByPlaceholderText('Search agents and setups')
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() =>
      expect(launch.launchAgentInNewTabWithOutcome).toHaveBeenCalledWith(
        expect.objectContaining({ agent: 'claude' })
      )
    )
  })

  it('focuses the Open terminal button so Enter opens it', async () => {
    useCanvasStore.getState().requestCreate('terminal', { x: 1, y: 1 })
    render(<CanvasCreatePopover boardId="b1" />)
    const button = await screen.findByRole('button', { name: 'Open terminal' })
    await waitFor(() => expect(document.activeElement).toBe(button))
  })
})
