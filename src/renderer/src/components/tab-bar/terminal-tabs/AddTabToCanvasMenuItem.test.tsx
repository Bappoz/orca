// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { useCanvasStore } from '../../canvas/state/canvas-store'

const LEAF = '00000000-0000-4000-8000-000000000001'
const mocks: {
  place: Mock
  listBoards: Mock
  state: Record<string, unknown>
  remote: string | null
} = vi.hoisted(() => ({
  place: vi.fn(),
  listBoards: vi.fn(),
  state: {},
  remote: null
}))

vi.mock('sonner', () => ({ toast: { error: vi.fn(), message: vi.fn() } }))
vi.mock('../../canvas/state/canvas-board-client', () => ({ listBoards: mocks.listBoards }))
vi.mock('../../canvas/create/place-canvas-pane', () => ({ placeCanvasPane: mocks.place }))
vi.mock('../../../store/index', () => ({
  useAppStore: (selector: (state: unknown) => unknown) => selector(mocks.state)
}))
vi.mock('@/lib/workspace/ownership/worktree-runtime-owner', () => ({
  runtimeEnvironmentIdOrLocalUnlessTwin: () => mocks.remote
}))
vi.mock('@/components/ui/context-menu', () => {
  const Pass = ({ children }: { children?: ReactNode }): React.JSX.Element => <div>{children}</div>
  return {
    ContextMenuSub: Pass,
    ContextMenuSubContent: Pass,
    ContextMenuSubTrigger: Pass,
    ContextMenuItem: ({
      children,
      onSelect,
      disabled
    }: {
      children?: ReactNode
      onSelect?: () => void
      disabled?: boolean
    }): React.JSX.Element => (
      <button onClick={onSelect} disabled={disabled}>
        {children}
      </button>
    )
  }
})

const { AddTabToCanvasMenuItem } = await import('./AddTabToCanvasMenuItem')

const board = (id: string, name: string) => ({
  id,
  name,
  updatedAt: 0,
  itemCount: 0,
  runCount: 0
})

afterEach(cleanup)

beforeEach(() => {
  mocks.place.mockReset()
  mocks.place.mockResolvedValue('created')
  mocks.remote = null
  mocks.state = { terminalLayoutsByTabId: { t1: { activeLeafId: LEAF } } }
  mocks.listBoards.mockReset()
  mocks.listBoards.mockResolvedValue([board('b1', 'Main')])
  useCanvasStore.setState({ boards: [], viewportByBoardId: {} })
})

describe('AddTabToCanvasMenuItem', () => {
  it('one board: one item that places the pane at the origin of an unseen board', async () => {
    render(<AddTabToCanvasMenuItem tabId="t1" worktreeId="wt" />)
    fireEvent.click(await screen.findByText('Add to Canvas'))
    expect(mocks.place).toHaveBeenCalledExactlyOnceWith({
      boardId: 'b1',
      ref: {
        target: { kind: 'local' },
        worktreeId: 'wt',
        tabId: 't1',
        paneKey: `t1:${LEAF}`
      },
      point: { x: 0, y: 0 }
    })
  })

  it('two boards: lists each board and places on the chosen one', async () => {
    mocks.listBoards.mockResolvedValue([board('b1', 'Main'), board('b2', 'Side')])
    render(<AddTabToCanvasMenuItem tabId="t1" worktreeId="wt" />)
    fireEvent.click(await screen.findByText('Side'))
    expect(mocks.place).toHaveBeenCalledOnce()
    expect(mocks.place.mock.calls[0][0].boardId).toBe('b2')
  })

  it('renders nothing without boards, without a pane, or for a remote workspace', async () => {
    mocks.listBoards.mockResolvedValue([])
    const { container, rerender } = render(<AddTabToCanvasMenuItem tabId="t1" worktreeId="wt" />)
    await waitFor(() => expect(mocks.listBoards).toHaveBeenCalled())
    expect(container.textContent).toBe('')
    mocks.listBoards.mockResolvedValue([board('b1', 'Main')])
    mocks.state = { terminalLayoutsByTabId: {} }
    rerender(<AddTabToCanvasMenuItem tabId="t1" worktreeId="wt" />)
    expect(container.textContent).toBe('')
    mocks.state = { terminalLayoutsByTabId: { t1: { activeLeafId: LEAF } } }
    mocks.remote = 'env-1'
    rerender(<AddTabToCanvasMenuItem tabId="t1" worktreeId="wt" />)
    expect(container.textContent).toBe('')
  })

  it('reads the host board list on open and shows a disabled item meanwhile', async () => {
    let resolve: (boards: unknown[]) => void = () => {}
    mocks.listBoards.mockReturnValue(new Promise((r) => (resolve = r)))
    useCanvasStore.setState({ boards: [board('stale', 'Stale')] })
    render(<AddTabToCanvasMenuItem tabId="t1" worktreeId="wt" />)
    expect(screen.queryByText('Stale')).toBeNull()
    expect(screen.getByRole('button', { name: 'Add to Canvas' }).hasAttribute('disabled')).toBe(
      true
    )
    resolve([board('b9', 'Fresh')])
    fireEvent.click(await screen.findByText('Add to Canvas'))
    expect(mocks.place.mock.calls[0][0].boardId).toBe('b9')
  })

  it('shows no item when the board list cannot be read', async () => {
    mocks.listBoards.mockRejectedValue(new Error('down'))
    useCanvasStore.setState({ boards: [board('stale', 'Stale')] })
    const { container } = render(<AddTabToCanvasMenuItem tabId="t1" worktreeId="wt" />)
    await waitFor(() => expect(mocks.listBoards).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 0))
    expect(container.textContent).toBe('')
  })
})
