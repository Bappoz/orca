// @vitest-environment happy-dom
// A drop must only open Hand to bot where the workspace menu would: it moves a real workspace.
import { beforeEach, expect, it } from 'vitest'
import type { Node } from '@xyflow/react'
import { publishBots, setBotHostListing } from '@/lib/bot-catalog-snapshot'
import { useAppStore } from '@/store'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { makeTestBot } from '../../../../../shared/bots/bot.test-fixture'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import type { CanvasTarget } from '../../../../../shared/canvas/canvas-model'
import { canvasBotDrop } from './canvas-bot-drop'

const wt = makeWorktree({ id: 'repo::/w', repoId: 'repo' })

function node(id: string, data: Record<string, unknown>): Node {
  return { id, position: { x: 0, y: 0 }, data }
}

const agent = node('a', {
  kind: 'agent',
  target: { kind: 'local' },
  paneKey: 'tab1:leaf',
  itemId: null
})
const bot = (target: CanvasTarget = { kind: 'local' }): Node =>
  node('b', { kind: 'bot', botId: 'reviewer', target })

beforeEach(() => {
  setBotHostListing({ hosts: [{ hostId: 'local', state: 'live' }], updateNeeded: [] })
  publishBots([makeTestBot({ id: 'reviewer' })])
  useAppStore.setState(useAppStore.getInitialState(), true)
  useAppStore.setState({
    worktreesByRepo: { repo: [wt] },
    tabsByWorktree: { [wt.id]: [] },
    settings: getDefaultSettings('/tmp')
  })
  useAppStore.setState({
    terminalLayoutsByTabId: {},
    tabsByWorktree: {
      [wt.id]: [
        {
          id: 'tab1',
          ptyId: null,
          worktreeId: wt.id,
          title: 'shell',
          customTitle: null,
          color: null,
          sortOrder: 0,
          createdAt: 0
        }
      ]
    }
  })
})

it('hands the dropped terminal workspace to that bot', () => {
  expect(canvasBotDrop([agent], [bot()], [])).toEqual({
    worktree: wt,
    botKey: 'local\u0000reviewer'
  })
})

it('opens nothing for a folder, disabled bots, an unknown workspace or an unlisted bot', () => {
  const elsewhere = bot({ kind: 'environment', environmentId: 'other' })
  expect(canvasBotDrop([agent], [elsewhere], [])).toBeNull()
  expect(canvasBotDrop([agent], [], [])).toBeNull()
  expect(canvasBotDrop([agent, bot()], [bot()], [])).toBeNull()
  useAppStore.setState({ settings: { ...getDefaultSettings('/tmp'), botsEnabled: false } })
  expect(canvasBotDrop([agent], [bot()], [])).toBeNull()
  useAppStore.setState({ settings: getDefaultSettings('/tmp'), worktreesByRepo: {} })
  expect(canvasBotDrop([agent], [bot()], [])).toBeNull()
  const folder = makeWorktree({ id: wt.id, repoId: 'folder-workspace:group' })
  useAppStore.setState({ worktreesByRepo: { [folder.repoId]: [folder] } })
  expect(canvasBotDrop([agent], [bot()], [])).toBeNull()
})

it('opens nothing for a card whose bot the picker no longer lists', () => {
  publishBots([makeTestBot({ id: 'other' })])
  expect(canvasBotDrop([agent], [bot()], [])).toBeNull()
})
