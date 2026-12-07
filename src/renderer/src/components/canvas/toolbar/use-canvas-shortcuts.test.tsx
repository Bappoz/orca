// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const flow = vi.hoisted(() => ({
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  zoomTo: vi.fn(),
  fitView: vi.fn(),
  getNodes: vi.fn<() => { id: string; selected?: boolean; data?: { kind: string } }[]>(() => []),
  screenToFlowPosition: ({ x, y }: { x: number; y: number }) => ({ x: x * 2, y: y * 2 })
}))
vi.mock('@xyflow/react', () => ({ useReactFlow: () => flow }))
vi.mock('@/store', () => ({ useAppStore: { getState: () => ({ keybindings: {} }) } }))
vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback: string) => fallback
}))
vi.mock('@/lib/keyboard/shortcut-platform', () => ({ getShortcutPlatform: () => 'linux' }))
vi.mock('../focus/use-canvas-live-focus', () => ({ useCanvasLiveFocus: () => vi.fn() }))
const focusCanvasBrowser = vi.hoisted(() => vi.fn())
vi.mock('../focus/focus-canvas-browser', () => ({ focusCanvasBrowser }))

const history = vi.hoisted(() => ({
  undoBoard: vi.fn(),
  redoBoard: vi.fn(),
  deleteWhiteboardSelection: vi.fn()
}))
vi.mock('../undo/canvas-undo-actions', () => ({
  undoBoard: history.undoBoard,
  redoBoard: history.redoBoard
}))
vi.mock('../whiteboard/delete-whiteboard-selection', () => ({
  deleteWhiteboardSelection: history.deleteWhiteboardSelection
}))

const listeners = vi.hoisted(() => new Set<(event: KeyboardEvent) => void>())
vi.mock('@/lib/keyboard/app-keyboard-router', () => ({
  addAppKeyListener: (_type: string, fn: (event: KeyboardEvent) => void) => listeners.add(fn),
  removeAppKeyListener: (_type: string, fn: (event: KeyboardEvent) => void) => listeners.delete(fn)
}))

const { useCanvasShortcuts } = await import('./use-canvas-shortcuts')
const { useCanvasStore } = await import('../state/canvas-store')
const { useCanvasLivePane } = await import('../focus/canvas-live-pane')
const { useNoteDraftStore } = await import('../whiteboard/note-draft-store')

function Harness(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useCanvasShortcuts(ref, 'b1')
  return (
    <div ref={ref} data-testid="root" tabIndex={-1}>
      <input data-testid="field" />
      <textarea data-testid="note" />
      <button data-testid="surface" />
    </div>
  )
}

function press(target: Element, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  Object.defineProperty(event, 'target', { value: target })
  act(() => listeners.forEach((fn) => fn(event)))
  return event
}

beforeEach(() => {
  history.undoBoard.mockReset()
  history.redoBoard.mockReset()
  history.deleteWhiteboardSelection.mockReset()
  flow.getNodes.mockReturnValue([])
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  focusCanvasBrowser.mockClear()
})
afterEach(() => {
  cleanup()
  listeners.clear()
  useCanvasLivePane.getState().close()
  useNoteDraftStore.setState(useNoteDraftStore.getInitialState(), true)
})

it('routes Enter for a selected browser while inputs retain their keys', () => {
  flow.getNodes.mockReturnValue([{ id: 'browser', selected: true, data: { kind: 'browser' } }])
  const { getByTestId } = render(<Harness />)
  expect(press(getByTestId('field'), { key: 'Enter' }).defaultPrevented).toBe(false)
  expect(press(getByTestId('note'), { key: 'Enter' }).defaultPrevented).toBe(false)
  expect(focusCanvasBrowser).not.toHaveBeenCalled()
  expect(press(getByTestId('root'), { key: 'Enter' }).defaultPrevented).toBe(true)
  expect(focusCanvasBrowser).toHaveBeenCalledWith('b1', 'browser')
})

it('Escape releases a pending browser on this board and leaves the next Escape alone', () => {
  const { getByTestId } = render(<Harness />)
  const target = getByTestId('root')
  const request = useCanvasLivePane.getState().startBrowser('b1', 'browser')
  expect(press(target, { key: 'Escape' }).defaultPrevented).toBe(true)
  expect(request?.controller.signal.aborted).toBe(true)
  expect(press(target, { key: 'Escape' }).defaultPrevented).toBe(false)
})

