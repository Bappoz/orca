// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { canvasLiveKeyAction } from './canvas-live-keys'

const agent = { id: 'n1', data: { kind: 'agent', ended: false } }
const task = { id: 't1', data: { kind: 'task' } }
const live = { boardId: 'b1', nodeId: 'n1' }

function key(init: KeyboardEventInit, target?: Element): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, ...init })
  if (target) {
    Object.defineProperty(event, 'target', { value: target })
  }
  return event
}

describe('canvasLiveKeyAction', () => {
  it('Enter opens the one selected agent node', () => {
    expect(canvasLiveKeyAction(key({ key: 'Enter' }), [agent], null)).toEqual({
      kind: 'open',
      nodeId: 'n1'
    })
  })

  it('Enter does nothing for zero, several or non-agent selections', () => {
    expect(canvasLiveKeyAction(key({ key: 'Enter' }), [], null)).toBeNull()
    expect(canvasLiveKeyAction(key({ key: 'Enter' }), [agent, agent], null)).toBeNull()
    expect(canvasLiveKeyAction(key({ key: 'Enter' }), [task], null)).toBeNull()
  })

  it('Enter on a focused button stays with the button', () => {
    const button = document.createElement('button')
    expect(canvasLiveKeyAction(key({ key: 'Enter' }, button), [agent], null)).toBeNull()
  })

  it('Esc closes only when a card is live', () => {
    expect(canvasLiveKeyAction(key({ key: 'Escape' }), [], live)).toEqual({ kind: 'close' })
    expect(canvasLiveKeyAction(key({ key: 'Escape' }), [], null)).toBeNull()
  })

  it('ignores modified keys', () => {
    expect(canvasLiveKeyAction(key({ key: 'Enter', metaKey: true }), [agent], null)).toBeNull()
    expect(canvasLiveKeyAction(key({ key: 'Escape', shiftKey: true }), [], live)).toBeNull()
  })
})
