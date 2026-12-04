import { defineMethod, type RpcContext } from '../../core'
import { rpcCallerOperationKey } from '../../callers/rpc-caller-identity'
import { CanvasError } from '../../../canvas/canvas-error'
import { resolveCanvasActor } from '../../../canvas/canvas-actor'
import { canvasItemAssetId } from '../../../canvas/canvas-asset-board-budget'
import { readCanvasFilePreview } from '../../../canvas/canvas-asset-store-preview'
import { readCanvasWorkspaceFile } from '../../../canvas/canvas-workspace-file'
import {
  CanvasAssetReadParams,
  CanvasAssetUploadAppendParams,
  CanvasAssetUploadIdParams,
  CanvasAssetUploadStartParams,
  CanvasWorkspaceFileReadParams
} from '../../../../../shared/rpc-contract/canvas/canvas-asset-params'

export function requireCanvasRuntime(
  context: RpcContext,
  expectedRuntimeId: string | undefined
): void {
  if (expectedRuntimeId !== undefined && expectedRuntimeId !== context.runtime.getRuntimeId()) {
    throw new CanvasError('invalid_argument', 'The Canvas runtime changed.')
  }
}

function requireMediaCaller(context: RpcContext): string {
  if (
    !context.caller ||
    context.clientKind === 'mobile' ||
    resolveCanvasActor(context, undefined).kind !== 'user'
  ) {
    throw new CanvasError('not_permitted', 'Canvas files require a desktop or paired web user.')
  }
  return rpcCallerOperationKey(context.caller)
}

async function upload<T>(
  context: RpcContext,
  params: { boardId: string; expectedRuntimeId?: string },
  operation: (
    canvas: ReturnType<RpcContext['runtime']['getCanvasService']>,
    caller: string
  ) => Promise<T>,
  requireBoard = true
): Promise<T> {
  requireCanvasRuntime(context, params.expectedRuntimeId)
  const caller = requireMediaCaller(context)
  const canvas = context.runtime.getCanvasService()
  if (requireBoard) {
    canvas.getBoard(params.boardId)
  }
  try {
    return await operation(canvas, caller)
  } catch (error) {
    if (error instanceof CanvasError) {
      throw error
    }
    throw new CanvasError('invalid_argument', 'Canvas file upload could not be completed.')
  }
}

export const CANVAS_ASSET_METHODS = [
  defineMethod({
    name: 'canvas.assetUploadStart',
    permission: 'workspace',
    params: CanvasAssetUploadStartParams,
    handler: (params, context) =>
      upload(context, params, async (canvas, caller) => ({
        uploadId: await canvas.assets.start({ caller, boardId: params.boardId }, params)
      }))
  }),
  defineMethod({
    name: 'canvas.assetUploadAppend',
    permission: 'workspace',
    params: CanvasAssetUploadAppendParams,
    handler: (params, context) =>
      upload(context, params, async (canvas, caller) => ({
        receivedBytes: await canvas.assets.append(
          { caller, boardId: params.boardId },
          params.uploadId,
          params.offset,
          Buffer.from(params.contentBase64, 'base64')
        )
      }))
  }),
  defineMethod({
    name: 'canvas.assetUploadCommit',
    permission: 'workspace',
    params: CanvasAssetUploadIdParams,
    handler: (params, context) =>
      upload(context, params, (canvas, caller) =>
        canvas.assets.commit({ caller, boardId: params.boardId }, params.uploadId)
      )
  }),
  defineMethod({
    name: 'canvas.assetUploadAbort',
    permission: 'workspace',
    params: CanvasAssetUploadIdParams,
    handler: (params, context) =>
      upload(
        context,
        params,
        async (canvas, caller) => {
          await canvas.assets.abort({ caller, boardId: params.boardId }, params.uploadId)
          return { aborted: true as const }
        },
        false
      )
  }),
  defineMethod({
    name: 'canvas.assetRead',
    permission: 'workspace',
    params: CanvasAssetReadParams,
    handler: async ({ boardId, itemId, maxEdge }, context) => {
      requireMediaCaller(context)
      const canvas = context.runtime.getCanvasService()
      const item = canvas.getBoard(boardId).items.find(({ id }) => id === itemId)
      const hash = item && canvasItemAssetId(item)
      if (!hash) {
        throw new CanvasError('item_not_found', 'No canvas asset is referenced by this item.')
      }
      try {
        const path = await canvas.assets.findBlob(hash)
        const preview = path
          ? await readCanvasFilePreview(path, maxEdge)
          : { kind: 'missing' as const }
        const current = canvas.getBoard(boardId).items.find(({ id }) => id === itemId)
        if (!current || canvasItemAssetId(current) !== hash) {
          throw new CanvasError('item_not_found', 'The canvas asset reference changed.')
        }
        return preview
      } catch (error) {
        if (error instanceof CanvasError) {
          throw error
        }
        throw new CanvasError('invalid_argument', 'Canvas asset preview is unavailable.')
      }
    }
  }),
  defineMethod({
    name: 'canvas.workspaceFileRead',
    permission: 'workspace',
    params: CanvasWorkspaceFileReadParams,
    handler: ({ worktree, relativePath, maxEdge, ifVersion }, context) => {
      requireMediaCaller(context)
      return readCanvasWorkspaceFile(context.runtime, worktree, relativePath, maxEdge, ifVersion)
    }
  })
]
