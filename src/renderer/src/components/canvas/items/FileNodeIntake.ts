import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react'
import { useReactFlow, type XYPosition } from '@xyflow/react'
import { translate } from '@/i18n/i18n'
import { encodeBase64Bytes } from '@/lib/base64-bytes'
import {
  getWorkspaceFileDragRejectionMessage,
  hasWorkspaceFileDragType,
  readWorkspaceFileDragPaths,
  readWorkspaceFileDragSource
} from '@/lib/files/drop/workspace-file-drag'
import { basename } from '@/lib/path'
import { isEditableTarget } from '@/lib/text-input/focus/editable-target'
import { callRuntimeRpc, callRuntimeRpcResponse } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useAppStore } from '@/store'
import { selectWorkspaceByHostTarget } from '@/store/workspaces/selection/workspace-host-target'
import {
  AGENT_SESSION_ATTACHMENT_CHUNK_BYTES,
  AGENT_SESSION_ATTACHMENT_MAX_BYTES
} from '../../../../../shared/agent-session/agent-session-attachments'
import type { CanvasBoard, CanvasTarget } from '../../../../../shared/canvas/canvas-model'
import type { CanvasFilePreview } from '../../../../../shared/canvas/canvas-file-media'
import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { relativePathInsideRoot } from '../../../../../shared/file-access/cross-platform-path'
import { hostWorktreeTarget } from '../../../../../shared/worktree/host-qualified-identity'
import { applyUserOps } from '../undo/apply-user-ops'
import { reportCanvasFailure, useCanvasStore } from '../state/canvas-store'
import { canvasCenterPoint } from '../toolbar/use-canvas-shortcuts'
import { containingFrameId } from '../whiteboard/frame-membership'
import { canvasFileName, type WorkspaceFileSource } from './FileNodePreview'
import type { CanvasFileSource } from './FileNodes'

const BOARD_TARGET = { kind: 'local' } as const
type TransferFile = File | WorkspaceFileSource
type AssetSource = Extract<CanvasFileSource, { kind: 'asset' }>

function workspaceFiles(transfer: DataTransfer): WorkspaceFileSource[] {
  const stamp = readWorkspaceFileDragSource(transfer)
  const host = stamp && parseExecutionHostId(stamp.executionHostId)
  if (!stamp || !host) {
    throw new Error(translate('canvas.file.unavailable', 'File unavailable'))
  }
  const workspace = selectWorkspaceByHostTarget(
    useAppStore.getState(),
    hostWorktreeTarget({ id: stamp.workspaceId, hostId: stamp.executionHostId })
  )
  if (!workspace) {
    throw new Error(translate('canvas.file.unavailable', 'File unavailable'))
  }
  const paths = readWorkspaceFileDragPaths(transfer)
  if (paths.status === 'rejected') {
    throw new Error(getWorkspaceFileDragRejectionMessage(paths.reason))
  }
  const environmentId =
    stamp.runtimeEnvironmentId ?? (host.kind === 'runtime' ? host.environmentId : undefined)
  const target: CanvasTarget = environmentId ? { kind: 'environment', environmentId } : BOARD_TARGET
  return paths.paths.map((absolute) => ({
    kind: 'worktree',
    target,
    worktreeId: workspace.id,
    // Preserve per-file errors in mixed drops.
    path: relativePathInsideRoot(workspace.path, absolute) || ''
  }))
}

async function uploadFile(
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

async function validateWorkspaceFile(
  file: WorkspaceFileSource,
  signal: AbortSignal
): Promise<WorkspaceFileSource> {
  if (!file.path) {
    throw new Error(translate('canvas.file.unavailable', 'File unavailable'))
  }
  const preview = await callRuntimeRpc<CanvasFilePreview>(
    file.target,
    'canvas.workspaceFileRead',
    { worktree: `id:${file.worktreeId}`, relativePath: file.path, maxEdge: 0 },
    { signal }
  )
  if (preview.kind === 'missing') {
    throw new Error(translate('canvas.file.missing', 'File missing'))
  }
  return file
}

function intakeAllowed(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    !isEditableTarget(target) &&
    !target.closest('.monaco-editor, .xterm, [data-terminal-pane], [data-native-chat-root]')
  )
}

function transferIsFile(transfer: DataTransfer): boolean {
  return transfer.types.includes('Files') || hasWorkspaceFileDragType(transfer)
}

