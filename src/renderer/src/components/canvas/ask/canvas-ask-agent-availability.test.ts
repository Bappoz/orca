import { describe, expect, it } from 'vitest'
import { canAskAgentOnBoard } from './canvas-ask-agent-availability'

describe('canAskAgentOnBoard', () => {
  it('allows only a board served by this window, never a paired runtime or an unknown host', () => {
    expect(canAskAgentOnBoard('local')).toBe(true)
    expect(canAskAgentOnBoard('runtime:env-1')).toBe(false)
    expect(canAskAgentOnBoard(null)).toBe(false)
  })
})
