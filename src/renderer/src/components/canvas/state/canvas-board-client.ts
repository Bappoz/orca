import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { CanvasBoard, CanvasItem } from '../../../../../shared/canvas/canvas-model'
import type {
  CanvasApplyReceipt,
  CanvasBoardSummary,
  CanvasOp
} from '../../../../../shared/canvas/canvas-ops'

// D1: boards live in the runtime serving this window.
const LOCAL = { kind: 'local' } as const

export async function listBoards(): Promise<CanvasBoardSummary[]> {
  return (await callRuntimeRpc<{ boards: CanvasBoardSummary[] }>(LOCAL, 'canvas.boardList', {}))
    .boards
}

export async function getBoard(boardId: string): Promise<CanvasBoard> {
  return (await callRuntimeRpc<{ board: CanvasBoard }>(LOCAL, 'canvas.boardGet', { boardId })).board
}

export async function createBoard(name: string): Promise<CanvasBoard> {
  return (await callRuntimeRpc<{ board: CanvasBoard }>(LOCAL, 'canvas.boardCreate', { name })).board
}

export async function renameBoard(
  boardId: string,
  name: string,
  expectedRev: number
): Promise<CanvasBoard> {
  const result = await callRuntimeRpc<{ board: CanvasBoard }>(LOCAL, 'canvas.boardRename', {
    boardId,
    name,
    expectedRev
  })
  return result.board
}

export async function duplicateBoard(boardId: string): Promise<CanvasBoard> {
  return (await callRuntimeRpc<{ board: CanvasBoard }>(LOCAL, 'canvas.boardDuplicate', { boardId }))
    .board
}

export async function deleteBoard(boardId: string): Promise<void> {
  await callRuntimeRpc(LOCAL, 'canvas.boardDelete', { boardId })
}

function isBrowserWrite(op: CanvasOp, items?: readonly CanvasItem[]): boolean {
  if (op.op === 'create') {
    return (
      op.item.kind === 'browser' ||
      (op.item.kind === 'comment' && op.item.pageRef !== undefined) ||
      op.expectedSnapshot !== undefined ||
      op.expectedAbsentPage !== undefined
    )
  }
  if (op.op === 'update') {
    const { patch } = op
    if (
      op.expectedPins !== undefined ||
      patch.pageRef !== undefined ||
      patch.page !== undefined ||
      patch.snapshot !== undefined ||
      patch.url !== undefined
    ) {
      return true
    }
  }
  return (
    'id' in op &&
    (items?.some(
      (item) =>
        item.id === op.id &&
        (item.kind === 'browser' || (item.kind === 'comment' && !!item.pageRef))
    ) ??
      false)
  )
}

function dispatchOps(
  boardId: string,
  ops: CanvasOp[],
  items?: readonly CanvasItem[],
  expectedRuntimeId?: string,
  signal?: AbortSignal
): Promise<CanvasApplyReceipt> {
  // W2 must reject the whole batch before it can strip browser-specific fields.
  const wire = ops.some((op) => isBrowserWrite(op, items))
    ? ops.map((write) => ({ op: 'browser-write', write }))
    : ops
  const params = { boardId, ops: wire, ...(expectedRuntimeId ? { expectedRuntimeId } : {}) }
  return signal
    ? callRuntimeRpc<CanvasApplyReceipt>(LOCAL, 'canvas.apply', params, { signal })
    : callRuntimeRpc<CanvasApplyReceipt>(LOCAL, 'canvas.apply', params)
}

export function applyOps(boardId: string, ops: CanvasOp[]): Promise<CanvasApplyReceipt> {
  return dispatchOps(boardId, ops)
}

export function applyOpsWithBoardItems(
  boardId: string,
  ops: CanvasOp[],
  items: readonly CanvasItem[]
): Promise<CanvasApplyReceipt> {
  return dispatchOps(boardId, ops, items)
}

export function applyOpsOnRuntime(
  boardId: string,
  ops: CanvasOp[],
  expectedRuntimeId: string,
  items?: readonly CanvasItem[],
  signal?: AbortSignal
): Promise<CanvasApplyReceipt> {
  return dispatchOps(boardId, ops, items, expectedRuntimeId, signal)
}

export async function setBoardSettings(
  boardId: string,
  patch: {
    defaultWorkspace?: CanvasBoard['defaultWorkspace']
    agentsMayEditUserItems?: boolean
  }
): Promise<CanvasBoard> {
  return (
    await callRuntimeRpc<{ board: CanvasBoard }>(LOCAL, 'canvas.boardSettings', {
      boardId,
      ...patch
    })
  ).board
}

export async function attachRun(boardId: string, runId: string): Promise<CanvasBoard> {
  return (
    await callRuntimeRpc<{ board: CanvasBoard }>(LOCAL, 'canvas.runAttach', {
      boardId,
      target: LOCAL,
      runId
    })
  ).board
}

export async function detachRun(boardId: string, runId: string): Promise<CanvasBoard> {
  return (
    await callRuntimeRpc<{ board: CanvasBoard }>(LOCAL, 'canvas.runDetach', {
      boardId,
      runId
    })
  ).board
}

export type CanvasRunSummary = { id: string; objective: string; updated_at: string }

export async function listLocalRuns(): Promise<CanvasRunSummary[]> {
  return (
    await callRuntimeRpc<{ runs: CanvasRunSummary[] }>(
      LOCAL,
      'orchestration.runList',
      {},
      { suppressFeatureInteraction: true }
    )
  ).runs
}
