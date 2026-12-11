import { CANVAS_ASSET_METHODS, requireCanvasRuntime } from './canvas-asset-methods'
import { rpcCallerOperationKey } from '../../callers/rpc-caller-identity'
import { defineMethod, defineStreamingMethod } from '../../core'
import { resolveCanvasActor } from '../../../canvas/canvas-actor'
import { streamUntilClosed } from '../orchestration/stream-until-closed'
import type { CanvasBoardFrame, CanvasFocusFrame } from '../../../../../shared/canvas/canvas-ops'
import {
  CanvasApplyParams,
  CanvasBoardCreateParams,
  CanvasBoardDeleteParams,
  CanvasBoardDuplicateParams,
  CanvasBoardGetParams,
  CanvasBoardListParams,
  CanvasBoardRenameParams,
  CanvasBoardSettingsParams,
  CanvasFocusParams,
  CanvasFocusSubscribeParams,
  CanvasRunAttachParams,
  CanvasRunDetachParams,
  CanvasSubscribeParams,
  CanvasUnsubscribeParams
} from '../../../../../shared/rpc-contract/canvas/canvas-params'

/** Boards of the runtime serving the call (D1). Writes are stamped with the caller's author (D2). */
export const CANVAS_METHODS = [
  ...CANVAS_ASSET_METHODS,
  defineMethod({
    name: 'canvas.boardList',
    permission: 'workspace',
    params: CanvasBoardListParams,
    handler: (_params, { runtime }) => ({ boards: runtime.getCanvasService().listBoards() })
  }),
  defineMethod({
    name: 'canvas.boardGet',
    permission: 'workspace',
    params: CanvasBoardGetParams,
    handler: ({ boardId }, { runtime }) => ({
      board: runtime.getCanvasService().getBoard(boardId)
    })
  }),
  defineMethod({
    name: 'canvas.boardCreate',
    permission: 'workspace',
    params: CanvasBoardCreateParams,
    handler: ({ from, ...input }, context) => ({
      board: context.runtime
        .getCanvasService()
        .createBoard(resolveCanvasActor(context, from), input)
    })
  }),
  defineMethod({
    name: 'canvas.boardRename',
    permission: 'workspace',
    params: CanvasBoardRenameParams,
    handler: ({ boardId, name, expectedRev, from }, context) => ({
      board: context.runtime
        .getCanvasService()
        .renameBoard(resolveCanvasActor(context, from), boardId, name, expectedRev)
    })
  }),
  defineMethod({
    name: 'canvas.boardDuplicate',
    permission: 'workspace',
    params: CanvasBoardDuplicateParams,
    handler: async ({ boardId, name, from }, context) => ({
      board: await context.runtime
        .getCanvasService()
        .duplicateBoard(resolveCanvasActor(context, from), boardId, name)
    })
  }),
  defineMethod({
    name: 'canvas.boardDelete',
    permission: 'workspace',
    params: CanvasBoardDeleteParams,
    handler: ({ boardId, from }, context) => {
      context.runtime.getCanvasService().deleteBoard(resolveCanvasActor(context, from), boardId)
      return { deleted: true as const }
    }
  }),
  defineMethod({
    name: 'canvas.boardSettings',
    permission: 'workspace',
    params: CanvasBoardSettingsParams,
    handler: ({ boardId, from, ...patch }, context) => ({
      board: context.runtime
        .getCanvasService()
        .updateBoardSettings(resolveCanvasActor(context, from), boardId, patch)
    })
  }),
  defineMethod({
    name: 'canvas.apply',
    permission: 'workspace',
    params: CanvasApplyParams,
    handler: ({ boardId, ops, from, expectedRuntimeId }, context) => {
      requireCanvasRuntime(context, expectedRuntimeId)
      return context.runtime
        .getCanvasService()
        .apply(
          resolveCanvasActor(context, from),
          boardId,
          ops,
          context.caller && rpcCallerOperationKey(context.caller)
        )
    }
  }),
  defineMethod({
    name: 'canvas.runAttach',
    permission: 'workspace',
    params: CanvasRunAttachParams,
    handler: ({ boardId, target, runId, from }, context) => ({
      board: context.runtime
        .getCanvasService()
        .attachRun(resolveCanvasActor(context, from), boardId, { target, runId })
    })
  }),
  defineMethod({
    name: 'canvas.runDetach',
    permission: 'workspace',
    params: CanvasRunDetachParams,
    handler: ({ boardId, runId, from }, context) => ({
      board: context.runtime
        .getCanvasService()
        .detachRun(resolveCanvasActor(context, from), boardId, runId)
    })
  }),
  defineStreamingMethod({
    name: 'canvas.subscribe',
    permission: 'workspace',
    params: CanvasSubscribeParams,
    handler: ({ boardId }, context, emit) => {
      const send = (frame: CanvasBoardFrame) => emit(frame)
      // A missing board refuses here, before the stream opens.
      context.runtime.getCanvasService().getBoard(boardId)
      return streamUntilClosed(
        'canvas-board',
        context,
        () => send({ type: 'end' }),
        (endStream) =>
          context.runtime.getCanvasService().subscribe(boardId, (frame) => {
            send(frame)
            // A deleted board never streams again; free the stream even if the client never unsubscribes.
            if (frame.type === 'deleted') {
              endStream()
            }
          })
      )
    }
  }),
  defineMethod({
    name: 'canvas.focus',
    permission: 'workspace',
    params: CanvasFocusParams,
    handler: ({ boardId, nodeId }, context) => {
      const canvas = context.runtime.getCanvasService()
      // A missing board refuses before any window moves.
      canvas.getBoard(boardId)
      return { delivered: canvas.focus.request({ boardId, nodeId: nodeId ?? null }) }
    }
  }),
  defineStreamingMethod({
    name: 'canvas.focusSubscribe',
    permission: 'workspace',
    params: CanvasFocusSubscribeParams,
    handler: (_params, context, emit) => {
      const send = (frame: CanvasFocusFrame) => emit(frame)
      return streamUntilClosed(
        'canvas-focus',
        context,
        () => send({ type: 'end' }),
        () =>
          context.runtime
            .getCanvasService()
            .focus.subscribe((request) => send({ type: 'focus', request }))
      )
    }
  }),
  defineMethod({
    name: 'canvas.unsubscribe',
    permission: 'workspace',
    params: CanvasUnsubscribeParams,
    handler: ({ subscriptionId }, { runtime, connectionId }) => {
      runtime.releaseSubscriptionByRequest(connectionId, subscriptionId)
      return { unsubscribed: true as const }
    }
  })
]
