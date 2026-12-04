import { useEffect, useState } from 'react'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { selectWorkspaceByHostTarget } from '@/store/workspaces/selection/workspace-host-target'
import { basename, joinPath } from '@/lib/path'
import type { CanvasFilePreview } from '../../../../../shared/canvas/canvas-file-media'
import { detectLanguage } from '../../../../../shared/editor-language/editor-language-detect'
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { parseWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { hostWorktreeTarget } from '../../../../../shared/worktree/host-qualified-identity'
import type { CanvasFileSource } from './FileNodes'
import { useCanvasStore } from '../state/canvas-store'

export type WorkspaceFileSource = Extract<CanvasFileSource, { kind: 'worktree' }>
type PreviewState = CanvasFilePreview | { kind: 'loading' | 'unavailable' }

export function canvasFileName(source: CanvasFileSource): string {
  return source.kind === 'asset' ? source.name : basename(source.path)
}

function readWorkspaceFile(
  source: WorkspaceFileSource,
  signal: AbortSignal | undefined,
  maxEdge?: number
): Promise<CanvasFilePreview> {
  return callRuntimeRpc<CanvasFilePreview>(
    source.target,
    'canvas.workspaceFileRead',
    { worktree: `id:${source.worktreeId}`, relativePath: source.path, maxEdge },
    { signal, background: signal !== undefined }
  )
}

export function useFileNodePreview(
  boardId: string | null,
  itemId: string,
  source: CanvasFileSource,
  retry: number
): PreviewState {
  const [reply, setReply] = useState<{
    source: CanvasFileSource
    boardId: string
    preview: PreviewState
  }>()
  useEffect(() => {
    if (!boardId) {
      return
    }
    const controller = new AbortController()
    let next: ReturnType<typeof setTimeout> | undefined
    const refresh = async (): Promise<void> => {
      try {
        const preview = await (source.kind === 'asset'
          ? callRuntimeRpc<CanvasFilePreview>(
              { kind: 'local' },
              'canvas.assetRead',
              { boardId, itemId },
              { signal: controller.signal, background: true }
            )
          : readWorkspaceFile(source, controller.signal))
        if (!controller.signal.aborted) {
          setReply({ source, boardId, preview })
        }
      } catch {
        if (!controller.signal.aborted) {
          setReply({ source, boardId, preview: { kind: 'unavailable' } })
        }
      }
      if (source.kind === 'worktree' && !controller.signal.aborted) {
        next = setTimeout(() => void refresh(), 5_000)
      }
    }
    void refresh()
    return () => {
      controller.abort()
      clearTimeout(next)
    }
  }, [boardId, itemId, source, retry])
  return reply?.source === source && reply.boardId === boardId ? reply.preview : { kind: 'loading' }
}

export async function openCanvasWorkspaceFile(
  boardId: string | null,
  source: WorkspaceFileSource
): Promise<void> {
  const preview = await readWorkspaceFile(source, undefined, 0)
  if (useCanvasStore.getState().activeBoardId !== boardId) {
    return
  }
  if (preview.kind === 'missing') {
    throw new Error(translate('canvas.file.missing', 'File missing'))
  }
  const state = useAppStore.getState()
  const host =
    source.target.kind === 'environment'
      ? toRuntimeExecutionHostId(source.target.environmentId)
      : LOCAL_EXECUTION_HOST_ID
  const workspace = selectWorkspaceByHostTarget(
    state,
    hostWorktreeTarget({
      id: source.worktreeId,
      hostId: host
    })
  )
  if (!workspace) {
    throw new Error(translate('canvas.file.unavailable', 'File unavailable'))
  }
  const filePath = joinPath(workspace.path, source.path)
  const scope = parseWorkspaceKey(workspace.id)
  if (scope?.type === 'folder') {
    state.setActiveFolderWorkspace(scope.folderWorkspaceId, host)
  } else {
    state.setActiveWorktree(workspace.id, host)
  }
  state.setActiveView('terminal')
  state.openFile(
    {
      filePath,
      relativePath: source.path,
      worktreeId: workspace.id,
      mode: 'edit',
      language: detectLanguage(filePath)
    },
    { preview: false }
  )
}
