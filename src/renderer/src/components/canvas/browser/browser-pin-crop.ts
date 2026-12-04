import { useAppStore } from '@/store'
import { callRuntimeRpc, callRuntimeRpcResponse } from '@/runtime/rpc/calls/runtime-rpc-call'
import { captureRuntimeEnvironmentRequestRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { structuredAgentSessionTargetForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { hostRouteForAuthority } from '@/runtime/rpc/targets/runtime-client-target'
import { resolveOwnerOrLocal } from '@/lib/workspace/ownership/worktree-runtime-owner'
import type { RunningAgentSendTarget } from '@/lib/agent-session/messaging/running-agent-targets'
import {
  agentSessionAttachmentAppends,
  agentSessionAttachmentUploadDestination,
  base64DecodedByteLength,
  type AgentSessionAttachmentUploadCommitResult
} from '../../../../../shared/agent-session/agent-session-attachments'
import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type {
  CanvasBrowserSnapshot,
  CanvasPageRef
} from '../../../../../shared/canvas/canvas-model'
import type { CanvasFilePreview } from '../../../../../shared/canvas/canvas-file-media'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

const LOCAL: { kind: 'local' } = { kind: 'local' }
const MIN_CROP_PIXELS = 8
// Base64 plus sealing overhead must fit a single paired request.
const MAX_TERMINAL_CROP_BYTES = 512 * 1024

export async function readBrowserThumbnail(
  boardId: string,
  itemId: string
): Promise<HTMLImageElement | null> {
  const reply = await callRuntimeRpc<CanvasFilePreview>(LOCAL, 'canvas.assetRead', {
    boardId,
    itemId
  })
  if (reply.kind !== 'image') {
    return null
  }
  const image = new Image()
  image.src = `data:image/png;base64,${reply.contentBase64}`
  await image.decode()
  return image
}

export function cropBrowserPin(
  thumb: HTMLImageElement,
  snapshot: CanvasBrowserSnapshot,
  ref: CanvasPageRef
): string | null {
  if (ref.orphaned) {
    return null
  }
  const { x, y, w, h } = ref.rect
  const scale = thumb.naturalWidth / snapshot.width
  const left = Math.max(0, Math.floor(x * scale))
  const top = Math.max(0, Math.floor(y * scale))
  const width = Math.min(thumb.naturalWidth, Math.ceil((x + w) * scale)) - left
  const height = Math.min(thumb.naturalHeight, Math.ceil((y + h) * scale)) - top
  if (width < MIN_CROP_PIXELS || height < MIN_CROP_PIXELS) {
    return null
  }
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) {
    return null
  }
  context.drawImage(thumb, left, top, width, height, 0, 0, width, height)
  return canvas.toDataURL('image/png').split(',', 2)[1] ?? null
}

async function pinnedAttachmentRpc(target: RuntimeClientTarget) {
  const expectedEnvironmentPairingRevision =
    target.kind === 'environment'
      ? captureRuntimeEnvironmentRequestRevision(target.environmentId)
      : undefined
  const options = { expectedEnvironmentPairingRevision }
  const { _meta } = await callRuntimeRpcResponse(target, 'status.get', undefined, options)
  return <T>(method: string, params: unknown): Promise<T> =>
    callRuntimeRpc<T>(target, method, params, {
      ...options,
      expectedEnvironmentRuntimeId: _meta.runtimeId
    })
}

export async function uploadBrowserPinCrop(
  worktreeId: string,
  destination: RunningAgentSendTarget,
  contentBase64: string
): Promise<string | null> {
  const state = useAppStore.getState()
  if (destination.kind === 'terminal') {
    const owner = resolveOwnerOrLocal(state, { workspaceId: worktreeId })
    if (
      owner.kind !== 'resolved' ||
      base64DecodedByteLength(contentBase64) > MAX_TERMINAL_CROP_BYTES
    ) {
      return null
    }
    const route = hostRouteForAuthority(owner.owner)
    const authority = parseExecutionHostId(route.at)
    const rpc = await pinnedAttachmentRpc(route.target)
    return rpc<string>('clipboard.saveImageAsTempFile', {
      contentBase64,
      ...(authority?.kind === 'ssh' ? { connectionId: authority.targetId } : {})
    })
  }
  const tab = state.unifiedTabsByWorktree[worktreeId]?.find(
    (entry) => entry.contentType === 'agent-session' && entry.entityId === destination.sessionId
  )
  const target = tab ? structuredAgentSessionTargetForTab(state, tab) : null
  if (!target) {
    return null
  }
  const rpc = await pinnedAttachmentRpc(target)
  const { uploadId } = await rpc<{ uploadId: string }>('agentSessionAttachment.uploadStart', {
    ...agentSessionAttachmentUploadDestination(destination.sessionId),
    name: 'canvas-pin.png',
    byteLength: base64DecodedByteLength(contentBase64)
  })
  try {
    for (const chunk of agentSessionAttachmentAppends(contentBase64)) {
      await rpc('agentSessionAttachment.uploadAppend', { uploadId, ...chunk })
    }
    return (
      await rpc<AgentSessionAttachmentUploadCommitResult>('agentSessionAttachment.uploadCommit', {
        uploadId
      })
    ).path
  } catch (error) {
    await rpc('agentSessionAttachment.uploadAbort', { uploadId }).catch(() => undefined)
    throw error
  }
}
