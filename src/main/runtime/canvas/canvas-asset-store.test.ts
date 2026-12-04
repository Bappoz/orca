import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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

  afterEach(() => {
    store.dispose()
    rmSync(profile, { recursive: true, force: true })
  })

  it('never publishes incomplete or hash-mismatched uploads', () => {
    const short = store.start(owner, start)
    store.append(owner, short, 0, content.subarray(0, 4))
    expect(() => store.commit(owner, short)).toThrow(/size/i)

    const wrong = store.start(owner, start)
    store.append(owner, wrong, 0, Buffer.from('world'))
    expect(() => store.commit(owner, wrong)).toThrow(/hash/i)
    expect(readdirSync(join(profile, 'canvas-assets'))).toEqual([])
  })

  it('bounds actual writes independently of client declarations', () => {
    expect(() => store.start(owner, { ...start, bytes: 52_428_801 })).toThrow(/size/i)
    const limit = store.start(owner, { ...start, bytes: 52_428_800 })
    store.abort(owner, limit)

    const upload = store.start(owner, start)
    expect(() => store.append(owner, upload, 0, Buffer.from('hello!'))).toThrow(/size/i)
    store.append(owner, upload, 0, content)
    expect(store.commit(owner, upload)).toEqual({
      kind: 'asset',
      assetId,
      bytes: 5,
      mime: 'text/plain',
      name: 'hello.txt'
    })
  })

  it('deduplicates publication without transferring transaction ownership', async () => {
    const other = { ...owner, caller: 'bob' }
    const first = store.start(owner, start)
    const second = store.start(other, start)
    const abandoned = store.start(owner, start)
    store.append(owner, first, 0, content)
    store.append(other, second, 0, content)
    store.append(owner, abandoned, 0, content)
    expect(() => store.abort(other, abandoned)).toThrow(/not found/i)
    expect(() => store.commit({ ...owner, boardId: 'cb_other' }, first)).toThrow(/not found/i)

    const [one, two] = await Promise.all([
      Promise.resolve().then(() => store.commit(owner, first)),
      Promise.resolve().then(() => store.commit(other, second))
    ])
    store.abort(owner, abandoned)
    expect(one).toEqual(two)
    expect(store.commit(owner, first)).toEqual(one)
    expect(() => store.commit(other, first)).toThrow(/not found/i)
    expect(readdirSync(join(profile, 'canvas-assets'))).toEqual([assetId])
    expect(readFileSync(join(profile, 'canvas-assets', assetId), 'utf8')).toBe('hello')
  })
})
