// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import {
  WORKSPACE_FILE_PATH_MIME,
  writeWorkspaceFileDragSource
} from '@/lib/files/drop/workspace-file-drag'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'

const state = vi.hoisted(() => ({
  runtimeEnvironments: [{ id: 'browser-pair' }],
  setActiveFolderWorkspace: vi.fn(),
  setActiveView: vi.fn(),
  openFile: vi.fn()
}))

vi.mock('@/store', () => ({ useAppStore: { getState: () => state } }))
vi.mock('@/app-shell/platform/web-client-location', () => ({ isWebClientLocation: () => true }))
vi.mock('@/store/workspaces/selection/workspace-host-target', () => ({
  selectWorkspaceByHostTarget: (_state: unknown, target: { id: string; hostId: string }) =>
    target.hostId === 'runtime:browser-pair'
      ? { id: target.id, path: '/pair/workspace' }
      : undefined
}))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({
  callRuntimeRpc: async () => ({ kind: 'file', bytes: 7 })
}))
vi.mock('../state/canvas-store', () => ({
  useCanvasStore: { getState: () => ({ activeBoardId: 'cb_proof' }) }
}))

const { workspaceFiles } = await import('./FileNodeWorkspaceDrop')
const { openCanvasWorkspaceFile } = await import('./FileNodePreview')

it('persists drops from its paired runtime as local to the board', () => {
  const transfer = new DataTransfer()
  const workspaceId = folderWorkspaceKey('folder-probe')
  writeWorkspaceFileDragSource(transfer, {
    executionHostId: 'runtime:browser-pair',
    runtimeEnvironmentId: 'browser-pair',
    workspaceId
  })
  transfer.setData(WORKSPACE_FILE_PATH_MIME, '/pair/workspace/file.txt')
  expect(workspaceFiles(transfer)).toEqual([
    { kind: 'worktree', worktreeId: workspaceId, target: { kind: 'local' }, path: 'file.txt' }
  ])
})

it('opens a persisted local source in the paired runtime workspace', async () => {
  const worktreeId = folderWorkspaceKey('folder-probe')
  await openCanvasWorkspaceFile('cb_proof', {
    kind: 'worktree',
    target: { kind: 'local' },
    worktreeId,
    path: 'file.txt'
  })
  expect(state.setActiveFolderWorkspace).toHaveBeenCalledWith(
    'folder-probe',
    'runtime:browser-pair'
  )
  expect(state.openFile).toHaveBeenCalledWith(
    expect.objectContaining({
      worktreeId,
      filePath: '/pair/workspace/file.txt',
      runtimeEnvironmentId: 'browser-pair'
    }),
    { preview: false }
  )
})
