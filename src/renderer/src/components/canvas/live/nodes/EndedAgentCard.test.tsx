// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { CanvasBoardIdContext } from '../../focus/canvas-board-id'
import { canvasShortcutAllowed } from '../../toolbar/canvas-shortcut-policy'
import type { AgentCardData } from '../live-node-types'

const transcript = vi.hoisted(() => ({ openWorkerTranscript: vi.fn() }))
vi.mock('@/lib/open-orchestration-worker', () => transcript)

const client = vi.hoisted(() => ({ applyOps: vi.fn(async () => ({})) }))
vi.mock('../../state/canvas-board-client', () => client)

const { EndedAgentCard, rememberLastSeenStatus, rememberWorkerDispatch } =
  await import('./EndedAgentCard')

vi.mock('@xyflow/react', () => ({ useReactFlow: () => ({ getNodes: () => [] }) }))

afterEach(cleanup)

const data: AgentCardData = {
  kind: 'agent',
  paneKey: 'tx:1',
  runKey: null,
  itemId: 'ci_p',
  itemRev: 3,
  ended: true,
  endedAt: Date.parse('2026-11-20T10:00:00.000Z'),
  fallbackTitle: 'tx:1',
  anchorsFrame: false,
  target: { kind: 'local' }
}

describe('EndedAgentCard', () => {
  it('opens a remembered local worker transcript, but offers none for plain or remote cards', () => {
    rememberWorkerDispatch('worker-pane', 'dispatch-123')
    const view = render(<EndedAgentCard data={{ ...data, paneKey: 'worker-pane' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open transcript' }))
    expect(transcript.openWorkerTranscript).toHaveBeenCalledWith('dispatch-123', { kind: 'local' })
    view.rerender(<EndedAgentCard data={{ ...data, paneKey: 'plain-pane' }} />)
    expect(screen.queryByRole('button', { name: 'Open transcript' })).toBeNull()
    view.rerender(
      <EndedAgentCard
        data={{
          ...data,
          paneKey: 'worker-pane',
          target: { kind: 'environment', environmentId: 'remote-1' }
        }}
      />
    )
    expect(screen.queryByRole('button', { name: 'Open transcript' })).toBeNull()
  })

  it('never shows what a local pane with the same key last said on a remote card', () => {
    rememberLastSeenStatus('tx:1', {
      terminalTitle: 'Parser worker',
      lastAssistantMessage: 'All tests pass'
    })
    render(
      <EndedAgentCard data={{ ...data, target: { kind: 'environment', environmentId: 'e1' } }} />
    )
    expect(screen.queryByText('Parser worker')).toBeNull()
    expect(screen.queryByText('All tests pass')).toBeNull()
    expect(screen.getByText('tx:1')).toBeTruthy()
  })

  it('returns focus to the canvas root when Remove is clicked so Mod+Z keeps working after unmount', () => {
    const view = render(
      <div tabIndex={-1} data-testid="canvas-root">
        <div className="react-flow">
          <CanvasBoardIdContext.Provider value="b1">
            <EndedAgentCard data={data} />
          </CanvasBoardIdContext.Provider>
        </div>
      </div>
    )
    const surface = screen.getByTestId('canvas-root')
    const removeButton = screen.getByRole('button', { name: 'Remove' })
    removeButton.focus()
    fireEvent.click(removeButton)
    expect(document.activeElement).toBe(surface)

    view.rerender(
      <div tabIndex={-1} data-testid="canvas-root">
        <div className="react-flow" />
      </div>
    )
    expect(document.activeElement).toBe(surface)
    const undoKey = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })
    Object.defineProperty(undoKey, 'target', { value: document.activeElement })
    expect(canvasShortcutAllowed(undoKey, surface)).toBe(true)
  })
})
