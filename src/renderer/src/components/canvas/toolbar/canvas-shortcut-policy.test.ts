// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { canvasShortcutAllowed } from './canvas-shortcut-policy'

let root: HTMLDivElement
let surface: HTMLDivElement

beforeEach(() => {
  root = document.createElement('div')
  surface = document.createElement('div')
  surface.tabIndex = 0
  root.append(surface)
  document.body.append(root)
})
afterEach(() => root.remove())

function keydown(target: EventTarget, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', bubbles: true, ...init })
  Object.defineProperty(event, 'target', { value: target })
  return event
}

describe('canvasShortcutAllowed', () => {
  it('allows tool keys with focus on the surface', () => {
    expect(canvasShortcutAllowed(keydown(surface), root)).toBe(true)
  })

  it.each([
    ['a textarea', () => document.createElement('textarea')],
    ['an input', () => document.createElement('input')],
    [
      'a contenteditable',
      () => Object.assign(document.createElement('div'), { contentEditable: 'true' })
    ],
    [
      'a terminal',
      () => {
        const xterm = document.createElement('div')
        xterm.className = 'xterm'
        const helper = document.createElement('textarea')
        helper.className = 'xterm-helper-textarea'
        xterm.append(helper)
        return helper
      }
    ]
  ])('refuses tool keys while typing in %s', (_name, make) => {
    const target = make()
    surface.append(target.closest('.xterm') ?? target)
    expect(canvasShortcutAllowed(keydown(target), root)).toBe(false)
  })

  it('refuses keys from a control inside a node', () => {
    const controls = document.createElement('div')
    controls.setAttribute('data-canvas-node-controls', '')
    const button = document.createElement('button')
    controls.append(button)
    surface.append(controls)
    expect(canvasShortcutAllowed(keydown(button, { key: 'Escape', code: 'Escape' }), root)).toBe(
      false
    )
  })

  it('refuses keys from outside the canvas', () => {
    expect(canvasShortcutAllowed(keydown(document.body), root)).toBe(false)
  })

  it('refuses keys an IME is composing', () => {
    expect(canvasShortcutAllowed(keydown(surface, { isComposing: true }), root)).toBe(false)
  })

  it('refuses keys another handler already took', () => {
    const event = keydown(surface, { cancelable: true })
    event.preventDefault()
    expect(canvasShortcutAllowed(event, root)).toBe(false)
  })
})
