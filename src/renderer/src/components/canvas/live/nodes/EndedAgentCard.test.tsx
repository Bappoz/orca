// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { AgentCardData } from '../live-node-types'

const client = vi.hoisted(() => ({ applyOps: vi.fn(async () => ({})) }))
vi.mock('../../state/canvas-board-client', () => client)

const { useCanvasStore } = await import('../../state/canvas-store')
const { EndedAgentCard, rememberLastSeenStatus } = await import('./EndedAgentCard')

afterEach(cleanup)

const data: AgentCardData = {
  kind: 'agent',
  paneKey: 'tx:1',
  runKey: null,
  itemId: 'ci_p',
  itemRev: 3,
  ended: true,
  endedAt: Date.now() - 120_000,
  fallbackTitle: 'tx:1',
  anchorsFrame: false
}

describe('EndedAgentCard', () => {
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
})
