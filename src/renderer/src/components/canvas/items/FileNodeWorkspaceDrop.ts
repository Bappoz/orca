import { translate } from '@/i18n/i18n'
import {
  getWorkspaceFileDragRejectionMessage,
  readWorkspaceFileDragPaths,
  readWorkspaceFileDragSource
} from '@/lib/files/drop/workspace-file-drag'
import { useAppStore } from '@/store'
import { selectWorkspaceByHostTarget } from '@/store/workspaces/selection/workspace-host-target'
import { relativePathInsideRoot } from '../../../../../shared/file-access/cross-platform-path'
import { hostWorktreeTarget } from '../../../../../shared/worktree/host-qualified-identity'
import { canvasBoardHost, canvasTargetOfHost } from '../state/canvas-board-host'
import type { WorkspaceFileSource } from './FileNodePreview'

export function workspaceFiles(transfer: DataTransfer): WorkspaceFileSource[] {
  const stamp = readWorkspaceFileDragSource(transfer)
  const state = useAppStore.getState()
  const target = stamp && canvasTargetOfHost(stamp.executionHostId, canvasBoardHost(state))
  if (!stamp || !target) {
    throw new Error(translate('canvas.file.unavailable', 'File unavailable'))
  }
  const workspace = selectWorkspaceByHostTarget(
    state,
    hostWorktreeTarget({ id: stamp.workspaceId, hostId: stamp.executionHostId })
  )
  if (!workspace) {
    throw new Error(translate('canvas.file.unavailable', 'File unavailable'))
  }
  const paths = readWorkspaceFileDragPaths(transfer)
  if (paths.status === 'rejected') {
    throw new Error(getWorkspaceFileDragRejectionMessage(paths.reason))
  }
  return paths.paths.map((absolute) => ({
    kind: 'worktree',
    target,
    worktreeId: workspace.id,
    // Preserve per-file errors in mixed drops.
    path: relativePathInsideRoot(workspace.path, absolute) || ''
  }))
}
