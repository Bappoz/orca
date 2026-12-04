import { resolve } from 'node:path'
import type { CanvasFilePreview } from '../../../shared/canvas/canvas-file-media'
import {
  isDescendantOrEqual,
  isPathAbsentError
} from '../../filesystem/local-file-io/filesystem-path-containment'
import { realpathAcrossWslDriveMount } from '../../wsl/filesystem/wsl-unc-drive-fs-path'
import { resolveRuntimeAuthorizedPath } from '../files/chat-scratch-file-root'
import { requireLocalRuntimeFileRoute, resolveFileExplorerPath } from '../files/file-target'
import type { OrcaRuntimeService } from '../orca-runtime'
import { WORKSPACE_SELECTOR_NOT_FOUND } from '../workspaces/catalog/workspace-selector-candidates'
import { CanvasError } from './canvas-error'
import { readCanvasFilePreview } from './canvas-asset-store-preview'

export async function readCanvasWorkspaceFile(
  runtime: Pick<OrcaRuntimeService, 'resolveRuntimeFileTarget' | 'requireStore'>,
  worktree: string,
  path: string,
  maxEdge: number
): Promise<CanvasFilePreview> {
  try {
    const target = await resolveFileExplorerPath(runtime, worktree, path)
    requireLocalRuntimeFileRoute(target)
    const root = resolve(await realpathAcrossWslDriveMount(target.worktree.path))
    const file = await resolveRuntimeAuthorizedPath(target.path, runtime.requireStore())
    if (file === root || !isDescendantOrEqual(file, root)) {
      throw new CanvasError('not_permitted', 'Canvas file is outside its workspace.')
    }
    return await readCanvasFilePreview(file, maxEdge)
  } catch (error) {
    if (
      isPathAbsentError(error) ||
      (error instanceof Error &&
        (error.message === WORKSPACE_SELECTOR_NOT_FOUND ||
          error.message.startsWith('folder_workspace_path_missing:')))
    ) {
      return { kind: 'missing' }
    }
    if (error instanceof CanvasError) {
      throw error
    }
    throw new CanvasError('invalid_argument', 'The workspace file is unavailable.')
  }
}
