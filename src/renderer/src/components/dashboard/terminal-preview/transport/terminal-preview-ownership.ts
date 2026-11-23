import type {
  TerminalPreviewConnectResult,
  TerminalPreviewDataPayload
} from '../../../../../../shared/terminal/replay/terminal-preview'
import type { AgentTerminalPreviewMode } from '../preview-mirror-policy'
import { terminalPreviewApiFor } from './terminal-preview-api'

type PreviewApi = typeof window.api.terminalPreview
type DataPayload = Extract<TerminalPreviewDataPayload, { type: 'data' }>
type Listener = (payload: TerminalPreviewDataPayload) => void

const NOT_CONNECTED: TerminalPreviewConnectResult = { snapshot: null, replay: [] }

type Consumer = {
  mode: AgentTerminalPreviewMode
  owned: boolean
  closed: boolean
  /** Bumped whenever this consumer's stream is replaced or lost; acks of an older epoch are dropped. */
  epoch: number
  /** Bumped on every gain or loss of ownership; work issued under an older generation is void. */
  generation: number
  listeners: Set<Listener>
  watchers: Set<(owned: boolean) => void>
  payloadEpochs: WeakMap<DataPayload, number>
}

type Entry = {
  api: PreviewApi
  /** Mount order; the transport keys subscription, ack and unsubscribe by pty only. */
  consumers: Consumer[]
  owner: Consumer | null
  /** Whom the transport's current subscription was opened for; only the serial chain changes it. */
  subscribed: Consumer | null
  /** Ownership generation the current subscription was opened under. */
  subscribedGeneration: number
  /** The connect whose stream is current; null while it is still connecting or after unsubscribe. */
  liveStream: object | null
  /** A resync main sent before the connect reply; the capture it follows is already stale. */
  heldResync: TerminalPreviewDataPayload | null
  chain: Promise<void>
  pending: number
  stopTransport: () => void
}

export type OwnedPreviewConsumer = {
  owns: () => boolean
  onOwnershipChange: (callback: (owned: boolean) => void) => () => void
  connect: (opts?: { scrollbackRows?: number }) => Promise<TerminalPreviewConnectResult>
  onData: (callback: Listener) => () => void
  ack: (payload: DataPayload) => void
  input: (ptyId: string, data: string) => Promise<boolean>
  leave: () => Promise<void>
}

const entries = new Map<string, Entry>()

/** Interactive consumers win; among equals the latest mounted owns and the others yield. */
function pickOwner(entry: Entry): Consumer | null {
  const interactive = entry.consumers.findLast((consumer) => consumer.mode === 'interactive')
  return interactive ?? entry.consumers.at(-1) ?? null
}

function isCurrent(entry: Entry, consumer: Consumer): boolean {
  return !consumer.closed && entry.owner === consumer
}

function enqueue<T>(entry: Entry, ptyId: string, task: () => Promise<T>): Promise<T> {
  entry.pending += 1
  const run = entry.chain.then(task)
  entry.chain = run.then(
    () => undefined,
    () => undefined
  )
  const finish = (): void => {
    entry.pending -= 1
    if (entry.pending === 0 && entry.consumers.length === 0 && entries.get(ptyId) === entry) {
      entry.stopTransport()
      entries.delete(ptyId)
    }
  }
  void entry.chain.then(finish)
  return run
}

async function unsubscribeStale(entry: Entry, ptyId: string, stale: Consumer): Promise<void> {
  entry.liveStream = null
  entry.heldResync = null
  await entry.api.unsubscribe(ptyId).catch(() => undefined)
  if (entry.subscribed === stale) {
    entry.subscribed = null
  }
}

/** Unsubscribing is the only way main drops the interactive grid claim and the old stream's credits. */
function releaseStaleSubscription(entry: Entry, ptyId: string): Promise<void> {
  return enqueue(entry, ptyId, async () => {
    const stale = entry.subscribed
    const owner = entry.owner
    if (!stale || (stale === owner && entry.subscribedGeneration === owner.generation)) {
      return
    }
    await unsubscribeStale(entry, ptyId, stale)
  })
}

function loseOwnership(consumer: Consumer): void {
  consumer.owned = false
  consumer.generation += 1
  consumer.epoch += 1
  if (!consumer.closed) {
    for (const watcher of consumer.watchers) {
      watcher(false)
    }
  }
}

function reconcile(entry: Entry, ptyId: string): Promise<void> {
  const next = pickOwner(entry)
  const previous = entry.owner
  if (next === previous) {
    return entry.chain
  }
  entry.owner = next
  if (previous) {
    loseOwnership(previous)
  }
  if (next) {
    next.owned = true
    next.generation += 1
    next.epoch += 1
    for (const watcher of next.watchers) {
      watcher(true)
    }
  }
  return releaseStaleSubscription(entry, ptyId)
}

