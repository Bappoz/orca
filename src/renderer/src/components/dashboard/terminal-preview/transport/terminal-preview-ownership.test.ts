import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TerminalPreviewDataPayload } from '../../../../../../shared/terminal/replay/terminal-preview'

type Deferred = { promise: Promise<void>; resolve: () => void }

const transport = vi.hoisted(() => ({
  listeners: new Set<(payload: unknown) => void>(),
  log: new Array<string>(),
  gates: new Array<Deferred>(),
  gated: { connect: false, unsubscribe: false },
  ack: vi.fn(),
  fit: vi.fn(),
  input: vi.fn()
}))

function gate(): Promise<void> {
  let resolve: () => void = () => {}
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  transport.gates.push({ promise, resolve })
  return promise
}

vi.mock('./terminal-preview-api', () => ({
  terminalPreviewApiFor: () => ({
    connect: async () => {
      transport.log.push('connect')
      if (transport.gated.connect) {
        await gate()
      }
      return { snapshot: { data: '', cols: 80, rows: 24 }, replay: [] }
    },
    unsubscribe: async () => {
      transport.log.push('unsubscribe')
      if (transport.gated.unsubscribe) {
        await gate()
      }
      transport.log.push('unsubscribed')
    },
    ack: transport.ack,
    fit: transport.fit,
    input: transport.input,
    onData: (callback: (payload: unknown) => void) => {
      transport.listeners.add(callback)
      return () => transport.listeners.delete(callback)
    }
  })
}))

import { openOwnedPreviewConsumer, type OwnedPreviewConsumer } from './terminal-preview-ownership'

const open: OwnedPreviewConsumer[] = []

function mount(mode: 'interactive' | 'mirror'): OwnedPreviewConsumer {
  const consumer = openOwnedPreviewConsumer('pty-1', mode)
  open.push(consumer)
  return consumer
}

function releaseGate(): void {
  transport.gates.shift()?.resolve()
}

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve()
  }
}

function data(bytes: number): TerminalPreviewDataPayload {
  return { type: 'data', ptyId: 'pty-1', data: 'x'.repeat(bytes), bytes }
}

function emit(payload: TerminalPreviewDataPayload): void {
  for (const listener of transport.listeners) {
    listener(payload)
  }
}

afterEach(async () => {
  transport.gated.connect = false
  transport.gated.unsubscribe = false
  while (transport.gates.length > 0) {
    releaseGate()
  }
  for (const consumer of open.splice(0)) {
    await consumer.leave()
  }
  transport.listeners.clear()
  transport.log.length = 0
  vi.clearAllMocks()
})

describe('preview ownership', () => {
  it('connects an interactive consumer that mounts while a release is in flight, and never unsubscribes after', async () => {
    const first = mount('interactive')
    transport.gated.connect = true
    const firstConnect = first.connect()
    await flush()
    transport.gated.connect = false
    const leaving = first.leave()
    const second = mount('interactive')
    const secondConnect = second.connect()
    releaseGate()
    await firstConnect
    await leaving
    await secondConnect
    await flush()
    expect(transport.log).toEqual(['connect', 'unsubscribe', 'unsubscribed', 'connect'])
  })

  it('settles the old unsubscribe before the next consumer connects', async () => {
    const first = mount('interactive')
    await first.connect()
    transport.log.length = 0
    transport.gated.unsubscribe = true
    void first.leave()
    const second = mount('interactive')
    const secondConnect = second.connect()
    await flush()
    expect(transport.log).toEqual(['unsubscribe'])
    releaseGate()
    await secondConnect
    expect(transport.log).toEqual(['unsubscribe', 'unsubscribed', 'connect'])
  })

  it('drops the ack of a consumer that lost ownership', async () => {
    const mirror = mount('mirror')
    const received: TerminalPreviewDataPayload[] = []
    mirror.onData((payload) => received.push(payload))
    await mirror.connect()
    emit(data(10))
    emit(data(20))
    const [owned, late] = received
    if (owned?.type !== 'data' || late?.type !== 'data') {
      throw new Error('expected two data payloads')
    }
    mirror.ack(owned)
    expect(transport.ack).toHaveBeenCalledWith('pty-1', 10)

    mount('interactive')
    mirror.ack(late)
    await flush()
    expect(transport.ack).toHaveBeenCalledTimes(1)
  })

  it('unsubscribes then connects for the mirror when the interactive owner leaves, without fitting', async () => {
    const mirror = mount('mirror')
    await mirror.connect()
    const gained: boolean[] = []
    mirror.onOwnershipChange((owned) => {
      gained.push(owned)
      if (owned) {
        void mirror.connect()
      }
    })
    const interactive = mount('interactive')
    await interactive.connect()
    transport.log.length = 0

    await interactive.leave()
    await flush()
    expect(gained).toEqual([false, true])
    expect(transport.log).toEqual(['unsubscribe', 'unsubscribed', 'connect'])
    expect(transport.fit).not.toHaveBeenCalled()
  })

  it('re-establishes the subscription when a queued connect is overtaken by a fast A to B to A swap', async () => {
    const first = mount('interactive')
    await first.connect()
    transport.log.length = 0
    transport.gated.connect = true
    const inFlight = first.connect()
    await flush()
    const second = mount('interactive')
    void second.leave()
    transport.gated.connect = false
    releaseGate()
    expect(await inFlight).toEqual({ snapshot: null, replay: [] })
    await flush()
    expect(transport.log).toEqual(['connect', 'unsubscribe', 'unsubscribed'])
    await first.connect()
    expect(transport.log).toEqual(['connect', 'unsubscribe', 'unsubscribed', 'connect'])
  })

  it('skips a connect queued before the consumer yielded once it owns the pty again', async () => {
    const first = mount('interactive')
    transport.gated.connect = true
    const running = first.connect()
    await flush()
    transport.gated.connect = false
    const queued = first.connect()
    const second = mount('interactive')
    void second.leave()
    releaseGate()
    await running
    expect(await queued).toEqual({ snapshot: null, replay: [] })
    await flush()
    expect(transport.log).toEqual(['connect', 'unsubscribe', 'unsubscribed'])
  })

  it('neither delivers nor credits data that arrives while the new stream is still connecting', async () => {
    const consumer = mount('interactive')
    const received: TerminalPreviewDataPayload[] = []
    consumer.onData((payload) => received.push(payload))
    await consumer.connect()
    transport.gated.connect = true
    const refresh = consumer.connect()
    await flush()
    emit(data(10))
    transport.gated.connect = false
    releaseGate()
    await refresh
    expect(received).toEqual([])
    emit(data(5))
    const [live] = received
    if (live?.type !== 'data') {
      throw new Error('expected live data')
    }
    consumer.ack(live)
    expect(transport.ack).toHaveBeenCalledTimes(1)
    expect(transport.ack).toHaveBeenCalledWith('pty-1', 5)
  })

  it('hands a resync that arrived before the connect reply to the consumer once the reply lands', async () => {
    const consumer = mount('interactive')
    const received: TerminalPreviewDataPayload[] = []
    consumer.onData((payload) => received.push(payload))
    transport.gated.connect = true
    const connecting = consumer.connect()
    await flush()
    emit({ type: 'resync', ptyId: 'pty-1' })
    expect(received).toEqual([])
    transport.gated.connect = false
    releaseGate()
    await connecting
    expect(received).toEqual([{ type: 'resync', ptyId: 'pty-1' }])
  })
})
