import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CanvasItem, CanvasPageRef } from '../../../shared/canvas/canvas-model'
import { CanvasOpSchema, type CanvasActor, type CanvasOp } from '../../../shared/canvas/canvas-ops'
import { normalizePersistedCanvasBoards } from '../../../shared/canvas/canvas-normalize'
import { applyCanvasOps } from './canvas-board-ops'
import { copyCanvasBoard } from './canvas-board-copy'
import { CanvasAssetStore } from './canvas-asset-store'
import { CanvasService } from './canvas-service'
import { boardWith, memoryCanvasStore, paneItem } from './canvas.test-fixture'

const user: CanvasActor = { kind: 'user' }
const hash = 'a'.repeat(64)
const snapshot = {
  assetId: hash,
  width: 800,
  height: 600,
  scrollX: 0,
  scrollY: 0,
  dpr: 1,
  capturedAt: 1
}
const browser: Extract<CanvasItem, { kind: 'browser' }> = {
  ...paneItem('browser'),
  id: 'browser',
  kind: 'browser',
  page: { target: { kind: 'local' }, worktreeId: 'worktree', browserTabId: 'tab' },
  url: 'https://example.test/',
  title: 'Example',
  snapshot
}
const rect = { x: 2, y: 4, w: 50, h: 30 }
const pageRef: CanvasPageRef = {
  itemId: 'browser',
  rect,
  rectPage: { x: 2, y: 4, width: 50, height: 30 },
  selector: '#header',
  sourceFile: null,
  intent: 'fix',
  priority: 'important',
  originId: 'annotation'
}
const pin: Extract<CanvasItem, { kind: 'comment' }> = {
  ...paneItem('pin'),
  kind: 'comment',
  id: 'pin',
  attachedTo: 'browser',
  thread: [{ id: 'opening', body: 'Fix header', author: user, createdAt: 1 }],
  resolved: false,
  pageRef
}
const pinCreate = {
  op: 'create',
  item: { kind: 'comment', body: 'Fix header', attachedTo: 'browser', pageRef },
  expectedSnapshot: hash
}
const browserUpdate = (patch: Record<string, unknown>, expectedPins?: string[]) => ({
  op: 'update',
  id: 'browser',
  expectedRev: 1,
  patch,
  expectedPins
})

function apply(ops: unknown[], actor = user, items: CanvasItem[] = [browser, pin]) {
  let sequence = 0
  const board = { ...boardWith(items), agentsMayEditUserItems: true }
  return applyCanvasOps(
    board,
    ops.map((op) => CanvasOpSchema.parse(op)),
    actor,
    {
      now: 2,
      newItemId: () => `new-${++sequence}`
    }
  ).board
}

