import { useEffect, useEffectEvent, useState } from 'react'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { selectWorkspaceByHostTarget } from '@/store/workspaces/selection/workspace-host-target'
import { basename, joinPath } from '@/lib/path'
import { installWindowVisibilityTimeoutPoller } from '@/lib/window-activity/window-visibility-timeout-poller'
import type {
  CanvasFilePreview,
  CanvasWorkspaceFilePreview
} from '../../../../../shared/canvas/canvas-file-media'
import { detectLanguage } from '../../../../../shared/editor-language/editor-language-detect'
import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { parseWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { hostWorktreeTarget } from '../../../../../shared/worktree/host-qualified-identity'
import type { CanvasFileSource } from './FileNodes'
import { canvasBoardHost, canvasHostOfTarget, useCanvasBoardHost } from '../state/canvas-board-host'
import { useCanvasStore } from '../state/canvas-store'

export type WorkspaceFileSource = Extract<CanvasFileSource, { kind: 'worktree' }>
type PreviewSource = WorkspaceFileSource | { kind: 'asset'; assetId: string }
type PreviewState = CanvasFilePreview | { kind: 'loading' | 'unavailable' }

export function canvasFileName(source: CanvasFileSource): string {
  return source.kind === 'asset' ? source.name : basename(source.path)
}

function readWorkspaceFile(
  source: WorkspaceFileSource,
  signal: AbortSignal | undefined,
  maxEdge?: number,
  ifVersion?: string
): Promise<CanvasWorkspaceFilePreview> {
  return callRuntimeRpc<CanvasWorkspaceFilePreview>(
    source.target,
    'canvas.workspaceFileRead',
    {
      worktree: `id:${source.worktreeId}`,
      relativePath: source.path,
      maxEdge,
      ...(ifVersion ? { ifVersion } : {})
    },
    { signal, background: signal !== undefined }
  )
}

export function useFileNodePreview(
  boardId: string | null,
  itemId: string,
  source: PreviewSource | null,
  retry: number
): PreviewState {
  const boardHost = useCanvasBoardHost()
  const sourceKey = !source
    ? []
    : source.kind === 'asset'
      ? [source.assetId]
      : [
          source.target.kind,
          source.target.kind === 'environment' ? source.target.environmentId : null,
          source.worktreeId,
          source.path
        ]
  const key = JSON.stringify([boardId, itemId, boardHost, ...sourceKey])
  const readSource = useEffectEvent(() => source)
  const [reply, setReply] = useState<{ key: string; preview: PreviewState }>()
  useEffect(() => {
    if (!boardId) {
      return
    }
    const current = readSource()
    if (!current) {
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    let version: string | undefined
    const show = (preview: PreviewState): void => {
      if (!signal.aborted) {
        setReply({ key, preview })
      }
    }
    const refresh = async (): Promise<void> => {
      try {
        if (current.kind === 'asset') {
          show(
            await callRuntimeRpc<CanvasFilePreview>(
              { kind: 'local' },
              'canvas.assetRead',
              { boardId, itemId },
              { signal, background: true }
            )
          )
        } else if (canvasHostOfTarget(current.target, boardHost)) {
          const preview = await readWorkspaceFile(current, signal, undefined, version)
          if (preview.kind !== 'unchanged') {
            version = preview.version
            show(preview)
          }
        } else {
          show({ kind: 'unavailable' })
        }
      } catch {
        version = undefined
        show({ kind: 'unavailable' })
      }
    }
    if (current.kind === 'asset') {
      void refresh()
      return () => controller.abort()
    }
    const stop = installWindowVisibilityTimeoutPoller({
      run: refresh,
      getDelayMs: () => 5_000,
      cooldownMs: 5_000
    })
    return () => {
      controller.abort()
      stop()
    }
  }, [boardHost, boardId, itemId, key, retry])
  return reply?.key === key ? reply.preview : { kind: 'loading' }
}

export async function openCanvasWorkspaceFile(
  boardId: string | null,
  source: WorkspaceFileSource
): Promise<void> {
  const host = canvasHostOfTarget(source.target, canvasBoardHost(useAppStore.getState()))
  if (!host) {
    throw new Error(translate('canvas.file.unavailable', 'File unavailable'))
  }
  const preview = await readWorkspaceFile(source, undefined, 0)
  if (useCanvasStore.getState().activeBoardId !== boardId) {
    return
  }
  if (preview.kind === 'missing') {
    throw new Error(translate('canvas.file.missing', 'File missing'))
  }
  const state = useAppStore.getState()
  if (canvasHostOfTarget(source.target, canvasBoardHost(state)) !== host) {
    throw new Error(translate('canvas.file.unavailable', 'File unavailable'))
  }
  const workspace = selectWorkspaceByHostTarget(
    state,
    hostWorktreeTarget({ id: source.worktreeId, hostId: host })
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
  const executionHost = parseExecutionHostId(host)
  state.openFile(
    {
      filePath,
      relativePath: source.path,
      worktreeId: workspace.id,
      mode: 'edit',
      language: detectLanguage(filePath),
      runtimeEnvironmentId: executionHost?.kind === 'runtime' ? executionHost.environmentId : null
    },
    { preview: false }
  )
}
