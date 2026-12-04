import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { CanvasAssetStore } from './canvas-asset-store'
import { collectCanvasAssets } from './canvas-asset-store-gc'

const WEEK = 604_800_000
const owner = { caller: 'desktop', boardId: 'cb_1' }

it('collects only old confirmed orphans and treats raw future boards and recovery snapshots as roots', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'canvas-gc-'))
  const store = new CanvasAssetStore(profile)
  const publish = async (name: string) => {
    const content = Buffer.from(name)
    const assetId = createHash('sha256').update(content).digest('hex')
    const id = await store.start(owner, { name, bytes: content.length, assetId })
    await store.append(owner, id, 0, content)
    await store.commit(owner, id)
    return assetId
  }
  try {
    const expired = await publish('expired')
    const future = await publish('future')
    const snapshot = await publish('snapshot')
    const reused = await publish('reused')
    const publishedAgain = await publish('reclaimed')
    const inventory = [
      [{ schemaVersion: 99, items: [{ futureAsset: { checksum: future.toUpperCase() } }] }],
      [{ schemaVersion: 1, items: [{ kind: 'browser', snapshot: { assetId: snapshot } }] }]
    ]

    await collectCanvasAssets(store, async () => inventory, 10)
    await collectCanvasAssets(store, async () => [...inventory, [{ value: reused }]], 20)
    await publish('reclaimed')
    const young = await publish('young')
    writeFileSync(join(store.root, 'a'.repeat(63)), 'not an asset')

    await collectCanvasAssets(store, async () => inventory, WEEK + 10)
    expect(existsSync(join(store.root, expired))).toBe(true)
    await collectCanvasAssets(store, async () => inventory, WEEK + 11)
    expect(existsSync(join(store.root, expired))).toBe(false)
    for (const hash of [future, snapshot, young, reused, publishedAgain, 'a'.repeat(63)]) {
      expect(existsSync(join(store.root, hash))).toBe(true)
    }

    await collectCanvasAssets(
      store,
      async () => {
        throw new Error('Backup inventory failed')
      },
      2 * WEEK + 100
    )
    await collectCanvasAssets(store, async () => inventory, 2 * WEEK + 101)
    for (const hash of [future, snapshot, young, reused, publishedAgain]) {
      expect(existsSync(join(store.root, hash))).toBe(true)
    }
  } finally {
    await store.dispose()
    rmSync(profile, { recursive: true, force: true })
  }
})

it('serializes a startup sweep with publication and removes markers stranded by a crash', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'canvas-gc-race-'))
  const store = new CanvasAssetStore(profile)
  try {
    const hash = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
    const content = Buffer.from('hello')
    const first = await store.start(owner, { name: 'hello.txt', bytes: 5 })
    await store.append(owner, first, 0, content)
    await store.commit(owner, first)

    await collectCanvasAssets(store, async () => [], 1)
    const stranded = join(store.root, `.orphan-${'a'.repeat(64)}`)
    writeFileSync(stranded, '1')
    const second = await store.start(owner, { name: 'hello.txt', bytes: 5 })
    await store.append(owner, second, 0, content)

    const inventory = Promise.withResolvers<readonly unknown[]>()
    const scanning = Promise.withResolvers<void>()
    const sweep = collectCanvasAssets(
      store,
      () => {
        scanning.resolve()
        return inventory.promise
      },
      WEEK + 2
    )
    await scanning.promise
    const republish = store.commit(owner, second)
    inventory.resolve([])
    await sweep
    await expect(republish).resolves.toMatchObject({ assetId: hash, bytes: 5 })
    expect(existsSync(join(store.root, hash))).toBe(true)
    expect(existsSync(stranded)).toBe(false)
  } finally {
    await store.dispose()
    rmSync(profile, { recursive: true, force: true })
  }
})

it('preserves an old orphan if the runtime closes during inventory', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'canvas-gc-shutdown-'))
  const store = new CanvasAssetStore(profile)
  try {
    const id = await store.start(owner, { name: 'hello.txt', bytes: 5 })
    await store.append(owner, id, 0, Buffer.from('hello'))
    const { assetId } = await store.commit(owner, id)
    await collectCanvasAssets(store, async () => [], 1)
    const abort = new AbortController()
    const started = Promise.withResolvers<void>()
    const inventory = Promise.withResolvers<readonly unknown[]>()
    const sweep = collectCanvasAssets(
      store,
      () => {
        started.resolve()
        return inventory.promise
      },
      WEEK + 2,
      abort.signal
    )
    await started.promise
    abort.abort()
    inventory.resolve([])
    await sweep
    expect(existsSync(join(store.root, assetId))).toBe(true)
    expect(existsSync(join(store.root, `.orphan-${assetId}`))).toBe(true)
  } finally {
    await store.dispose()
    rmSync(profile, { recursive: true, force: true })
  }
})
