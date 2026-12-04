import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { ORCHESTRATION_PERSON_APPROVALS_CLIENT_CAPABILITY } from '../../../../../shared/orchestration/orchestration-runtime-capabilities'
import { memoryCanvasStore } from '../../../canvas/canvas.test-fixture'
import { OrcaRuntimeService } from '../../../orca-runtime'
import { RpcDispatcher } from '../../dispatcher'
import { CANVAS_METHODS } from './canvas-methods'

it('cannot use a different caller or board to attach an upload, or read it without an active reference', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'canvas-rpc-assets-'))
  const { store } = memoryCanvasStore()
  store.getProfileStorageDirectory = () => profile
  const runtime = new OrcaRuntimeService(store)
  const canvas = runtime.getCanvasService()
  const user = { kind: 'user' } as const
  const first = canvas.createBoard(user, { name: 'First' })
  const second = canvas.createBoard(user, { name: 'Second' })
  const dispatcher = new RpcDispatcher({ runtime, methods: CANVAS_METHODS })
  let seq = 0
  const call = (method: string, params: unknown, peer?: string) =>
    dispatcher.dispatch(
      { id: String(++seq), authToken: 'test', method, params },
      peer
        ? {
            caller: { kind: 'paired-device', deviceId: peer },
            clientCapabilities: [ORCHESTRATION_PERSON_APPROVALS_CLIENT_CAPABILITY]
          }
        : { caller: { kind: 'desktop' } }
    )
  try {
    const upload = {
      boardId: first.id,
      uploadId: await canvas.assets.start(
        { caller: 'trusted-local:desktop', boardId: first.id },
        {
          name: 'proof.txt',
          bytes: 5
        }
      )
    }
    const chunk = { ...upload, offset: 0, contentBase64: 'aGVsbG8=' }
    expect(await call('canvas.assetUploadAppend', chunk, 'other-device')).toMatchObject({
      ok: false
    })
    expect(await call('canvas.assetUploadAppend', { ...chunk, boardId: second.id })).toMatchObject({
      ok: false
    })
    expect(await call('canvas.assetUploadAppend', chunk)).toMatchObject({ ok: true })
    expect(await call('canvas.assetUploadCommit', upload)).toMatchObject({
      ok: true,
      result: { assetId: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824' }
    })
    const source = {
      kind: 'asset',
      assetId: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
      bytes: 5,
      name: 'proof.txt',
      mime: 'text/plain'
    }
    const apply = { boardId: first.id, ops: [{ op: 'create', item: { kind: 'file', source } }] }
    expect(await call('canvas.apply', apply, 'other-device')).toMatchObject({
      ok: false,
      error: { code: 'not_permitted' }
    })
    expect(await call('canvas.apply', { ...apply, boardId: second.id })).toMatchObject({
      ok: false,
      error: { code: 'not_permitted' }
    })
    expect(await call('canvas.apply', apply)).toMatchObject({ ok: true })
    const [item] = canvas.getBoard(first.id).items
    expect(await call('canvas.assetRead', { boardId: second.id, itemId: item.id })).toMatchObject({
      ok: false,
      error: { code: 'item_not_found' }
    })
    expect(await call('canvas.assetRead', { boardId: first.id, itemId: item.id })).toMatchObject({
      ok: true,
      result: { kind: 'text', text: 'hello', bytes: 5 }
    })
    await canvas.apply(user, first.id, [{ op: 'delete', id: item.id, expectedRev: item.rev }])
    expect(await call('canvas.assetRead', { boardId: first.id, itemId: item.id })).toMatchObject({
      ok: false,
      error: { code: 'item_not_found' }
    })
    expect(await call('canvas.apply', apply)).toMatchObject({ ok: true })
  } finally {
    await runtime.closeCanvasAssets()
    rmSync(profile, { recursive: true, force: true })
  }
})
