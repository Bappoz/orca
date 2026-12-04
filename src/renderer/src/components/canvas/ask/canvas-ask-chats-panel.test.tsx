// @vitest-environment happy-dom
// The same bot and home ids on two hosts: the Chats tab an ask opens must read the asked host's bot.
import { render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import BotChatsPanel from '@/components/bots/BotChatsPanel'
import { publishBots, setBotHostListing } from '@/lib/bot-catalog-snapshot'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useAppStore } from '@/store'
import { makeTestBot } from '../../../../../shared/bots/bot.test-fixture'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import { openUncertainAsk } from './canvas-ask-follow-up'

vi.mock('@/runtime/rpc/calls/runtime-rpc-call', async (importOriginal) => ({
  ...(await importOriginal()),
  callRuntimeRpc: vi.fn(() => new Promise(() => {}))
}))

const HOSTS = ['local', 'runtime:env-1'] as const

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
  setBotHostListing({
    hosts: HOSTS.map((hostId) => ({ hostId, state: 'live' })),
    updateNeeded: []
  })
  for (const hostId of HOSTS) {
    publishBots([makeTestBot({ id: 'reviewer', folderWorkspaceId: 'w1' })], undefined, hostId)
  }
})

afterEach(() => vi.mocked(callRuntimeRpc).mockClear())

it("reads the asked host's chats when the other host lists the same ids first", async () => {
  openUncertainAsk({ id: 'reviewer', folderWorkspaceId: 'w1', hostId: 'runtime:env-1' }, null)
  await waitFor(() => expect(useAppStore.getState().rightSidebarTab).toBe('bot-chats'))
  render(<BotChatsPanel />)
  const chatReads = (): unknown[] =>
    vi
      .mocked(callRuntimeRpc)
      .mock.calls.filter(([, method]) => method === 'bots.chatTree')
      .map(([target]) => target)
  await waitFor(() => expect(chatReads()).not.toHaveLength(0))
  expect(chatReads()).toEqual([{ kind: 'environment', environmentId: 'env-1' }])
})
