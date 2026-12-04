import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'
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

export async function applyOps(boardId: string, ops: CanvasOp[]): Promise<CanvasApplyReceipt> {
  return callRuntimeRpc<CanvasApplyReceipt>(LOCAL, 'canvas.apply', { boardId, ops })
}

export async function applyOpsOnRuntime(
  boardId: string,
  ops: CanvasOp[],
  expectedRuntimeId: string
): Promise<CanvasApplyReceipt> {
  return callRuntimeRpc<CanvasApplyReceipt>(LOCAL, 'canvas.apply', {
    boardId,
    ops,
    expectedRuntimeId
  })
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