export function useFileNodeIntake(boardId: string, root: RefObject<HTMLElement | null>) {
  const flow = useReactFlow()
  const input = useRef<HTMLInputElement>(null)
  const inFlight = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)

  const ingest = async (files: readonly TransferFile[], point: XYPosition): Promise<void> => {
    if (
      files.length === 0 ||
      inFlight.current ||
      useCanvasStore.getState().activeBoardId !== boardId
    ) {
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    inFlight.current = controller
    setBusy(true)
    try {
      const {
        _meta: { runtimeId },
        result: { board }
      } = await callRuntimeRpcResponse<{ board: CanvasBoard }>(
        BOARD_TARGET,
        'canvas.boardGet',
        { boardId },
        { signal }
      )
      signal.throwIfAborted()
      const state = useCanvasStore.getState()
      if (state.activeBoardId !== boardId) {
        return
      }
      state.applyFrame(boardId, { type: 'snapshot', board })
      for (const [index, file] of files.entries()) {
        if (signal.aborted || useCanvasStore.getState().activeBoardId !== boardId) {
          break
        }
        try {
          const source =
            file instanceof File
              ? await uploadFile(boardId, file, runtimeId, signal)
              : await validateWorkspaceFile(file, signal)
          signal.throwIfAborted()
          const store = useCanvasStore.getState()
          if (store.activeBoardId !== boardId) {
            break
          }
          const x = Math.round(point.x + index * 24)
          const y = Math.round(point.y + index * 24)
          const frameId = containingFrameId(store.boardsById[boardId]?.items ?? [], { x, y })
          await applyUserOps(
            boardId,
            [{ op: 'create', item: { kind: 'file', source, x, y, frameId } }],
            {
              runtimeId,
              signal
            }
          )
        } catch (error) {
          if (!signal.aborted) {
            const name = file instanceof File ? basename(file.name) : canvasFileName(file)
            reportCanvasFailure(
              error,
              translate('canvas.file.addFailed', 'Could not add {{name}}.', { name })
            )
          }
        }
      }
    } catch (error) {
      if (!signal.aborted) {
        reportCanvasFailure(error, translate('canvas.file.addFilesFailed', 'Could not add files.'))
      }
    } finally {
      if (inFlight.current === controller) {
        inFlight.current = null
        setBusy(false)
      }
    }
  }

  const drop = useEffectEvent((event: DragEvent) => {
    const transfer = event.dataTransfer
    if (!transfer || !transferIsFile(transfer) || !intakeAllowed(event.target)) {
      return
    }
    event.preventDefault()
    try {
      const files = hasWorkspaceFileDragType(transfer)
        ? workspaceFiles(transfer)
        : Array.from(transfer.files)
      void ingest(files, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }))
    } catch (error) {
      reportCanvasFailure(error, translate('canvas.file.addFilesFailed', 'Could not add files.'))
    }
  })

  const paste = useEffectEvent((event: ClipboardEvent) => {
    if (event.defaultPrevented || !intakeAllowed(event.target) || !root.current) {
      return
    }
    const imageFiles = Array.from(event.clipboardData?.items ?? []).flatMap((item) => {
      const file = item.kind === 'file' && item.type.startsWith('image/') ? item.getAsFile() : null
      return file ? [file] : []
    })
    if (imageFiles.length > 0) {
      event.preventDefault()
      void ingest(imageFiles, canvasCenterPoint(root.current, flow))
    }
  })

  useEffect(() => {
    const element = root.current
    const scope = new AbortController()
    const options = { signal: scope.signal }
    element?.addEventListener('drop', drop, options)
    element?.addEventListener('paste', paste, options)
    element?.addEventListener(
      'dragover',
      (event) => {
        if (
          event.dataTransfer &&
          transferIsFile(event.dataTransfer) &&
          intakeAllowed(event.target)
        ) {
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
        }
      },
      options
    )
    return () => {
      scope.abort()
      inFlight.current?.abort()
    }
  }, [boardId, root])

  return {
    input,
    busy,
    choose: () => input.current?.click(),
    cancel: () => inFlight.current?.abort(),
    onFiles: (files: FileList | null) => {
      if (files && root.current) {
        void ingest(Array.from(files), canvasCenterPoint(root.current, flow))
      }
    }
  }
}
