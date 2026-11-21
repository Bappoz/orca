import { describe, expect, it, vi } from 'vitest'
import { CanvasFocusHub } from './canvas-focus-hub'

describe('CanvasFocusHub', () => {
  it('delivers to every listener and reports the count', () => {
    const hub = new CanvasFocusHub()
    const a = vi.fn()
    const b = vi.fn()
    hub.subscribe(a)
    const stop = hub.subscribe(b)
    expect(hub.request({ boardId: 'b1', nodeId: 'tc:c' })).toBe(2)
    stop()
    expect(hub.request({ boardId: 'b1', nodeId: null })).toBe(1)
    expect(a).toHaveBeenCalledTimes(2)
    expect(a).toHaveBeenLastCalledWith({ boardId: 'b1', nodeId: null, seq: 2 })
  })
})
