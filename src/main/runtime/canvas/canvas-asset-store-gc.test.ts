import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { CanvasAssetStore } from './canvas-asset-store'
import { collectCanvasAssets } from './canvas-asset-store-gc'

const WEEK = 604_800_000
const owner = { caller: 'desktop', boardId: 'cb_1' }

it('collects only old confirmed orphans and treats raw future boards and recovery snapshots as roots', () => {
  const profile = mkdtempSync(join(tmpdir(), 'canvas-gc-'))
  const store = new CanvasAssetStore(profile)
  const publish = (name: string) => {
    const content = Buffer.from(name)
    const assetId = createHash('sha256').update(content).digest('hex')
    const id = store.start(owner, { name, bytes: content.length, assetId })
    store.append(owner, id, 0, content)
    store.commit(owner, id)
    return assetId
  }
  try {
    const expired = publish('expired')
    const future = publish('future')
    const snapshot = publish('snapshot')
    const reused = publish('reused')
    const publishedAgain = publish('reclaimed')
    const inventory = [
      [{ schemaVersion: 99, items: [{ futureAsset: { checksum: future.toUpperCase() } }] }],
      [{ schemaVersion: 1, items: [{ kind: 'browser', snapshot: { assetId: snapshot } }] }]
    ]

    collectCanvasAssets(store, () => inventory, 10)
    collectCanvasAssets(store, () => [...inventory, [{ value: reused }]], 20)
    publish('reclaimed')
    const young = publish('young')
    writeFileSync(join(store.root, 'a'.repeat(63)), 'not an asset')

    collectCanvasAssets(store, () => inventory, WEEK + 10)
    expect(existsSync(join(store.root, expired))).toBe(true)
    collectCanvasAssets(store, () => inventory, WEEK + 11)
    expect(existsSync(join(store.root, expired))).toBe(false)
    for (const hash of [future, snapshot, young, reused, publishedAgain, 'a'.repeat(63)]) {
      expect(existsSync(join(store.root, hash))).toBe(true)
    }

    collectCanvasAssets(
      store,
      () => {
        throw new Error('Backup inventory failed')
      },
      2 * WEEK + 100
    )
    collectCanvasAssets(store, () => inventory, 2 * WEEK + 101)
    for (const hash of [future, snapshot, young, reused, publishedAgain]) {
      expect(existsSync(join(store.root, hash))).toBe(true)
    }
  } finally {
    store.dispose()
    rmSync(profile, { recursive: true, force: true })
  }
})
