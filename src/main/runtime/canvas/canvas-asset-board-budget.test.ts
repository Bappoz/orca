import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { CanvasOp } from '../../../shared/canvas/canvas-ops'
import { CanvasAssetStore, type CanvasAsset } from './canvas-asset-store'
import { CanvasService } from './canvas-service'
import { memoryCanvasStore } from './canvas.test-fixture'

it('enforces the final board budget before changing its revision or publishing a frame', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'canvas-budget-'))
  const assets = new CanvasAssetStore(profile)
  let sequence = 0
  const { store } = memoryCanvasStore()
  const user = { kind: 'user' } as const
  const service = new CanvasService({
    store: () => store,
    assets,
    readRun: () => null,
    now: () => 2,
    newId: (prefix) => `${prefix}${++sequence}`
  })
  try {
    const boardId = service.createBoard(user, { name: 'Budget' }).id
    const fixtures = Array.from({ length: 6 }, (_, index): CanvasAsset => ({
      kind: 'asset',
      assetId: createHash('sha256').update(String(index)).digest('hex'),
      name: `fixture-${index}`,
      bytes: index < 5 ? 52_428_800 : 1,
      mime: 'application/octet-stream'
    }))
    // Inject only verified blob metadata so the boundary test doesn’t allocate 250 MiB.
    assets.describe = (hash) => fixtures.find((file) => file.assetId === hash)
    assets.canAttach = () => true
    const create = (source: CanvasAsset): CanvasOp => ({
      op: 'create',
      item: { kind: 'file', source }
    })
    service.apply(user, boardId, [...fixtures.slice(0, 4), fixtures[0]].map(create))
    const frames: unknown[] = []
    service.subscribe(boardId, (frame) => frames.push(frame))
    const results = await Promise.allSettled([
      Promise.resolve().then(() => service.apply(user, boardId, [create(fixtures[4])])),
      Promise.resolve().then(() => service.apply(user, boardId, [create(fixtures[5])]))
    ])
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected'])
    expect(results[1]).toMatchObject({ reason: { code: 'limit_exceeded' } })
    expect(service.getBoard(boardId)).toMatchObject({ rev: 3 })
    expect(service.getBoard(boardId).items).toHaveLength(6)
    expect(frames).toHaveLength(2)

    const last = service.getBoard(boardId).items.at(-1)!
    service.apply(user, boardId, [{ op: 'delete', id: last.id, expectedRev: last.rev }])
    expect(service.apply(user, boardId, [create(fixtures[4])]).upserted[0]).toMatchObject({
      source: fixtures[4]
    })
    expect(service.duplicateBoard(user, boardId).items.at(-1)).toMatchObject({
      source: fixtures[4]
    })
  } finally {
    assets.dispose()
    rmSync(profile, { recursive: true, force: true })
  }
})
