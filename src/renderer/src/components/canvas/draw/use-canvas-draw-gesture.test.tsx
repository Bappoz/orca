// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { useCanvasDrawGesture } from './use-canvas-draw-gesture'

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
})

function setup(handleOnly = false) {
  const root = document.createElement('div')
  root.tabIndex = -1
  root.innerHTML =
    '<div class="react-flow__pane"></div><div class="react-flow__panel"><button>Tool</button></div><div class="react-flow__node"><input /><div class="xterm"></div></div>'
  document.body.append(root)
  const pane = root.querySelector('.react-flow__pane')!
  const committed: number[] = []
  const moved: number[] = []
  const hook = renderHook(
    ({ enabled, scopeId }) =>
      useCanvasDrawGesture({
        root: { current: root },
        enabled,
        scopeId,
        acceptTarget: handleOnly
          ? (target) => target instanceof Element && target.matches('button')
          : undefined,
        onStart: () => {},
        onMove: (events) => moved.push(...events.map((event) => event.clientX)),
        onEnd: (event) => committed.push(event.clientX),
        onCancel: () => {}
      }),
    { initialProps: { enabled: true, scopeId: 'b1' } }
  )
  const send = (
    type: string,
    x: number,
    options: PointerEventInit = {},
    target: EventTarget = pane
  ) => {
    act(() => {
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button: 0,
          buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
          clientX: x,
          ...options
        })
      )
    })
  }
  return { root, pane, hook, send, committed, moved }
}

describe('canvas draw gesture', () => {
  it('captures only a requested handle while a second touch anywhere still cancels it', () => {
    const { send, root, committed } = setup(true)
    const handle = root.querySelector('button')!
    send('pointerdown', 1)
    send('pointerup', 2)
    send('pointerdown', 40, {}, handle)
    send('pointerup', 42)
    send('pointerdown', 50, { pointerType: 'touch' }, handle)
    send('pointerdown', 60, { pointerType: 'touch', pointerId: 2, isPrimary: false })
    send('pointerup', 70, { pointerType: 'touch' })
    expect(committed).toEqual([42])
  })
  it('discards blur, lost capture and dropped releases before a fresh stroke', () => {
    const { send, root, committed } = setup()
    send('pointerdown', 1)
    act(() => window.dispatchEvent(new Event('blur')))
    send('pointerup', 2)
    send('pointerdown', 100)
    send('pointerup', 101)
    send('pointerdown', 3)
    send('lostpointercapture', 4, {}, root)
    send('pointerup', 5)
    send('pointerdown', 200)
    send('pointerup', 201)
    send('pointerdown', 6)
    send('pointermove', 7, { buttons: 0 })
    send('pointerup', 8)
    send('pointerdown', 300)
    send('pointerup', 301)
    expect(committed).toEqual([101, 201, 301])
  })

  it('clears stranded pinch contacts on blur so a new touch can draw', () => {
    const { send, committed } = setup()
    send('pointerdown', 1, { pointerType: 'touch' })
    send('pointerdown', 2, { pointerType: 'touch', pointerId: 2, isPrimary: false })
    act(() => window.dispatchEvent(new Event('blur')))
    send('pointerdown', 3, { pointerType: 'touch', pointerId: 3 })
    send('pointerup', 4, { pointerType: 'touch', pointerId: 3 })
    expect(committed).toEqual([4])
  })

  it('lets a pen replace an earlier palm contact without committing the palm', () => {
    const { send, committed } = setup()
    send('pointerdown', 1, { pointerType: 'touch' })
    send('pointermove', 2, { pointerType: 'touch' })
    send('pointerdown', 10, { pointerType: 'pen', pointerId: 2 })
    send('pointerup', 3, { pointerType: 'touch' })
    send('pointerup', 11, { pointerType: 'pen', pointerId: 2 })
    expect(committed).toEqual([11])
  })
  it('clears pinch contacts released outside the surface before a fresh touch stroke', () => {
    const { send, committed } = setup()
    send('pointerdown', 1, { pointerType: 'touch' })
    send('pointerdown', 2, { pointerType: 'touch', pointerId: 2, isPrimary: false })
    send('pointerup', 3, { pointerType: 'touch' }, document.body)
    send('pointerup', 4, { pointerType: 'touch', pointerId: 2 }, document.body)
    send('pointerdown', 10, { pointerType: 'touch', pointerId: 3 })
    send('pointerup', 11, { pointerType: 'touch', pointerId: 3 })
    expect(committed).toEqual([11])
  })
  it('commits a primary stroke once and forwards its moves', () => {
    const { send, committed, moved } = setup()
    send('pointerdown', 10)
    send('pointermove', 20)
    send('pointerup', 30)
    send('pointerup', 40)
    expect(committed).toEqual([30])
    expect(moved).toEqual([20])
  })

  it('discards cancel, Escape, tool and board changes, then accepts a fresh stroke', () => {
    const { send, root, hook, committed } = setup()
    send('pointerdown', 1)
    send('pointercancel', 2)
    send('pointerup', 3)
    send('pointerdown', 4)
    act(() => {
      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    send('pointerup', 5)
    send('pointerdown', 6)
    hook.rerender({ enabled: false, scopeId: 'b1' })
    send('pointerup', 7)
    hook.rerender({ enabled: true, scopeId: 'b1' })
    send('pointerdown', 8)
    hook.rerender({ enabled: true, scopeId: 'b2' })
    send('pointerup', 9)
    send('pointerdown', 10)
    send('pointerup', 11)
    expect(committed).toEqual([11])
  })

  it('yields to a second touch but ignores a palm while a pen is down', () => {
    const { send, committed } = setup()
    send('pointerdown', 1, { pointerType: 'touch' })
    send('pointerdown', 2, { pointerType: 'touch', pointerId: 2, isPrimary: false })
    send('pointerup', 3, { pointerType: 'touch' })
    send('pointerup', 4, { pointerType: 'touch', pointerId: 2 })
    send('pointerdown', 5, { pointerType: 'pen' })
    send('pointerdown', 6, { pointerType: 'touch', pointerId: 3 })
    send('pointerdown', 6, { pointerType: 'touch', pointerId: 4, isPrimary: false })
    send('pointerup', 7, { pointerType: 'touch', pointerId: 3 })
    send('pointerup', 7, { pointerType: 'touch', pointerId: 4 })
    send('pointerup', 8, { pointerType: 'pen' })
    expect(committed).toEqual([8])
  })

  it('leaves panels, editors, terminals and middle/right buttons alone', () => {
    const { root, send, committed } = setup()
    for (const selector of ['button', 'input', '.xterm']) {
      const target = root.querySelector(selector)!
      send('pointerdown', 1, {}, target)
      send('pointerup', 2, {}, target)
    }
    for (const button of [1, 2]) {
      send('pointerdown', 3, { button })
      send('pointerup', 4, { button })
    }
    send('pointerdown', 5)
    send('pointerup', 6)
    expect(committed).toEqual([6])
  })
})
