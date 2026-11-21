import { create } from 'zustand'
import type { NodeProps } from '@xyflow/react'
import type { AgentStatusEntry } from '../../../../../shared/agent-status/contracts/agent-status-types'
import type { AppStateView } from '@/store/retained-views/app-state-view'
import type { AgentCardData, AgentCardNode } from './live-node-types'

/** A full status row with only the fields a test names changed. */
export function statusEntry(
  paneKey: string,
  patch: Partial<AgentStatusEntry> = {}
): AgentStatusEntry {
  return {
    state: 'working',
    prompt: '',
    updatedAt: 0,
    stateStartedAt: 0,
    paneKey,
    stateHistory: [],
    ...patch
  }
}

/** An app-state view holding just the slices the canvas reads. */
export function fakeAppStateView(state: Record<string, unknown>): AppStateView {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the canvas hooks under test read only the slices passed in.
  return create(() => state) as unknown as AppStateView
}

/** Node props for rendering a card outside a flow; the card reads only `id` and `data`. */
export function agentNodeProps(data: AgentCardData): NodeProps<AgentCardNode> {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: AgentCardNode reads only id and data.
  return { id: data.paneKey, data } as unknown as NodeProps<AgentCardNode>
}
