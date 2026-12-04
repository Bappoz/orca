// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act, cleanup, render } from '@testing-library/react'
import type * as XyflowReact from '@xyflow/react'
import type { NodeProps } from '@xyflow/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { WorktreeStatus } from '../../../../../shared/worktree/row-display/worktree-status-rollup'
import type { BotNodeData, BotNodeType } from './BotNode'

vi.mock('@xyflow/react', async (importOriginal) => ({
  ...(await importOriginal<typeof XyflowReact>()),
  Handle: () => null,
  useReactFlow: () => ({ getNodes: () => [] }),
  useViewportStore: <T,>(select: (s: { transform: [number, number, number] }) => T) =>
    select({ transform: [0, 0, 1] })
}))

const statuses = vi.hoisted(() => {
  const values = new Map<string, WorktreeStatus>()
  const listeners = new Set<() => void>()
  return {
    values,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    set: (id: string, status: WorktreeStatus) => {
      values.set(id, status)
      listeners.forEach((listener) => listener())
    }
  }
})
vi.mock('@/components/sidebar/workspace-card/activity/use-worktree-activity-status', async () => {
  const react = await import('react')
  return {
    useWorktreeActivityStatus: (id: string): WorktreeStatus => {
      const read = (): WorktreeStatus => statuses.values.get(id) ?? 'active'
      return react.useSyncExternalStore(statuses.subscribe, read)
    }
  }
})
vi.mock('@/components/bots/use-bot-activity', () => ({ useCurrentBotActivity: () => null }))
vi.mock('@/components/bots/BotAvatar', () => ({ BotAvatar: () => null }))
vi.mock('@/lib/bot-catalog', () => {
  const homes: never[] = []
  return {
    openBotHomeTab: vi.fn(),
    useBotsEnabled: () => true,
    useBotHomeWorkspaces: () => homes,
    useListedBotItemsNeedingOwner: () => null
  }
})
vi.mock('@/lib/bot-catalog-snapshot', () => {
  const bots = ['a', 'b'].map((id) => ({
    id,
    name: id,
    hostId: 'local',
    folderWorkspaceId: id,
    paused: false
  }))
  return {
    readBotHostListed: () => true,
    readBotHostState: () => 'live',
    readHostBots: () => bots,
    subscribeToBotChanges: () => () => {}
  }
})

const { BotNode } = await import('./BotNode')

afterEach(cleanup)

const PANES: BotNodeData['panes'] = []
const LOCAL = { kind: 'local' } as const

function props(botId: string): NodeProps<BotNodeType> {
  const data: BotNodeData = {
    kind: 'bot',
    itemId: `ci_${botId}`,
    rev: 1,
    locked: false,
    target: LOCAL,
    botId,
    display: 'avatar',
    compact: false,
    panes: PANES
  }
  return {
    id: data.itemId,
    data,
    type: 'canvasBot',
    dragging: false,
    draggable: true,
    selectable: true,
    deletable: true,
    selected: false,
    isConnectable: false,
    zIndex: 0,
    positionAbsoluteX: 0,
    positionAbsoluteY: 0
  }
}

describe('bot node render contract', () => {
  it('re-renders only the bot whose status changed', () => {
    const renders = { a: 0, b: 0 }
    const a = props('a')
    const b = props('b')
    render(
      <TooltipProvider>
        <React.Profiler id="a" onRender={() => (renders.a += 1)}>
          <BotNode {...a} />
        </React.Profiler>
        <React.Profiler id="b" onRender={() => (renders.b += 1)}>
          <BotNode {...b} />
        </React.Profiler>
      </TooltipProvider>
    )
    const before = { ...renders }
    act(() => statuses.set('folder:a', 'working'))
    expect(renders.a).toBeGreaterThan(before.a)
    expect(renders.b).toBe(before.b)
  })
})
