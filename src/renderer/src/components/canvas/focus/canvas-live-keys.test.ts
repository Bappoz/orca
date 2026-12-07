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
  it('Enter edits the selected arrow label', () => {
    expect(
      canvasLiveKeyAction(key({ key: 'Enter' }), [{ id: 'a', data: { kind: 'arrow' } }], null)
    ).toEqual({ kind: 'edit', nodeId: 'a' })
  })
  it('Enter opens the one selected agent node', () => {
    expect(canvasLiveKeyAction(key({ key: 'Enter' }), [agent], null)).toEqual({
      kind: 'open',
      nodeId: 'n1'
    })
  })

  it('Enter hands off only to the selected browser node that owns focus', () => {
    const browser = { id: 'b2', data: { kind: 'browser' } }
    const wrapper = document.createElement('div')
    wrapper.className = 'react-flow__node'
    wrapper.dataset.id = agent.id
    expect(canvasLiveKeyAction(key({ key: 'Enter' }), [browser], live)).toEqual({
      kind: 'browser',
      nodeId: browser.id
    })
    expect(canvasLiveKeyAction(key({ key: 'Enter' }, wrapper), [browser], live)).toBeNull()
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

  it('Enter edits the one selected note or text', () => {
    const note = { id: 'w1', data: { kind: 'note' } }
    const text = { id: 'w2', data: { kind: 'text' } }
    expect(canvasLiveKeyAction(key({ key: 'Enter' }), [note], null)).toEqual({
      kind: 'edit',
      nodeId: 'w1'
    })
    expect(canvasLiveKeyAction(key({ key: 'Enter' }), [text], null)).toEqual({
      kind: 'edit',
      nodeId: 'w2'
    })
  })

  it('with several selected, Enter edits the focused note and nothing otherwise', () => {
    const first = { id: 'w1', data: { kind: 'note' } }
    const second = { id: 'w2', data: { kind: 'note' } }
    const wrapper = document.createElement('div')
    wrapper.className = 'react-flow__node'
    wrapper.dataset.id = 'w2'
    const inner = document.createElement('div')
    wrapper.append(inner)
    expect(canvasLiveKeyAction(key({ key: 'Enter' }, inner), [first, second], null)).toEqual({
      kind: 'edit',
      nodeId: 'w2'
    })
    expect(canvasLiveKeyAction(key({ key: 'Enter' }), [first, second], null)).toBeNull()
  })

  it('Enter on a focused link stays with the link when a note is selected', () => {
    const note = { id: 'w1', data: { kind: 'note' } }
    const link = document.createElement('a')
    expect(canvasLiveKeyAction(key({ key: 'Enter' }, link), [note], null)).toBeNull()
  })

  it('Enter on a focused but unselected node does not edit the selected note', () => {
    const note = { id: 'w1', data: { kind: 'note' } }
    const wrapper = document.createElement('div')
    wrapper.className = 'react-flow__node'
    wrapper.dataset.id = 'w9'
    const inner = document.createElement('div')
    wrapper.append(inner)
    expect(canvasLiveKeyAction(key({ key: 'Enter' }, inner), [note], null)).toBeNull()
  })
})
