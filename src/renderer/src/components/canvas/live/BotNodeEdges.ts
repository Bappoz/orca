import { createContext, useEffect, useMemo } from 'react'
import { createStore, useStore } from 'zustand'
import type { BotRef } from '@/lib/bot-hosts'
import { botHostGeneration, onBotHostCameBack } from '@/lib/bot-host-link-read'
import { readBotHostState, readHostBots, subscribeToBotChanges } from '@/lib/bot-catalog-snapshot'
import { reuseEqualJson } from '../../../../../shared/reuse-equal-json'
import type { LiveEdge } from './live-node-types'

type BotLinks = { bot: BotRef; generation: number; targets: readonly string[] }
type LinksByItem = ReadonlyMap<string, BotLinks>

export function createBotNodeLinks() {
  return createStore<LinksByItem>(() => new Map())
}

export const BotNodeLinksContext = createContext<ReturnType<typeof createBotNodeLinks> | null>(null)

export function publishBotLinks(
  store: ReturnType<typeof createBotNodeLinks>,
  itemId: string,
  links: BotLinks
): void {
  const previous = store.getState()
  const next = new Map(previous)
  if (links.targets.length) {
    const stable = reuseEqualJson(previous.get(itemId), links)
    if (stable === previous.get(itemId)) {
      return
    }
    next.set(itemId, stable)
  } else if (!next.delete(itemId)) {
    return
  }
  store.setState(next, true)
}

export function useBotNodeEdges(
  store: ReturnType<typeof createBotNodeLinks>,
  botNodeIds: ReadonlySet<string>,
  workerNodeIds: ReadonlySet<string>,
  enabled: boolean
): LiveEdge[] {
  const links = useStore(store)
  useEffect(() => {
    // Keep culled nodes' links, but discard any source that lost its host, bot, or board item.
    const prune = (): void => {
      const previous = store.getState()
      const valid = new Map(
        [...previous].filter(
          ([id, { bot, generation }]) =>
            enabled &&
            botNodeIds.has(id) &&
            generation === botHostGeneration(bot.hostId) &&
            readBotHostState(bot.hostId) === 'live' &&
            readHostBots(bot.hostId).some((listed) => listed.id === bot.id)
        )
      )
      if (valid.size !== previous.size) {
        store.setState(valid, true)
      }
    }
    prune()
    const stopCatalog = subscribeToBotChanges(prune)
    const stopGeneration = onBotHostCameBack(prune)
    return () => {
      stopCatalog()
      stopGeneration()
    }
  }, [store, botNodeIds, enabled])

  return useMemo(
    () =>
      enabled
        ? [...links].flatMap(([source, { targets }]) =>
            botNodeIds.has(source)
              ? [...new Set(targets)]
                  .filter((target) => workerNodeIds.has(target))
                  .map((target): LiveEdge => ({
                    id: `bot:${source}:${target}`,
                    type: 'canvasDispatch',
                    source,
                    target,
                    data: { pulse: null },
                    selectable: false,
                    focusable: false
                  }))
              : []
          )
        : [],
    [links, botNodeIds, workerNodeIds, enabled]
  )
}
