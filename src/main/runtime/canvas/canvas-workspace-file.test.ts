import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { installFakeAppEnvironment } from '../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { invalidateAuthorizedRootsCache } from '../../ipc/worktrees/removal/registered-worktree-roots-cache'
import { folderWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import {
  partialRuntimeStore,
  storeFolderWorkspace
} from '../construction/test-context/runtime-store-partial-fixture'
import { OrcaRuntimeService } from '../orca-runtime'
import { readCanvasWorkspaceFile } from './canvas-workspace-file'

it('keeps live file reads inside their workspace even when the target belongs to another trusted root', async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'canvas-file-access-')))
  const root = join(base, 'workspace')
  const outside = join(base, 'other')
  installFakeAppEnvironment({ getPath: () => base })
  invalidateAuthorizedRootsCache()
  try {
    await mkdir(root)
    await mkdir(outside)
    await writeFile(join(root, 'note.txt'), 'local')
    await writeFile(join(outside, 'note.txt'), 'elsewhere')
    await symlink(outside, join(root, 'link'), process.platform === 'win32' ? 'junction' : 'dir')
    const runtime = new OrcaRuntimeService(
      partialRuntimeStore({
        getSettings: () => ({
          workspaceDir: base,
          nestWorkspaces: false
        }),
        getFolderWorkspaces: () => [
          storeFolderWorkspace({
            id: 'proof-folder',
            projectGroupId: 'group',
            folderPath: root,
            executionHostId: 'local'
          }),
          storeFolderWorkspace({
            id: 'other-folder',
            projectGroupId: 'group',
            folderPath: outside,
            executionHostId: 'local'
          })
        ]
      })
    )
    const workspace = `id:${folderWorkspaceKey('proof-folder')}`
    const initial = await readCanvasWorkspaceFile(runtime, workspace, 'note.txt', 320)
    expect(initial).toMatchObject({
      kind: 'text',
      text: 'local',
      bytes: 5
    })
    if (initial.kind !== 'text' || !initial.version) {
      throw new Error('Expected a versioned text preview.')
    }
    await expect(
      readCanvasWorkspaceFile(runtime, workspace, 'note.txt', 320, initial.version)
    ).resolves.toEqual({ kind: 'unchanged' })
    await writeFile(join(root, 'note.txt'), 'updated content')
    await expect(
      readCanvasWorkspaceFile(runtime, workspace, 'note.txt', 320, initial.version)
    ).resolves.toMatchObject({ kind: 'text', text: 'updated content', bytes: 15 })
    await expect(readCanvasWorkspaceFile(runtime, workspace, 'missing.txt', 320)).resolves.toEqual({
      kind: 'missing'
    })
    await expect(
      readCanvasWorkspaceFile(runtime, workspace, 'link/note.txt', 320)
    ).rejects.toMatchObject({
      code: 'not_permitted'
    })
  } finally {
    invalidateAuthorizedRootsCache()
    await rm(base, { recursive: true, force: true })
  }
})
