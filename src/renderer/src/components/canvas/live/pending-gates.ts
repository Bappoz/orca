import { useCallback, useSyncExternalStore } from 'react'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'

export type PendingGate = { id: string; task_id: string; question: string; options: string }
type Entry = {
  gates: PendingGate[]
  listeners: Set<() => void>
  loading: boolean
  reload: boolean
  failures: number
  active: boolean
  generation: number
}
const entries = new Map<string, Entry>()
const empty: PendingGate[] = []
const cleanup = new Map<string, () => void>()

function publish(entry: Entry, gates: PendingGate[]): void {
  entry.gates = gates
  entry.listeners.forEach((listener) => listener())
}

export async function refreshPendingGates(runId: string): Promise<void> {
  const entry = entries.get(runId)
  if (!entry || document.hidden) {
    return
  }
  if (entry.loading) {
    entry.reload = true
    return
  }
  entry.loading = true
  const generation = entry.generation
  try {
    const result = await callRuntimeRpc<{ gates: PendingGate[] }>(
      { kind: 'local' },
      'orchestration.gateList',
      { run: runId, status: 'pending' },
      { suppressFeatureInteraction: true }
    )
    if (entry.active && generation === entry.generation) {
      entry.failures = 0
      publish(entry, result.gates)
    }
  } catch {
    if (entry.active && ++entry.failures >= 2) {
      publish(entry, [])
    }
  } finally {
    entry.loading = false
    if (entry.active && entry.reload) {
      entry.reload = false
      void refreshPendingGates(runId)
    }
  }
}

export function removePendingGate(runId: string, gateId: string): void {
  const entry = entries.get(runId)
  if (entry) {
    entry.generation++
    publish(
      entry,
      entry.gates.filter((gate) => gate.id !== gateId)
    )
  }
}

export function usePendingGates(runId: string): PendingGate[] {
  const subscribe = useCallback(
    (listener: () => void) => {
      let entry = entries.get(runId)
      if (!entry) {
        entry = {
          gates: [],
          listeners: new Set(),
          loading: false,
          reload: false,
          failures: 0,
          active: true,
          generation: 0
        }
        entries.set(runId, entry)
        const stopInterval = installWindowVisibilityInterval({
          run: () => void refreshPendingGates(runId),
          intervalMs: 5000
        })
        const current = entry
        cleanup.set(runId, () => {
          current.active = false
          stopInterval()
          entries.delete(runId)
          cleanup.delete(runId)
        })
      }
      entry.listeners.add(listener)
      const current = entry
      return () => {
        current.listeners.delete(listener)
        if (!current.listeners.size) {
          cleanup.get(runId)?.()
        }
      }
    },
    [runId]
  )
  return useSyncExternalStore(subscribe, () => entries.get(runId)?.gates ?? empty)
}
