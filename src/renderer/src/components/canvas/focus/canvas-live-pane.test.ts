import { beforeEach, describe, expect, it } from 'vitest'
import { useCanvasLivePane } from './canvas-live-pane'

beforeEach(() => useCanvasLivePane.getState().close())

describe('canvas live pane', () => {
  it('holds exactly one live card: opening another replaces the first', () => {
    useCanvasLivePane.getState().open('b1', 'node-a')
    useCanvasLivePane.getState().open('b1', 'node-b')
    expect(useCanvasLivePane.getState().live).toEqual({ boardId: 'b1', nodeId: 'node-b' })
  })

  it('closes to none', () => {
    useCanvasLivePane.getState().open('b1', 'node-a')
    useCanvasLivePane.getState().close()
    expect(useCanvasLivePane.getState().live).toBeNull()
  })
})