function connectOwner(
  entry: Entry,
  ptyId: string,
  consumer: Consumer,
  opts: { scrollbackRows?: number } | undefined
): Promise<TerminalPreviewConnectResult> {
  const generation = consumer.generation
  const stillIntended = (): boolean =>
    isCurrent(entry, consumer) && consumer.generation === generation
  return enqueue(entry, ptyId, async () => {
    if (!stillIntended()) {
      return NOT_CONNECTED
    }
    const stale = entry.subscribed
    if (stale && (stale !== consumer || entry.subscribedGeneration !== generation)) {
      await unsubscribeStale(entry, ptyId, stale)
      if (!stillIntended()) {
        return NOT_CONNECTED
      }
    }
    // A new stream: late acks of the previous one must not credit it.
    consumer.epoch += 1
    entry.subscribed = consumer
    entry.subscribedGeneration = generation
    const stream = {}
    entry.liveStream = null
    entry.heldResync = null
    const result = await entry.api.connect(ptyId, opts)
    if (!stillIntended()) {
      return NOT_CONNECTED
    }
    // Main buffers output into the snapshot replay until the reply, so data seen before it is stale.
    entry.liveStream = stream
    const resync = entry.heldResync
    entry.heldResync = null
    if (resync) {
      // The consumer is still inside its connect, so it coalesces this into a refresh after the replay.
      deliver(entry, resync)
    }
    return result
  })
}

function deliver(entry: Entry, payload: TerminalPreviewDataPayload): void {
  const owner = entry.owner
  if (!owner || entry.subscribed !== owner) {
    return
  }
  if (!entry.liveStream) {
    if (payload.type === 'resync') {
      entry.heldResync = payload
    }
    return
  }
  if (payload.type === 'data') {
    owner.payloadEpochs.set(payload, owner.epoch)
  }
  for (const listener of owner.listeners) {
    listener(payload)
  }
}

function entryFor(ptyId: string): Entry {
  const existing = entries.get(ptyId)
  if (existing) {
    return existing
  }
  const entry: Entry = {
    api: terminalPreviewApiFor(ptyId),
    consumers: [],
    owner: null,
    subscribed: null,
    subscribedGeneration: 0,
    liveStream: null,
    heldResync: null,
    chain: Promise.resolve(),
    pending: 0,
    stopTransport: () => {}
  }
  entry.stopTransport = entry.api.onData((payload) => {
    if (payload.ptyId === ptyId) {
      deliver(entry, payload)
    }
  })
  entries.set(ptyId, entry)
  return entry
}

/**
 * At most one preview consumer per pty talks to the transport at a time. Interactive preempts a
 * mirror; connect and unsubscribe run one after another so a release can never land after the
 * next owner's connect, and a consumer that lost ownership never credits the new stream.
 */
export function openOwnedPreviewConsumer(
  ptyId: string,
  mode: AgentTerminalPreviewMode
): OwnedPreviewConsumer {
  const entry = entryFor(ptyId)
  const consumer: Consumer = {
    mode,
    owned: false,
    closed: false,
    epoch: 0,
    generation: 0,
    listeners: new Set(),
    watchers: new Set(),
    payloadEpochs: new WeakMap()
  }
  entry.consumers.push(consumer)
  void reconcile(entry, ptyId)
  return {
    owns: () => consumer.owned,
    onOwnershipChange: (callback) => {
      consumer.watchers.add(callback)
      return () => consumer.watchers.delete(callback)
    },
    connect: (opts) => connectOwner(entry, ptyId, consumer, opts),
    onData: (callback) => {
      consumer.listeners.add(callback)
      return () => consumer.listeners.delete(callback)
    },
    ack: (payload) => {
      if (isCurrent(entry, consumer) && consumer.payloadEpochs.get(payload) === consumer.epoch) {
        void entry.api.ack(ptyId, payload.bytes)
      }
    },
    input: (_ptyId, data) =>
      mode === 'interactive' && isCurrent(entry, consumer)
        ? entry.api.input(ptyId, data)
        : Promise.resolve(false),
    leave: () => {
      if (consumer.closed) {
        return entry.chain
      }
      consumer.closed = true
      consumer.watchers.clear()
      entry.consumers.splice(entry.consumers.indexOf(consumer), 1)
      if (entry.owner === consumer) {
        return reconcile(entry, ptyId)
      }
      consumer.owned = false
      return entry.chain
    }
  }
}
