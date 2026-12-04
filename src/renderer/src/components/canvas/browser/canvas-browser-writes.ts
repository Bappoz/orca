import { translate } from '@/i18n/i18n'
import { callRuntimeRpc, callRuntimeRpcResponse } from '@/runtime/rpc/calls/runtime-rpc-call'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { useCanvasStore } from '../state/canvas-store'
import { uploadCanvasAsset } from '../items/canvas-asset-upload'
import { applyUserOps } from '../undo/apply-user-ops'
import {
  CANVAS_MAX_OPS_PER_APPLY,
  type CanvasBoard,
  type CanvasBrowserItem,
  type CanvasPageRef
} from '../../../../../shared/canvas/canvas-model'
import type { CanvasApplyReceipt, CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import {
  canvasBrowserPins,
  sameCanvasBrowserPage
} from '../../../../../shared/canvas/canvas-browser-source'
import { reanchorCanvasPageRef } from '../../../../../shared/canvas/canvas-annotation-mapping'
import { captureCanvasSnapshot, type CapturedSnapshot } from './canvas-snapshot-capture'

const LOCAL: { kind: 'local' } = { kind: 'local' }

export async function readBrowserBoard(boardId: string, signal?: AbortSignal) {
  const response = await callRuntimeRpcResponse<{ board: CanvasBoard }>(
    LOCAL,
    'canvas.boardGet',
    { boardId },
    { signal }
  )
  return { board: response.result.board, runtimeId: response._meta.runtimeId }
}

export async function writeBrowserOps(
  boardId: string,
  runtimeId: string,
  ops: CanvasOp[],
  signal: AbortSignal
) {
  signal.throwIfAborted()
  return callRuntimeRpc<CanvasApplyReceipt>(
    LOCAL,
    'canvas.apply',
    {
      boardId,
      expectedRuntimeId: runtimeId,
      ops: ops.map((write) => ({ op: 'browser-write', write }))
    },
    { signal }
  )
}

export function isBrowserConflict(error: unknown): boolean {
  return error instanceof RuntimeRpcCallError && error.code === 'stale_rev'
}

export async function uploadBrowserSnapshot(
  boardId: string,
  runtimeId: string,
  capture: CapturedSnapshot,
  signal: AbortSignal
) {
  const { assetId } = await uploadCanvasAsset(boardId, capture.file, runtimeId, signal)
  return { ...capture.image, assetId }
}

export async function refreshCanvasSnapshot(
  boardId: string,
  item: CanvasBrowserItem,
  signal: AbortSignal
): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { board, runtimeId } = await readBrowserBoard(boardId, signal)
    const current = board.items.find((entry) => entry.id === item.id)
    if (current?.kind !== 'browser' || !sameCanvasBrowserPage(current.page, item.page)) {
      throw new Error(
        translate('canvas.browser.pageRelinked', 'The browser item was removed or relinked.')
      )
    }
    const pins = canvasBrowserPins(board.items, item.id)
    if (pins.length >= CANVAS_MAX_OPS_PER_APPLY) {
      throw new Error(
        translate(
          'canvas.browser.tooManyPins',
          'A snapshot supports refreshing up to 199 pins at once.'
        )
      )
    }
    const capture = await captureCanvasSnapshot(
      current.page,
      pins.map((pin) => pin.pageRef.selector),
      signal
    )
    const snapshot = await uploadBrowserSnapshot(boardId, runtimeId, capture, signal)
    const ops: CanvasOp[] = [
      {
        op: 'update',
        id: current.id,
        expectedRev: current.rev,
        expectedPins: pins.map((pin) => pin.id),
        patch: { snapshot, url: capture.url, title: capture.title }
      }
    ]
    for (const pin of pins) {
      ops.push({
        op: 'update',
        id: pin.id,
        expectedRev: pin.rev,
        patch: {
          pageRef: reanchorCanvasPageRef(pin.pageRef, snapshot, capture.match(pin.pageRef.selector))
        }
      })
    }
    try {
      await writeBrowserOps(boardId, runtimeId, ops, signal)
      return
    } catch (error) {
      if (attempt || !isBrowserConflict(error)) {
        throw error
      }
    }
  }
}

export async function addBrowserCard(
  boardId: string,
  page: CanvasBrowserItem['page'],
  point: { x: number; y: number },
  signal: AbortSignal
): Promise<void> {
  const { runtimeId } = await readBrowserBoard(boardId, signal)
  const capture = await captureCanvasSnapshot(page, [], signal)
  const snapshot = await uploadBrowserSnapshot(boardId, runtimeId, capture, signal)
  await applyUserOps(
    boardId,
    [
      {
        op: 'create',
        item: { kind: 'browser', page, snapshot, url: capture.url, title: capture.title, ...point }
      }
    ],
    { runtimeId, signal }
  )
}

export async function addBrowserPin(
  boardId: string,
  browser: CanvasBrowserItem,
  ref: CanvasPageRef,
  body: string
): Promise<void> {
  const { board, runtimeId } = await readBrowserBoard(boardId)
  const current = board.items.find((entry) => entry.id === browser.id)
  if (
    current?.kind !== 'browser' ||
    !current.snapshot ||
    current.snapshot.assetId !== browser.snapshot?.assetId ||
    current.snapshot.capturedAt !== browser.snapshot.capturedAt
  ) {
    throw new Error(
      translate('canvas.browser.pinSnapshotChanged', 'The snapshot changed. Mark the area again.')
    )
  }
  const receipt = await writeBrowserOps(
    boardId,
    runtimeId,
    [
      {
        op: 'create',
        expectedSnapshot: current.snapshot.assetId,
        item: { kind: 'comment', attachedTo: browser.id, pageRef: ref, body }
      }
    ],
    new AbortController().signal
  )
  const created = receipt.upserted.find((item) => item.kind === 'comment')
  if (created) {
    await useCanvasStore.getState().refreshBoardSnapshot(boardId, receipt.rev)
  }
}
