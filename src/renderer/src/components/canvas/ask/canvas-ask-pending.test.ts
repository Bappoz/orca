import { describe, expect, it } from 'vitest'
import { destinationSwitchBlocked, mayCloseFrom } from './canvas-ask-pending'

describe('Ask AI pending sends', () => {
  it('blocks switching while either destination has a send or an uncertain delivery pending', () => {
    expect(destinationSwitchBlocked({ agent: false, bot: false })).toBe(false)
    expect(destinationSwitchBlocked({ agent: true, bot: false })).toBe(true)
    expect(destinationSwitchBlocked({ agent: false, bot: true })).toBe(true)
  })

  it('lets only the destination on screen close the bar when its send settles late', () => {
    // The agent confirms after the owner moved on to typing a bot request.
    expect(mayCloseFrom({ shown: 'bot', finished: 'agent' })).toBe(false)
    expect(mayCloseFrom({ shown: 'agent', finished: 'agent' })).toBe(true)
  })
})