describe('browser snapshot and pin writes', () => {
  it.each<CanvasActor>([{ kind: 'agent', id: 'agent', label: null }, { kind: 'cli' }])(
    'reserves browser geometry, metadata, and pin mutations for the user ($kind)',
    (actor) => {
      for (const op of [
        { op: 'create', item: browser },
        browserUpdate({ title: 'New title' }),
        browserUpdate({ snapshot: { ...snapshot, scrollX: 5 } }, ['pin']),
        { op: 'delete', id: 'browser', expectedRev: 1 },
        pinCreate,
        { op: 'update', id: 'pin', expectedRev: 1, patch: { attachedTo: null } },
        { op: 'delete', id: 'pin', expectedRev: 1 }
      ]) {
        expect(() => apply([op], actor)).toThrow(expect.objectContaining({ code: 'not_permitted' }))
      }
      expect(
        apply([{ op: 'comment-reply', id: 'pin', body: 'Reply' }], actor).items[1]
      ).toMatchObject({ thread: [...pin.thread, { body: 'Reply' }] })
    }
  )

  it('rejects a browser reference added to an ordinary comment by its agent author', () => {
    const agent: CanvasActor = { kind: 'agent', id: 'agent', label: null }
    const ordinaryComment = { ...pin, attachedTo: null, pageRef: undefined, author: agent }
    const op = {
      op: 'update',
      id: 'pin',
      expectedRev: 1,
      patch: { attachedTo: 'browser', pageRef }
    }
    expect(() => apply([op], agent, [browser, ordinaryComment])).toThrow(
      expect.objectContaining({ code: 'not_permitted' })
    )
  })

  it('keeps a user relink on the same workspace and host', () => {
    const newTab = { ...browser.page, browserTabId: 'replacement' }
    expect(apply([browserUpdate({ page: newTab })]).items[0]).toMatchObject({ page: newTab })
    for (const page of [
      { ...newTab, worktreeId: 'other' },
      { ...newTab, target: { kind: 'environment', environmentId: 'other' } }
    ]) {
      expect(() => apply([browserUpdate({ page })])).toThrow(
        expect.objectContaining({ code: 'invalid_argument' })
      )
    }
  })

  it('requires a pin wholly outside the current snapshot to be orphaned', () => {
    const outside = {
      ...pageRef,
      rect: { ...rect, x: snapshot.width },
      rectPage: { ...pageRef.rectPage, x: snapshot.width }
    }
    const create = (ref: CanvasPageRef) => ({
      ...pinCreate,
      item: { ...pinCreate.item, pageRef: ref }
    })
    expect(() => apply([create(outside)], user, [browser])).toThrow(
      expect.objectContaining({ code: 'invalid_argument' })
    )
    expect(apply([create({ ...outside, orphaned: true })], user, [browser]).items[1]).toMatchObject(
      {
        pageRef: { orphaned: true }
      }
    )
  })

  it('redacts copied credentials even when embedded in the page title', () => {
    const url =
      'https://name:pass@example.test/?token=secret-value&view=all#anchor?access_key=other-secret'
    const next = apply([browserUpdate({ url, title: `See ${url}` })])
    expect(JSON.stringify(next)).not.toMatch(/name:pass|secret-value|other-secret/)
    expect(next.items[0]).toMatchObject({ url: 'https://example.test/?view=all#anchor' })
  })

  it('fences a snapshot against the pin set and requires new coordinates in the same batch', () => {
    const replacement = browserUpdate({ snapshot: null }, ['pin'])
    expect(() => apply([browserUpdate({ snapshot: null }, [])])).toThrow(
      expect.objectContaining({ code: 'stale_rev' })
    )
    expect(() => apply([replacement])).toThrow(
      expect.objectContaining({ code: 'invalid_argument' })
    )
    const moved: CanvasOp = {
      op: 'update',
      id: 'pin',
      expectedRev: 1,
      patch: {
        pageRef: { ...pageRef, orphaned: true }
      }
    }
    expect(apply([replacement, moved]).items).toMatchObject([
      { snapshot: null },
      { pageRef: { orphaned: true } }
    ])
  })

  it('fences creation against the current snapshot and does not orphan a live pin on delete', () => {
    expect(() => apply([{ ...pinCreate, expectedSnapshot: null }], user, [browser])).toThrow(
      expect.objectContaining({ code: 'stale_rev' })
    )
    expect(() =>
      apply([{ ...pinCreate, item: { ...pinCreate.item, attachedTo: 'other' } }], user, [
        browser,
        { ...browser, id: 'other' }
      ])
    ).toThrow(expect.objectContaining({ code: 'invalid_argument' }))
    const remove = { op: 'delete', id: 'browser', expectedRev: 1 }
    expect(() => apply([remove])).toThrow(expect.objectContaining({ code: 'invalid_argument' }))
    const detached = apply([
      {
        op: 'update',
        id: 'pin',
        expectedRev: 1,
        patch: {
          attachedTo: null,
          pageRef: { ...pageRef, orphaned: true }
        }
      },
      remove
    ])
    expect(
      normalizePersistedCanvasBoards(JSON.parse(JSON.stringify([detached]))).boards[0].items
    ).toMatchObject([
      { attachedTo: null, thread: pin.thread, pageRef: { orphaned: true, originId: 'annotation' } }
    ])
  })

  it('rejects a stale pin even when a changed scroll position produces the same PNG', () => {
    const refreshed = { ...browser, snapshot: { ...snapshot, scrollX: 10, capturedAt: 2 } }
    expect(() => apply([pinCreate], user, [refreshed])).toThrow(
      expect.objectContaining({ code: 'stale_rev' })
    )
  })

  it('refuses duplicate origins and missing snapshot preconditions', () => {
    expect(() => apply([pinCreate])).toThrow(expect.objectContaining({ code: 'stale_rev' }))
    expect(() => apply([{ ...pinCreate, expectedSnapshot: undefined }], user, [browser])).toThrow(
      expect.objectContaining({ code: 'invalid_argument' })
    )
  })

  it('remaps the browser and pin together when duplicating the board', () => {
    let sequence = 0
    const copied = copyCanvasBoard(
      boardWith([browser, pin]),
      'Copy',
      3,
      (prefix) => prefix + ++sequence
    )
    expect(copied.items[1]).toMatchObject({
      attachedTo: 'ci_1',
      pageRef: { itemId: 'ci_1', originId: 'annotation' }
    })
  })
})

it('rejects a browser snapshot staged for a different board without writing either board', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'canvas-browser-assets-'))
  const assets = new CanvasAssetStore(profile)
  const { store } = memoryCanvasStore()
  let sequence = 0
  const service = new CanvasService({
    store: () => store,
    assets,
    readRun: () => null,
    now: () => 1,
    newId: (prefix) => `${prefix}${++sequence}`
  })
  try {
    const first = service.createBoard(user, { name: 'Source' })
    const second = service.createBoard(user, { name: 'Other' })
    const owner = { caller: 'proof', boardId: first.id }
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nD4AAAAASUVORK5CYII=',
      'base64'
    )
    const upload = await assets.start(owner, { name: 'snapshot.png', bytes: png.length })
    await assets.append(owner, upload, 0, png)
    const asset = await assets.commit(owner, upload)
    const op: CanvasOp = {
      op: 'create',
      item: {
        kind: 'browser',
        page: browser.page,
        url: browser.url,
        title: browser.title,
        snapshot: { ...snapshot, assetId: asset.assetId, width: 1, height: 1 }
      }
    }
    await expect(service.apply(user, second.id, [op], owner.caller)).rejects.toMatchObject({
      code: 'not_permitted'
    })
    expect(service.getBoard(first.id)).toEqual(first)
    expect(service.getBoard(second.id)).toEqual(second)
    await expect(service.apply(user, first.id, [op], owner.caller)).resolves.toMatchObject({
      rev: 2,
      upserted: [{ kind: 'browser', snapshot: { width: 1, height: 1 } }]
    })
  } finally {
    await assets.dispose()
    await rm(profile, { recursive: true, force: true })
  }
})
