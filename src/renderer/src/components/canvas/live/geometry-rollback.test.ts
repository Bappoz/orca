import { describe, expect, it, vi } from 'vitest'
import {
  claimGeometry,
  registerGeometryRestorer,
  rollbackGeometry,
  releaseGeometry
} from './geometry-rollback'

describe('geometry rollback ownership', () => {
  it('rolls back only the nodes the failed gesture still owns', () => {
    const restore = vi.fn()
    const unregister = registerGeometryRestorer('b1', restore)
    const first = claimGeometry('b1', ['a', 'b'])
    claimGeometry('b1', ['b'])
    rollbackGeometry('b1', first)
    expect(restore).toHaveBeenCalledWith(new Set(['a']))
    unregister()
  })

  it('does not roll back a settled gesture or restore twice', () => {
    const restore = vi.fn()
    const unregister = registerGeometryRestorer('b2', restore)
    const done = claimGeometry('b2', ['a'])
    releaseGeometry('b2', done)
    rollbackGeometry('b2', done)
    const failed = claimGeometry('b2', ['a'])
    rollbackGeometry('b2', failed)
    rollbackGeometry('b2', failed)
    expect(restore).toHaveBeenCalledTimes(1)
    unregister()
  })

  it('gives a node back to the older gesture when the newer one is cancelled', () => {
    const restore = vi.fn()
    const unregister = registerGeometryRestorer('b3', restore)
    const older = claimGeometry('b3', ['a'])
    const newer = claimGeometry('b3', ['a'])
    releaseGeometry('b3', newer)
    rollbackGeometry('b3', older)
    expect(restore).toHaveBeenCalledWith(new Set(['a']))
    unregister()
  })
})
