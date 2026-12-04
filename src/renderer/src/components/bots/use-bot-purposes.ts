import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { botTemplateText } from '../../../../shared/bots/bot-template-text'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { botRefKey, listBotHosts, type BotHost, type BotRef } from '@/lib/bot-hosts'
import { botHostGeneration, useBotHostGeneration } from '@/lib/bot-host-link-read'
import { onBotsChanged } from '@/lib/bots-changed-window-event'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { BotRosterEntry } from '../../../../shared/bot-roster'

// One list for every surface, keyed by botRefKey: each host reads each SOUL.md once per ask, however many chats show it.
let purposes: ReadonlyMap<string, string> = new Map()
const inFlight = new Map<ExecutionHostId, { generation: number; promise: Promise<void> }>()
const loaded = new Map<ExecutionHostId, number>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const read = (): ReadonlyMap<string, string> => purposes

function refreshHostPurposes({ hostId, target }: BotHost): Promise<void> {
  const generation = botHostGeneration(hostId)
  const pending = inFlight.get(hostId)
  if (pending?.generation === generation) {
    return pending.promise
  }
  const promise = callRuntimeRpc<{ bots: BotRosterEntry[] }>(target, 'bots.roster', {
    withoutChats: true
  })
    .then(({ bots }) => {
      if (botHostGeneration(hostId) !== generation) {
        return
      }
      const next = new Map([...purposes].filter(([key]) => !key.startsWith(`${hostId}\u0000`)))
      for (const bot of bots) {
        if (bot.specialty) {
          next.set(botRefKey({ hostId, id: bot.id }), bot.specialty)
        }
      }
      loaded.set(hostId, generation)
      purposes = next
      listeners.forEach((listener) => listener())
    })
    .catch(() => {})
    .finally(() => {
      if (inFlight.get(hostId)?.promise === promise) {
        inFlight.delete(hostId)
      }
    })
  inFlight.set(hostId, { generation, promise })
  return promise
}

export async function refreshBotPurposes(): Promise<void> {
  await Promise.all(listBotHosts().map(refreshHostPurposes))
}

export function useBotPurpose({ hostId, id }: BotRef): string | null {
  const t = useTranslate()
  const generation = useBotHostGeneration(hostId)
  const readPurpose = (): string | null =>
    loaded.get(hostId) === generation ? (purposes.get(botRefKey({ hostId, id })) ?? null) : null
  const purpose = useSyncExternalStore(subscribe, readPurpose, readPurpose)
  useEffect(() => {
    const refresh = (): void => {
      const host = listBotHosts().find((listed) => listed.hostId === hostId)
      if (host) {
        void refreshHostPurposes(host)
      }
    }
    if (loaded.get(hostId) !== generation) {
      refresh()
    }
    return onBotsChanged(refresh, hostId, { kinds: ['bot'] })
  }, [hostId, generation])
  return purpose ? botTemplateText(purpose, t) : null
}

/** What each bot is for (by botRefKey), from its SOUL.md, as last read; reading it is left to `refreshBotPurposes`. */
export function useKnownBotPurposes(): ReadonlyMap<string, string> {
  const t = useTranslate()
  const known = useSyncExternalStore(subscribe, read, read)
  // Why: a template's purpose is saved in English; it reads in the UI language until the owner rewrites it.
  return useMemo(
    () => new Map([...known].map(([key, purpose]) => [key, botTemplateText(purpose, t)])),
    [known, t]
  )
}

/** What each bot is for, read again on mount so an edit shows at once; empty until the host answers.
 *  `enabled` false skips the read. */
export function useBotPurposes(enabled = true): ReadonlyMap<string, string> {
  useEffect(() => {
    if (enabled) {
      void refreshBotPurposes()
    }
  }, [enabled])
  return useKnownBotPurposes()
}
