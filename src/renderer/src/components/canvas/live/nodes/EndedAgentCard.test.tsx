// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { AgentCardData } from '../live-node-types'

const transcript = vi.hoisted(() => ({ openWorkerTranscript: vi.fn() }))
vi.mock('@/lib/open-orchestration-worker', () => transcript)

const client = vi.hoisted(() => ({ applyOps: vi.fn(async () => ({})) }))
vi.mock('../../state/canvas-board-client', () => client)

const { useCanvasStore } = await import('../../state/canvas-store')
const { EndedAgentCard, rememberLastSeenStatus, rememberWorkerDispatch } =
  await import('./EndedAgentCard')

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

  it('shows what this window last saw and removes the card with its rev', () => {
    useCanvasStore.setState({ activeBoardId: 'b1' })
    rememberLastSeenStatus('tx:1', {
      terminalTitle: 'Parser worker',
      agentType: 'claude',
      lastAssistantMessage: 'All tests pass'
    })
    render(<EndedAgentCard data={data} />)
    expect(screen.getByText('Parser worker')).toBeTruthy()
    expect(screen.getByText('All tests pass')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(client.applyOps).toHaveBeenCalledWith('b1', [
      { op: 'delete', id: 'ci_p', expectedRev: 3 }
    ])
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
})
