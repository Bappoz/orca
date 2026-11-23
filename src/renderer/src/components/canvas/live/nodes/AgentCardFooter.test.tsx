// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AppStateViewContext } from '@/store/retained-views/app-state-view'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { AgentCardData } from '../live-node-types'
import { CanvasBoardIdContext } from '../../focus/canvas-board-id'
import { fakeAppStateView } from '../live-view.test-fixture'

const mocks = vi.hoisted(() => ({
  closeTerminalTab: vi.fn(),
  stopOrchestrationWorker: vi.fn(),
  releaseOrchestrationWorker: vi.fn(),
  revealTerminalPane: vi.fn(),
  setWorkerKeptOpen: vi.fn(),
  sendMessageToAgent: vi.fn(),
  toastError: vi.fn(),
  focusLive: vi.fn(),
  parentKeyDown: vi.fn(),
  callRuntimeRpc: vi.fn()
}))
vi.mock('@/lib/agent-session/messaging/agent-message-send', () => ({
  sendMessageToAgent: mocks.sendMessageToAgent
}))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: mocks.callRuntimeRpc }))
vi.mock('sonner', () => ({ toast: { error: mocks.toastError } }))
vi.mock('../../focus/use-canvas-live-focus', () => ({
  useCanvasLiveFocus: () => mocks.focusLive
}))
vi.mock('@/components/terminal/tab-lifecycle/terminal-tab-actions', () => ({
  closeTerminalTab: mocks.closeTerminalTab
}))
vi.mock('@/lib/stop-orchestration-worker', () => ({
  canStopOrchestrationWorker: () => true,
  stopOrchestrationWorker: mocks.stopOrchestrationWorker
}))
vi.mock('@/lib/release-orchestration-worker', () => ({
  releaseOrchestrationWorker: mocks.releaseOrchestrationWorker
}))
vi.mock('@/lib/workspace/activation/reveal-terminal-pane', () => ({
  revealTerminalPane: mocks.revealTerminalPane
}))
vi.mock('@/runtime/agent-orchestration/worker-auto-close', () => ({
  setWorkerKeptOpen: mocks.setWorkerKeptOpen,
  workerKeepOpenLabel: () => 'Keep open',
  useWorkerAutoClose: () => ({
    state: { kept: false, closesAt: null },
    nowMs: 0,
    keepOpen: vi.fn()
  })
}))

const { AgentCardFooter } = await import('./AgentCardFooter')

afterEach(cleanup)
beforeEach(() => vi.clearAllMocks())

const LEAF = '00000000-0000-4000-8000-000000000001'
const MOVED_LEAF_TAB = 'tb'
const data: AgentCardData = {
  kind: 'agent',
  paneKey: `ta:${LEAF}`,
  runKey: null,
  itemId: null,
  itemRev: null,
  ended: false,
  endedAt: null,
  fallbackTitle: 'Parser task',
  anchorsFrame: false,
  target: { kind: 'local' }
}

function renderFooter(
  opts: {
    dispatchId?: string
    tab?: string
    asking?: boolean
    question?: string
    runId?: string
    taskId?: string
  } = {}
): void {
  const tab = opts.tab ?? 'ta'
  const view = fakeAppStateView({
    tabsByWorktree: { wt: [{ id: tab, title: 'zsh' }] },
    terminalLayoutsByTabId: {
      [tab]: { root: { type: 'leaf', leafId: LEAF }, ptyIdsByLeafId: { [LEAF]: 'pty-1' } }
    },
    runtimeAgentOrchestrationByPaneKey: opts.dispatchId
      ? {
          [`${tab}:${LEAF}`]: {
            dispatchId: opts.dispatchId,
            taskId: opts.taskId ?? 'task-1',
            orchestrationRunId: opts.runId
          }
        }
      : {}
  })
  render(
    <TooltipProvider>
      <AppStateViewContext.Provider value={view}>
        <CanvasBoardIdContext.Provider value="board-1">
          <div data-testid="parent" onKeyDown={mocks.parentKeyDown}>
            <AgentCardFooter
              data={data}
              name="coordinator"
              nodeId="node-1"
              asking={opts.asking === true}
              question={opts.question}
            />
          </div>
        </CanvasBoardIdContext.Provider>
      </AppStateViewContext.Provider>
    </TooltipProvider>
  )
}

