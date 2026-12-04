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
    assets.describe = async (hash) => fixtures.find((file) => file.assetId === hash)
    assets.canAttach = () => true
    const create = (source: CanvasAsset): CanvasOp => ({
      op: 'create',
      item: { kind: 'file', source }
    })
    await service.apply(user, boardId, [...fixtures.slice(0, 4), fixtures[0]].map(create))
    const frames: unknown[] = []
    service.subscribe(boardId, (frame) => frames.push(frame))
    const results = await Promise.allSettled([
      service.apply(user, boardId, [create(fixtures[4])]),
      service.apply(user, boardId, [create(fixtures[5])])
    ])
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected'])
    expect(results[1]).toMatchObject({ reason: { code: 'limit_exceeded' } })
    expect(service.getBoard(boardId)).toMatchObject({ rev: 3 })
    expect(service.getBoard(boardId).items).toHaveLength(6)
    expect(frames).toHaveLength(2)

    const last = service.getBoard(boardId).items.at(-1)!
    await service.apply(user, boardId, [{ op: 'delete', id: last.id, expectedRev: last.rev }])
    expect((await service.apply(user, boardId, [create(fixtures[4])])).upserted[0]).toMatchObject({
      source: fixtures[4]
    })
    expect((await service.duplicateBoard(user, boardId)).items.at(-1)).toMatchObject({
      source: fixtures[4]
    })
  } finally {
    await assets.dispose()
    rmSync(profile, { recursive: true, force: true })
  }
})

it('does not overwrite a board rename during asynchronous blob validation', async () => {
  const assets = new CanvasAssetStore(tmpdir())
  const { store } = memoryCanvasStore()
  let sequence = 0
  const user = { kind: 'user' } as const
  const service = new CanvasService({
    store: () => store,
    assets,
    readRun: () => null,
    now: () => 1,
    newId: (prefix) => `${prefix}${++sequence}`
  })
  const source: CanvasAsset = {
    kind: 'asset',
    assetId: 'a'.repeat(64),
    name: 'hello.txt',
    bytes: 5,
    mime: 'text/plain'
  }
  const reading = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<void>()
  assets.canAttach = () => true
  assets.describe = async () => {
    reading.resolve()
    await finish.promise
    return { bytes: 5, mime: 'text/plain' }
  }
  assets.claim = async () => {}
  const { id } = service.createBoard(user, { name: 'Before' })
  const writing = service.apply(user, id, [{ op: 'create', item: { kind: 'file', source } }])
  await reading.promise
  service.renameBoard(user, id, 'After', 1)
  finish.resolve()
  await expect(writing).rejects.toMatchObject({ code: 'stale_rev' })
  expect(service.getBoard(id)).toMatchObject({ name: 'After', rev: 2, items: [] })
})
