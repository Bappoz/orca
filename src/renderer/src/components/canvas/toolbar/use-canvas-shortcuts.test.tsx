// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const flow = vi.hoisted(() => ({
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  zoomTo: vi.fn(),
  fitView: vi.fn(),
  getNodes: () => [],
  screenToFlowPosition: ({ x, y }: { x: number; y: number }) => ({ x: x * 2, y: y * 2 })
}))
vi.mock('@xyflow/react', () => ({ useReactFlow: () => flow }))
vi.mock('@/store', () => ({ useAppStore: { getState: () => ({ keybindings: {} }) } }))
vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback: string) => fallback
}))
vi.mock('@/lib/keyboard/shortcut-platform', () => ({ getShortcutPlatform: () => 'linux' }))
vi.mock('../focus/use-canvas-live-focus', () => ({ useCanvasLiveFocus: () => vi.fn() }))

const listeners = vi.hoisted(() => new Set<(event: KeyboardEvent) => void>())
vi.mock('@/lib/keyboard/app-keyboard-router', () => ({
  addAppKeyListener: (_type: string, fn: (event: KeyboardEvent) => void) => listeners.add(fn),
  removeAppKeyListener: (_type: string, fn: (event: KeyboardEvent) => void) => listeners.delete(fn)
}))

const { useCanvasShortcuts } = await import('./use-canvas-shortcuts')
const { useCanvasStore } = await import('../state/canvas-store')

function Harness(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useCanvasShortcuts(ref, 'b1')
  return (
    <div ref={ref} data-testid="root">
      <input data-testid="field" />
      <button data-testid="surface" />
    </div>
  )
}

function press(target: Element, init: KeyboardEventInit): void {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  Object.defineProperty(event, 'target', { value: target })
  act(() => listeners.forEach((fn) => fn(event)))
}

beforeEach(() => {
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
})
afterEach(() => {
  cleanup()
  listeners.clear()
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
