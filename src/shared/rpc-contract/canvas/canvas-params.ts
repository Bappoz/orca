import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  CANVAS_MAX_OPS_PER_APPLY,
  CanvasDefaultWorkspaceSchema,
  CanvasTargetSchema
} from '../../canvas/canvas-model'
import { CanvasOpSchema } from '../../canvas/canvas-ops'
import { requiredString } from '../rpc-param-primitives'

const boardId = lazyZodSchema(() => requiredString('Missing --board'))
/** The writer's terminal handle; the host trusts it only with matching terminal evidence. */
const from = lazyZodSchema(() => z.string().min(1).optional())
const name = lazyZodSchema(() => z.string().max(1_000))

export const CanvasBoardListParams = lazyZodSchema(() => z.object({}).optional())
export const CanvasBoardGetParams = lazyZodSchema(() => z.object({ boardId }))
export const CanvasBoardCreateParams = lazyZodSchema(() =>
  z.object({
    name,
    defaultWorkspace: CanvasDefaultWorkspaceSchema.optional(),
    from
  })
)
export const CanvasBoardRenameParams = lazyZodSchema(() =>
  z.object({
    boardId,
    name,
    expectedRev: z.number().int().positive(),
    from
  })
)
export const CanvasBoardDuplicateParams = lazyZodSchema(() =>
  z.object({ boardId, name: name.optional(), from })
)
export const CanvasBoardDeleteParams = lazyZodSchema(() => z.object({ boardId, from }))
export const CanvasBoardSettingsParams = lazyZodSchema(() =>
  z.object({
    boardId,
    agentsMayEditUserItems: z.boolean().optional(),
    defaultWorkspace: CanvasDefaultWorkspaceSchema.optional(),
    from
  })
)
// A legacy host rejects this discriminator before applying any part of a browser write.
const CanvasBrowserWriteOp = lazyZodSchema(() =>
  z
    .object({ op: z.literal('browser-write'), write: CanvasOpSchema })
    .transform(({ write }) => write)
)

export const CanvasApplyParams = lazyZodSchema(() =>
  z.object({
    boardId,
    expectedRuntimeId: z.string().min(1).max(256).optional(),
    ops: z
      .array(z.union([CanvasOpSchema, CanvasBrowserWriteOp]))
      .min(1)
      .max(CANVAS_MAX_OPS_PER_APPLY),
    from
  })
)
export const CanvasRunAttachParams = lazyZodSchema(() =>
  z.object({
    boardId,
    target: CanvasTargetSchema,
    runId: z.string().min(1),
    from
  })
)
export const CanvasRunDetachParams = lazyZodSchema(() =>
  z.object({ boardId, runId: z.string().min(1), from })
)
export const CanvasSubscribeParams = lazyZodSchema(() => z.object({ boardId }))
export const CanvasUnsubscribeParams = lazyZodSchema(() =>
  z.object({ subscriptionId: z.string().min(1) })
)

export const CanvasFocusParams = lazyZodSchema(() =>
  z.object({ boardId, nodeId: z.string().min(1).optional() })
)
export const CanvasFocusSubscribeParams = lazyZodSchema(() => z.object({}).optional())
