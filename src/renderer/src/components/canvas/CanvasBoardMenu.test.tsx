// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { CanvasRunBinding } from '../../../../shared/canvas/canvas-model'
import { CanvasBoardMenu } from './CanvasBoardMenu'
import { makeBoard } from './state/canvas-board.test-fixture'
import { useCanvasStore } from './state/canvas-store'

const rpc = vi.hoisted(() => ({ callRuntimeRpc: vi.fn() }))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => rpc)

const RUNS = [
  { id: 'run_attached', objective: 'Already here', updated_at: '2026-11-20T10:00:00Z' },
  { id: 'run_free', objective: 'Ship the login fix', updated_at: '2026-11-21T10:00:00Z' }
]

function binding(runId: string): CanvasRunBinding {
  return { target: { kind: 'local' }, runId, state: 'bound', source: 'manual' }
}

beforeEach(() => {
  rpc.callRuntimeRpc.mockReset()
  rpc.callRuntimeRpc.mockImplementation(async (_target: unknown, method: string) =>
    method === 'orchestration.runList' ? { runs: RUNS } : { board: makeBoard() }
  )
  useCanvasStore.setState({
    boardsById: { b1: makeBoard({ runs: [binding('run_attached')] }) }
  })
})

afterEach(cleanup)

async function openMenu(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  render(<CanvasBoardMenu boardId="b1" boardName="Board" onRename={() => {}} />)
  await user.click(screen.getByRole('button', { name: 'Board options' }))
}

describe('CanvasBoardMenu run controls', () => {
  it('lists runs not yet attached and attaches the chosen one locally', async () => {
    const user = userEvent.setup()
    await openMenu(user)
    await user.click(await screen.findByRole('menuitem', { name: 'Attach Run…' }))
    expect(await screen.findByText('Ship the login fix')).toBeTruthy()
    expect(screen.queryByText('Already here')).toBeNull()
    await user.click(screen.getByText('Ship the login fix'))
    expect(rpc.callRuntimeRpc).toHaveBeenCalledWith({ kind: 'local' }, 'canvas.runAttach', {
      boardId: 'b1',
      target: { kind: 'local' },
      runId: 'run_free'
    })
  })

  it('detaches the chosen run from the Detach submenu', async () => {
    const user = userEvent.setup()
    await openMenu(user)
    ;(await screen.findByRole('menuitem', { name: 'Detach' })).focus()
    await user.keyboard('{ArrowRight}')
    const item = await screen.findByRole('menuitem', { name: 'Already here' })
    item.focus()
    await user.keyboard('{Enter}')
    await waitFor(() =>
      expect(rpc.callRuntimeRpc).toHaveBeenCalledWith({ kind: 'local' }, 'canvas.runDetach', {
        boardId: 'b1',
        runId: 'run_attached'
      })
    )
  })

  it('keeps a Run attachable locally when only a remote target is bound, and detaches only local bindings', async () => {
    const remote: CanvasRunBinding = {
      target: { kind: 'environment', environmentId: 'env-1' },
      runId: 'run_free',
      state: 'bound',
      source: 'manual'
    }
    useCanvasStore.setState({
      boardsById: { b1: makeBoard({ runs: [binding('run_attached'), remote] }) }
    })
    const user = userEvent.setup()
    await openMenu(user)
    ;(await screen.findByRole('menuitem', { name: 'Detach' })).focus()
    await user.keyboard('{ArrowRight}')
    await screen.findByRole('menuitem', { name: 'Already here' })
    expect(screen.queryByRole('menuitem', { name: 'Ship the login fix' })).toBeNull()
    await user.keyboard('{Escape}{Escape}')
    await user.click(screen.getByRole('button', { name: 'Board options' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Attach Run…' }))
    expect(await screen.findByText('Ship the login fix')).toBeTruthy()
  })
})
