// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ReactFlow, ReactFlowProvider, type Node } from '@xyflow/react'

const applyOps = vi.fn(async () => ({ rev: 6, upserted: [], removed: [] }))
vi.mock('../state/canvas-board-client', () => ({ applyOps }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback: string, values?: Record<string, string>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => values?.[name] ?? '')
}))

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
  )
})
beforeEach(() => {
  applyOps.mockClear()
  forgetCanvasHistory('b1')
})
afterEach(cleanup)

const { CanvasPropertiesBar } = await import('./CanvasPropertiesBar')
const { TooltipProvider } = await import('@/components/ui/tooltip')
const { useCanvasStore } = await import('../state/canvas-store')
const { useNoteDraftStore } = await import('../whiteboard/note-draft-store')
const { forgetCanvasHistory } = await import('../undo/canvas-undo-history')
const { makeBoard, makeNote, makeFrame } = await import('../state/canvas-board.test-fixture')

function mount(selectedIds: string[]) {
  const nodes: Node[] = ['n', 'f'].map((id, index) => ({
    id,
    position: { x: index * 300, y: 0 },
    width: 200,
    height: 120,
    data: {},
    selected: selectedIds.includes(id)
  }))
  const root = { current: document.createElement('div') }
  return render(
    <TooltipProvider>
      <ReactFlowProvider>
        <div style={{ width: 800, height: 600 }}>
          <ReactFlow nodes={nodes} fitView>
            <CanvasPropertiesBar boardId="b1" root={root} />
          </ReactFlow>
        </div>
      </ReactFlowProvider>
    </TooltipProvider>
  )
}

function seed(locked: boolean): void {
  useCanvasStore.setState({
    boardsById: {
      b1: makeBoard({
        items: [{ ...makeNote('n', 3), locked }, makeFrame('f', { rev: 4, locked })]
      })
    }
  })
}

describe('CanvasPropertiesBar', () => {
  it('changes the selected arrow head through the properties bar', async () => {
    useCanvasStore.setState({
      boardsById: {
        b1: makeBoard({
          items: [
            {
              ...makeNote('n', 3),
              kind: 'arrow',
              label: '',
              from: { x: 0, y: 0 },
              to: { x: 300, y: 60 }
            }
          ]
        })
      }
    })
    mount(['n'])
    fireEvent.click(await screen.findByRole('button', { name: 'Start arrowhead' }))
    expect(applyOps).toHaveBeenCalledWith('b1', [
      { op: 'update', id: 'n', expectedRev: 3, patch: { startHead: 'arrow' } }
    ])
  })

  it('sends one colour update per selected item in a single batch', async () => {
    seed(false)
    mount(['n', 'f'])
    fireEvent.click(await screen.findByRole('button', { name: 'Green fill' }))
    expect(applyOps).toHaveBeenCalledWith('b1', [
      { op: 'update', id: 'n', expectedRev: 3, patch: { color: 'green' } },
      { op: 'update', id: 'f', expectedRev: 4, patch: { color: 'green' } }
    ])
  })

  it('hides styling on locked items but keeps the lock toggle working', async () => {
    seed(true)
    mount(['n'])
    await screen.findByRole('button', { name: 'Unlock' })
    expect(screen.queryByRole('button', { name: 'Green fill' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    expect(applyOps).toHaveBeenCalledWith('b1', [
      { op: 'update', id: 'n', expectedRev: 3, patch: { locked: false } }
    ])
  })

  it('is hidden while a selected note is being edited', async () => {
    seed(false)
    useNoteDraftStore.getState().open('b1', 'n', {
      field: 'markdown',
      text: 'x',
      baseRev: 3,
      baseText: 'x',
      conflict: false,
      reviewed: null,
      saving: false
    })
    mount(['n'])
    await waitFor(() => expect(screen.queryByRole('toolbar')).toBeNull())
    useNoteDraftStore.getState().close('b1', 'n')
    await screen.findByRole('toolbar')
  })

  it('stays visible for a locked note that still holds a draft, so it can be unlocked', async () => {
    seed(true)
    useNoteDraftStore.getState().open('b1', 'n', {
      field: 'markdown',
      text: 'typed',
      baseRev: 3,
      baseText: 'x',
      conflict: false,
      reviewed: null,
      saving: false
    })
    mount(['n'])
    expect(await screen.findByRole('button', { name: 'Unlock' })).toBeDefined()
    useNoteDraftStore.getState().close('b1', 'n')
  })
})
