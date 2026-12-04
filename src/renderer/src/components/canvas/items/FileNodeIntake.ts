import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react'
import { useReactFlow, type XYPosition } from '@xyflow/react'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { toast } from 'sonner'
import { encodeBase64Bytes } from '@/lib/base64-bytes'
import { hasWorkspaceFileDragType } from '@/lib/files/drop/workspace-file-drag'
import { basename } from '@/lib/path'
import { isEditableTarget } from '@/lib/text-input/focus/editable-target'
import { callRuntimeRpc, callRuntimeRpcResponse } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  AGENT_SESSION_ATTACHMENT_CHUNK_BYTES,
  AGENT_SESSION_ATTACHMENT_MAX_BYTES
} from '../../../../../shared/agent-session/agent-session-attachments'
import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'
import type { CanvasFilePreview } from '../../../../../shared/canvas/canvas-file-media'
import { applyUserOps } from '../undo/apply-user-ops'
import { reportCanvasFailure, useCanvasStore } from '../state/canvas-store'
import { canvasCenterPoint } from '../toolbar/use-canvas-shortcuts'
import { containingFrameId } from '../whiteboard/frame-membership'
import { canvasFileName, type WorkspaceFileSource } from './FileNodePreview'
import { workspaceFiles } from './FileNodeWorkspaceDrop'
import type { CanvasFileSource } from './FileNodes'

const BOARD_TARGET = { kind: 'local' } as const
type TransferFile = File | WorkspaceFileSource
type AssetSource = Extract<CanvasFileSource, { kind: 'asset' }>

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

async function ingestCanvasFiles(
  boardId: string,
  files: readonly TransferFile[],
  point: XYPosition,
  signal: AbortSignal,
  t: ReturnType<typeof useTranslate>
): Promise<void> {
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
        reportCanvasFailure(error, t('canvas.file.addFailed', 'Could not add {{name}}.', { name }))
      }
    }
  }
}

async function handleCanvasFileIntake(
  work: Promise<void>,
  signal: AbortSignal,
  failedMessage: string,
  finish: () => void
): Promise<void> {
  try {
    await work
  } catch (error) {
    if (!signal.aborted) {
      reportCanvasFailure(error, failedMessage)
    }
  } finally {
    finish()
  }
}

export function useFileNodeIntake(
  boardId: string,
  root: RefObject<HTMLElement | null>,
  input: RefObject<HTMLInputElement | null>
) {
  const t = useTranslate()
  const flow = useReactFlow()
  const inFlight = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [dropActive, setDropActive] = useState(false)

  const ingest = (files: readonly TransferFile[], point: XYPosition): void => {
    if (files.length === 0 || useCanvasStore.getState().activeBoardId !== boardId) {
      return
    }
    if (inFlight.current) {
      toast.info(t('canvas.file.uploadBusy', 'Wait for the current file upload to finish.'))
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    inFlight.current = controller
    setBusy(true)
    void handleCanvasFileIntake(
      ingestCanvasFiles(boardId, files, point, signal, t),
      signal,
      t('canvas.file.addFilesFailed', 'Could not add files.'),
      () => {
        if (inFlight.current === controller) {
          inFlight.current = null
          setBusy(false)
        }
      }
    )
  }

  const drop = useEffectEvent((event: DragEvent) => {
    setDropActive(false)
    const transfer = event.dataTransfer
    if (!transfer || !transferIsFile(transfer) || !intakeAllowed(event.target)) {
      return
    }
    event.preventDefault()
    try {
      const files = hasWorkspaceFileDragType(transfer)
        ? workspaceFiles(transfer)
        : Array.from(transfer.files)
      ingest(files, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }))
    } catch (error) {
      reportCanvasFailure(error, t('canvas.file.addFilesFailed', 'Could not add files.'))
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
      ingest(imageFiles, canvasCenterPoint(root.current, flow))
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
        const transfer = event.dataTransfer
        const accepts = Boolean(transfer && transferIsFile(transfer) && intakeAllowed(event.target))
        setDropActive(accepts)
        if (accepts && transfer) {
          event.preventDefault()
          transfer.dropEffect = 'copy'
        }
      },
      options
    )
    element?.addEventListener(
      'dragleave',
      (event) => {
        if (!(event.relatedTarget instanceof Node) || !element.contains(event.relatedTarget)) {
          setDropActive(false)
        }
      },
      options
    )
    window.addEventListener('dragend', () => setDropActive(false), options)
    window.addEventListener('drop', () => setDropActive(false), options)
    return () => {
      scope.abort()
      const active = inFlight.current
      inFlight.current = null
      active?.abort()
    }
  }, [boardId, root])

  return {
    dropActive,
    busy,
    choose: () => input.current?.click(),
    cancel: () => inFlight.current?.abort(),
    onFiles: (files: FileList | null) => {
      if (files && root.current) {
        ingest(Array.from(files), canvasCenterPoint(root.current, flow))
      }
    }
  }
}
