import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import * as fileIo from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CanvasAssetStore } from './canvas-asset-store'

const content = Buffer.from('hello')
const assetId = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
const owner = { caller: 'alice', boardId: 'cb_board' }
const start = { name: 'hello.txt', bytes: 5, assetId }

describe('canvas asset publication', () => {
  let profile: string
  let store: CanvasAssetStore

  beforeEach(() => {
    profile = mkdtempSync(join(tmpdir(), 'canvas-assets-'))
    store = new CanvasAssetStore(profile)
  })

  afterEach(async () => {
    await store.dispose()
    rmSync(profile, { recursive: true, force: true })
  })

  it('never publishes incomplete or hash-mismatched uploads', async () => {
    const short = await store.start(owner, start)
    await store.append(owner, short, 0, content.subarray(0, 4))
    await expect(store.commit(owner, short)).rejects.toThrow(/size/i)

    const wrong = await store.start(owner, start)
    await store.append(owner, wrong, 0, Buffer.from('world'))
    await expect(store.commit(owner, wrong)).rejects.toThrow(/hash/i)
    expect(readdirSync(join(profile, 'canvas-assets'))).toEqual([])
  })

  it('bounds actual writes independently of client declarations', async () => {
    await expect(store.start(owner, { ...start, bytes: 52_428_801 })).rejects.toThrow(/size/i)
    const limit = await store.start(owner, { ...start, bytes: 52_428_800 })
    await store.abort(owner, limit)

    const upload = await store.start(owner, start)
    await expect(store.append(owner, upload, 0, Buffer.from('hello!'))).rejects.toThrow(/size/i)
    await store.append(owner, upload, 0, content)
    await expect(store.commit(owner, upload)).resolves.toEqual({
      kind: 'asset',
      assetId,
      bytes: 5,
      mime: 'text/plain',
      name: 'hello.txt'
    })
  })

  it('deduplicates publication without transferring transaction ownership', async () => {
    const other = { ...owner, caller: 'bob' }
    const first = await store.start(owner, start)
    const second = await store.start(other, start)
    const abandoned = await store.start(owner, start)
    await store.append(owner, first, 0, content)
    await store.append(other, second, 0, content)
    await store.append(owner, abandoned, 0, content)
    await expect(store.abort(other, abandoned)).rejects.toThrow(/not found/i)
    await expect(store.commit({ ...owner, boardId: 'cb_other' }, first)).rejects.toThrow(
      /not found/i
    )

    const [one, two] = await Promise.all([store.commit(owner, first), store.commit(other, second)])
    await store.abort(owner, abandoned)
    expect(one).toEqual(two)
    await expect(store.commit(owner, first)).resolves.toEqual(one)
    await expect(store.commit(other, first)).rejects.toThrow(/not found/i)
    expect(readdirSync(join(profile, 'canvas-assets'))).toEqual([assetId])
    expect(readFileSync(join(profile, 'canvas-assets', assetId), 'utf8')).toBe('hello')
  })

  it('publishes on volumes without hard links and refuses to clobber a corrupt blob', async () => {
    const unsupportedLink = vi.spyOn(fileIo, 'link').mockRejectedValue(
      Object.assign(new Error('Hard links unavailable'), {
        code: process.platform === 'win32' ? 'EISDIR' : 'EPERM'
      })
    )
    try {
      const first = await store.start(owner, start)
      await store.append(owner, first, 0, content)
      await expect(store.commit(owner, first)).resolves.toMatchObject({ assetId })
      const blob = join(store.root, assetId)
      expect(readFileSync(blob, 'utf8')).toBe('hello')

      writeFileSync(blob, 'world')
      const second = await store.start(owner, start)
      await store.append(owner, second, 0, content)
      await expect(store.commit(owner, second)).rejects.toThrow(/integrity/i)
      expect(readFileSync(blob, 'utf8')).toBe('world')
      expect(readdirSync(store.root)).toEqual([assetId])
    } finally {
      unsupportedLink.mockRestore()
    }
  })
})
