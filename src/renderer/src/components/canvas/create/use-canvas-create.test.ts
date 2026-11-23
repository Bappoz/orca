import { describe, expect, it } from 'vitest'
import { localCanvasWorkspaces } from './use-canvas-create'

type OwnerState = Parameters<typeof localCanvasWorkspaces>[0]

const worktree = (repoId: string, path: string) => ({
  id: `${repoId}::${path}`,
  repoId,
  displayName: path,
  isArchived: false
})

describe('localCanvasWorkspaces', () => {
  it('admits only positively local owners, repo-level paired hosts included', () => {
    const state: OwnerState = {
      repos: [
        { id: 'local-repo' },
        { id: 'paired-repo', executionHostId: 'runtime:env-1' },
        { id: 'ssh-repo', connectionId: 'conn-1' }
      ],
      worktreesByRepo: {
        'local-repo': [worktree('local-repo', '/a')],
        'paired-repo': [worktree('paired-repo', '/b')],
        'ssh-repo': [worktree('ssh-repo', '/c')]
      },
      folderWorkspaces: [
        { id: 'f-local', projectGroupId: 'g1', name: 'local folder', isArchived: false },
        {
          id: 'f-remote',
          projectGroupId: 'g2',
          name: 'remote folder',
          isArchived: false,
          executionHostId: 'runtime:env-1'
        }
      ],
      projectGroups: [{ id: 'g1' }, { id: 'g2' }],
      activeWorktreeId: null
    }
    expect(localCanvasWorkspaces(state).map((workspace) => workspace.name)).toEqual([
      '/a',
      'local folder'
    ])
  })
})
