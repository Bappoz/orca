import { z } from 'zod'
import {
  AGENT_SESSION_ATTACHMENT_CHUNK_BASE64_CHARS,
  AGENT_SESSION_ATTACHMENT_MAX_BYTES
} from '../../agent-session/agent-session-attachments'
import { CANVAS_FILE_PREVIEW_MAX_EDGE } from '../../canvas/canvas-file-media'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { isValidBase64 } from '../clipboard/clipboard-params'

const identifier = lazyZodSchema(() => z.string().min(1).max(4096))
const runtimeId = lazyZodSchema(() => z.string().min(1).max(256).optional())
const previewEdge = lazyZodSchema(() =>
  z.number().int().min(0).max(CANVAS_FILE_PREVIEW_MAX_EDGE).default(CANVAS_FILE_PREVIEW_MAX_EDGE)
)

export const CanvasAssetUploadStartParams = lazyZodSchema(() =>
  z.strictObject({
    boardId: identifier,
    expectedRuntimeId: runtimeId,
    name: z.string().min(1).max(1024),
    bytes: z.number().int().nonnegative().max(AGENT_SESSION_ATTACHMENT_MAX_BYTES),
    assetId: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional()
  })
)

export const CanvasAssetUploadIdParams = lazyZodSchema(() =>
  z.strictObject({ boardId: identifier, expectedRuntimeId: runtimeId, uploadId: z.uuid() })
)

export const CanvasAssetUploadAppendParams = lazyZodSchema(() =>
  CanvasAssetUploadIdParams.extend({
    offset: z.number().int().nonnegative().max(AGENT_SESSION_ATTACHMENT_MAX_BYTES),
    contentBase64: z.string().max(AGENT_SESSION_ATTACHMENT_CHUNK_BASE64_CHARS).refine(isValidBase64)
  })
)

export const CanvasAssetReadParams = lazyZodSchema(() =>
  z.strictObject({ boardId: identifier, itemId: identifier, maxEdge: previewEdge })
)

export const CanvasWorkspaceFileReadParams = lazyZodSchema(() =>
  z.strictObject({
    worktree: identifier,
    relativePath: identifier,
    maxEdge: previewEdge,
    ifVersion: z.string().min(1).max(256).optional()
  })
)