it('starting a draft cancels pending browser focus', () => {
  const { getByTestId } = render(<Harness />)
  flow.getNodes.mockReturnValue([{ id: 'draft', selected: true, data: { kind: 'note' } }])
  const request = useCanvasLivePane.getState().startBrowser('b1', 'browser')
  press(getByTestId('root'), { key: 'Enter' })
  expect(request?.controller.signal.aborted).toBe(true)
})

it('leaves Enter on a focused toolbar button alone when a comment is selected', () => {
  flow.getNodes.mockReturnValue([{ id: 'c', selected: true, data: { kind: 'comment' } }])
  const view = render(<Harness />)
  const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  Object.defineProperty(event, 'target', { value: view.getByTestId('surface') })
  act(() => listeners.forEach((listener) => listener(event)))
  expect(event.defaultPrevented).toBe(false)
})

describe('canvas create shortcuts', () => {
  it('requests an agent at the last pointer position on Shift+A', () => {
    const { getByTestId } = render(<Harness />)
    const root = getByTestId('root')
    act(() => {
      root.dispatchEvent(new MouseEvent('pointermove', { clientX: 30, clientY: 40, bubbles: true }))
    })
    press(getByTestId('surface'), { key: 'A', code: 'KeyA', shiftKey: true })
    expect(useCanvasStore.getState().createRequest).toEqual({
      kind: 'agent',
      point: { x: 60, y: 80 }
    })
    expect(useCanvasStore.getState().activeTool).toBe('select')
  })

  it('requests a terminal on Shift+T', () => {
    const { getByTestId } = render(<Harness />)
    press(getByTestId('surface'), { key: 'T', code: 'KeyT', shiftKey: true })
    expect(useCanvasStore.getState().createRequest?.kind).toBe('terminal')
  })

  it('ignores the chord while an input has focus', () => {
    const { getByTestId } = render(<Harness />)
    press(getByTestId('field'), { key: 'A', code: 'KeyA', shiftKey: true })
    expect(useCanvasStore.getState().createRequest).toBeNull()
  })
})

describe('canvas eraser shortcut', () => {
  it('picks the eraser on bare E, but not while typing', () => {
    const { getByTestId } = render(<Harness />)
    press(getByTestId('note'), { key: 'e', code: 'KeyE' })
    expect(useCanvasStore.getState().activeTool).toBe('select')
    press(getByTestId('surface'), { key: 'e', code: 'KeyE' })
    expect(useCanvasStore.getState().activeTool).toBe('eraser')
  })
})

describe('canvas history and delete shortcuts', () => {
  it('undoes on Ctrl+Z and redoes on Ctrl+Shift+Z for this board', () => {
    const { getByTestId } = render(<Harness />)
    press(getByTestId('surface'), { key: 'z', code: 'KeyZ', ctrlKey: true })
    expect(history.undoBoard).toHaveBeenCalledWith('b1', [])
    press(getByTestId('surface'), { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
    expect(history.redoBoard).toHaveBeenCalledWith('b1', [])
  })

  it('leaves Ctrl+Z to the note textarea while typing', () => {
    const { getByTestId } = render(<Harness />)
    press(getByTestId('note'), { key: 'z', code: 'KeyZ', ctrlKey: true })
    press(getByTestId('note'), { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
    press(getByTestId('note'), { key: 'Backspace', code: 'Backspace' })
    expect(history.undoBoard).not.toHaveBeenCalled()
    expect(history.redoBoard).not.toHaveBeenCalled()
    expect(history.deleteWhiteboardSelection).not.toHaveBeenCalled()
  })

  it('deletes the selected nodes on Delete and Backspace', () => {
    flow.getNodes.mockReturnValue([{ id: 'n1', selected: true }, { id: 'n2' }])
    const { getByTestId } = render(<Harness />)
    press(getByTestId('surface'), { key: 'Delete', code: 'Delete' })
    press(getByTestId('surface'), { key: 'Backspace', code: 'Backspace' })
    expect(history.deleteWhiteboardSelection).toHaveBeenCalledTimes(2)
    expect(history.deleteWhiteboardSelection).toHaveBeenCalledWith(
      'b1',
      ['n1'],
      [{ id: 'n1', selected: true }, { id: 'n2' }]
    )
  })

  it('returns focus to the canvas root on Delete so Ctrl+Z keeps working', () => {
    flow.getNodes.mockReturnValue([{ id: 'n1', selected: true }])
    const { getByTestId } = render(<Harness />)
    const surface = getByTestId('surface')
    surface.focus()
    press(surface, { key: 'Delete', code: 'Delete' })
    expect(document.activeElement).toBe(getByTestId('root'))
  })
})
