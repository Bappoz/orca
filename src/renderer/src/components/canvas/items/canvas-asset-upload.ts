import { translate } from '@/i18n/i18n'
import { encodeBase64Bytes } from '@/lib/base64-bytes'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  AGENT_SESSION_ATTACHMENT_CHUNK_BYTES,
  AGENT_SESSION_ATTACHMENT_MAX_BYTES
} from '../../../../../shared/agent-session/agent-session-attachments'
import type { CanvasFileSource } from './FileNodes'

const BOARD_TARGET: { kind: 'local' } = { kind: 'local' }
type AssetSource = Extract<CanvasFileSource, { kind: 'asset' }>

export async function uploadCanvasAsset(
  boardId: string,
  file: File,
  runtimeId: string,
  signal: AbortSignal
): Promise<AssetSource> {
  if (file.size > AGENT_SESSION_ATTACHMENT_MAX_BYTES) {
    throw new Error(translate('canvas.file.tooLarge', 'Files can be up to 50 MiB.'))
  }
  const target = { boardId, expectedRuntimeId: runtimeId }
  const { uploadId } = await callRuntimeRpc<{ uploadId: string }>(
    BOARD_TARGET,
    'canvas.assetUploadStart',
    { ...target, name: file.name || 'image', bytes: file.size },
    { signal }
  )
  const upload = { ...target, uploadId }
  try {
    for (let offset = 0; offset < file.size; offset += AGENT_SESSION_ATTACHMENT_CHUNK_BYTES) {
      signal.throwIfAborted()
      const slice = file.slice(offset, offset + AGENT_SESSION_ATTACHMENT_CHUNK_BYTES)
      const contentBase64 = encodeBase64Bytes(new Uint8Array(await slice.arrayBuffer()))
      await callRuntimeRpc(
        BOARD_TARGET,
        'canvas.assetUploadAppend',
        { ...upload, offset, contentBase64 },
        { signal }
      )
    }
    const receipt = await callRuntimeRpc<AssetSource>(
      BOARD_TARGET,
      'canvas.assetUploadCommit',
      upload,
      { signal }
    )
    signal.throwIfAborted()
    return receipt
  } catch (error) {
    await callRuntimeRpc(BOARD_TARGET, 'canvas.assetUploadAbort', upload).catch(() => undefined)
    throw error
  }
}
