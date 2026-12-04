// @vitest-environment happy-dom
// With the reply lost, the owner has to land on the asked bot's chats on the host that runs it.
import { beforeEach, expect, it } from 'vitest'
import { useAppStore } from '@/store'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import { openUncertainAsk } from './canvas-ask-follow-up'

const HOSTS = ['local', 'runtime:env-1'] as const

// The same bot and home ids on both hosts: only the host tells them apart.
const home = (executionHostId: (typeof HOSTS)[number]): FolderWorkspace => ({
  id: 'w1',
  executionHostId,
  projectGroupId: 'g1',
  name: 'Reviewer',
  folderPath: '/bots/reviewer',
  linkedTask: null,
  comment: '',
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  createdAt: 0,
  updatedAt: 0,
  lastActivityAt: 0
})

beforeEach(() => {
  useAppStore.setState(useAppStore.getInitialState(), true)
  useAppStore.setState({ folderWorkspaces: HOSTS.map(home) })
})

it.each(HOSTS)(
  "opens the bot's Chats tab on its %s home, not Activity and not a thread",
  async (hostId) => {
    openUncertainAsk({ id: 'reviewer', folderWorkspaceId: 'w1', hostId }, null)
    await expect.poll(() => useAppStore.getState().rightSidebarTab).toBe('bot-chats')
    const state = useAppStore.getState()
    expect(state.rightSidebarOpen).toBe(true)
    expect(state.activeView).toBe('terminal')
    expect(state.activeWorkspaceKey).toBe('folder:w1')
    expect(state.activeWorkspaceExecutionHostId).toBe(hostId)
  }
)