describe('AgentCardFooter', () => {
  it('resolves a pending worker gate using its chosen option', async () => {
    mocks.callRuntimeRpc.mockResolvedValue({
      gates: [{ id: 'gate-1', task_id: 'task-1', question: 'Ship?', options: '["yes","no"]' }]
    })
    const call = vi.fn().mockResolvedValue({ ok: true, result: { gate: { status: 'resolved' } } })
    Object.defineProperty(window, 'api', { configurable: true, value: { runtime: { call } } })
    renderFooter({ dispatchId: 'dispatch-1', taskId: 'task-1', runId: 'run-1' })
    fireEvent.click(await screen.findByRole('button', { name: 'yes' }))
    await waitFor(() =>
      expect(call).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'orchestration.gateResolve',
          params: { id: 'gate-1', resolution: 'yes', run: 'run-1' }
        })
      )
    )
  })

  it('shows a refusal and refreshes the pending gate', async () => {
    mocks.callRuntimeRpc.mockResolvedValue({
      gates: [{ id: 'gate-2', task_id: 'task-2', question: 'Proceed?', options: '[]' }]
    })
    const call = vi
      .fn()
      .mockResolvedValue({ ok: false, error: { code: 'refused', message: 'Already resolved' } })
    Object.defineProperty(window, 'api', { configurable: true, value: { runtime: { call } } })
    renderFooter({ dispatchId: 'dispatch-2', taskId: 'task-2', runId: 'run-2' })
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(expect.any(String), {
        description: 'Already resolved'
      })
    )
    await waitFor(() => expect(mocks.callRuntimeRpc).toHaveBeenCalledTimes(2))
  })

  it('closes the tab only after the confirmation', () => {
    renderFooter()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(mocks.closeTerminalTab).not.toHaveBeenCalled()
    expect(screen.getByText(/coordinator/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close tab' }))
    expect(mocks.closeTerminalTab).toHaveBeenCalledWith('ta', { reason: 'user' })
  })

  it('does not close on Cancel', () => {
    renderFooter()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(mocks.closeTerminalTab).not.toHaveBeenCalled()
  })

  it('opens the pane as a tab through its current key', () => {
    renderFooter({ tab: MOVED_LEAF_TAB })
    fireEvent.click(screen.getByRole('button', { name: 'Open as tab' }))
    expect(mocks.revealTerminalPane).toHaveBeenCalledWith({
      worktreeId: 'wt',
      executionHostId: null,
      tabId: 'tb',
      leafId: '00000000-0000-4000-8000-000000000001'
    })
  })

  it('stops a worker by its dispatch', () => {
    renderFooter({ dispatchId: 'dispatch-1' })
    fireEvent.click(screen.getByRole('button', { name: 'Stop worker' }))
    expect(mocks.stopOrchestrationWorker).toHaveBeenCalledWith('dispatch-1')
  })

  it('names the tab that closes when it differs from the card name', () => {
    renderFooter()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    const described = screen
      .getByRole('dialog')
      .getAttribute('aria-describedby')
      ?.split(' ')
      .map((id) => document.getElementById(id)?.textContent)
      .join(' ')
    expect(described).toContain('zsh')
  })

  it('keeps touch gestures on the footer away from the board', () => {
    renderFooter()
    const outside = vi.fn()
    screen.getByTestId('parent').addEventListener('touchstart', outside)
    fireEvent.touchStart(screen.getByRole('button', { name: 'Open as tab' }))
    expect(outside).not.toHaveBeenCalled()
  })

  it('says so when keep open cannot be changed', async () => {
    mocks.setWorkerKeptOpen.mockRejectedValue(new Error('host said no'))
    renderFooter({ dispatchId: 'dispatch-1' })
    fireEvent.click(screen.getByRole('button', { name: 'Keep open' }))
    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(expect.any(String), {
        description: 'host said no'
      })
    )
  })

  it.each([[null], [{ kept: false, closesAt: null }]])(
    'says so when the host answers a keep request without keeping it open (%j)',
    async (reply) => {
      mocks.setWorkerKeptOpen.mockResolvedValue(reply)
      renderFooter({ dispatchId: 'dispatch-1' })
      fireEvent.click(screen.getByRole('button', { name: 'Keep open' }))
      await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1))
    }
  )

  it('shows no worker actions for a plain agent', () => {
    renderFooter()
    expect(screen.queryByRole('button', { name: 'Stop worker' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Release worker' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Keep open' })).toBeNull()
  })

  describe('sending', () => {
    function openRow(): HTMLInputElement {
      fireEvent.click(screen.getByRole('button', { name: 'Send a message' }))
      return screen.getByPlaceholderText<HTMLInputElement>('Send a message…')
    }

    it('sends the trimmed text to the current pane and clears it', async () => {
      mocks.sendMessageToAgent.mockResolvedValue({ status: 'sent' })
      renderFooter({ tab: MOVED_LEAF_TAB })
      const input = openRow()
      fireEvent.change(input, { target: { value: '  go on  ' } })
      fireEvent.keyDown(input, { key: 'Enter' })
      expect(mocks.sendMessageToAgent).toHaveBeenCalledWith({
        worktreeId: 'wt',
        target: { kind: 'terminal', tabId: MOVED_LEAF_TAB, leafId: LEAF },
        prompt: 'go on'
      })
      await waitFor(() => expect(input.value).toBe(''))
    })

    it('keeps the text and says so when the send is refused', async () => {
      mocks.sendMessageToAgent.mockResolvedValue({ status: 'not-writable', code: 'x' })
      renderFooter()
      const input = openRow()
      fireEvent.change(input, { target: { value: 'hello' } })
      fireEvent.keyDown(input, { key: 'Enter' })
      await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1))
      expect(input.value).toBe('hello')
    })

    it('sends nothing for blank text', () => {
      renderFooter()
      const input = openRow()
      fireEvent.change(input, { target: { value: '   ' } })
      fireEvent.keyDown(input, { key: 'Enter' })
      expect(mocks.sendMessageToAgent).not.toHaveBeenCalled()
    })

    it('Escape clears and closes the row without reaching the canvas', () => {
      renderFooter()
      const input = openRow()
      fireEvent.change(input, { target: { value: 'draft' } })
      fireEvent.keyDown(input, { key: 'Escape' })
      expect(mocks.parentKeyDown).not.toHaveBeenCalled()
      expect(screen.queryByPlaceholderText('Send a message…')).toBeNull()
    })

    it('is open with the question while the agent waits for an answer', () => {
      renderFooter({ asking: true, question: 'Overwrite a.ts?' })
      expect(screen.getByText('Overwrite a.ts?')).toBeTruthy()
      expect(screen.getByPlaceholderText('Reply…')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Focus to answer' }))
      expect(mocks.focusLive).toHaveBeenCalledWith('node-1')
    })
  })
})
