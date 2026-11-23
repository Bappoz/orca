// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  listeners: new Set<(payload: unknown) => void>(),
  fit: vi.fn(),
  ack: vi.fn(),
  writes: new Array<string>()
}))

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (key: string) => key
}))
vi.mock('./transport/terminal-preview-api', () => ({
  terminalPreviewApiFor: () => ({
    connect: async () => ({
      snapshot: { cols: 80, rows: 24 },
      replay: null,
      resyncRequired: false
    }),
    onData: (callback: (payload: unknown) => void) => {
      mocks.listeners.add(callback)
      return () => mocks.listeners.delete(callback)
    },
    input: vi.fn(),
    ack: mocks.ack,
    unsubscribe: async () => undefined,
    fit: mocks.fit
  })
}))
vi.mock('./transport/preview-terminal-snapshot-replay', () => ({
  replayPreviewConnectionSnapshot: () => {}
}))
vi.mock('../../standalone-terminal/open-standalone-terminal', () => ({
  openStandaloneTerminal: (args: { container: HTMLElement }) => {
    const screen = document.createElement('div')
    screen.className = 'xterm-screen'
    args.container.appendChild(screen)
    return {
      terminal: {
        cols: 80,
        rows: 24,
        focus: () => {},
        options: {},
        buffer: { active: { cursorY: 0 } }
      },
      write: (chunk: string, opts?: { onDone?: () => void }) => {
        mocks.writes.push(chunk)
        opts?.onDone?.()
      },
      dispose: () => {}
    }
  }
}))

import { AgentTerminalPreview } from './AgentTerminalPreview'

async function settle(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  mocks.fit.mockReset().mockResolvedValue(undefined)
  mocks.ack.mockReset().mockResolvedValue(undefined)
  mocks.writes.length = 0
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, value: 800 })
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, value: 480 })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 400 })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 120 })
})

afterEach(() => {
  cleanup()
  mocks.listeners.clear()
  vi.useRealTimers()
})

describe('AgentTerminalPreview ownership handover', () => {
  it('writes and acks live output after a mirror regains the pty', async () => {
    render(<AgentTerminalPreview ptyId="pty-1" mode="mirror" />)
    const dialog = render(<AgentTerminalPreview ptyId="pty-1" />)
    await settle()
    dialog.unmount()
    await settle()
    for (const listener of mocks.listeners) {
      listener({ type: 'data', ptyId: 'pty-1', data: 'later', bytes: 5 })
    }
    await settle()
    expect(mocks.writes.filter((chunk) => chunk === 'later')).toHaveLength(1)
    expect(mocks.ack).toHaveBeenCalledTimes(1)
  })

  it('claims the grid again when an interactive preview regains the pty', async () => {
    render(<AgentTerminalPreview ptyId="pty-1" />)
    await settle()
    const second = render(<AgentTerminalPreview ptyId="pty-1" />)
    await settle()
    expect(mocks.fit).toHaveBeenCalledTimes(2)
    second.unmount()
    await settle()
    expect(mocks.fit).toHaveBeenCalledTimes(3)
  })

  it('tells a yielded interactive preview to open another view, not the dashboard', async () => {
    const first = render(<AgentTerminalPreview ptyId="pty-1" />)
    render(<AgentTerminalPreview ptyId="pty-1" />)
    await settle()
    expect(first.container.textContent).toBe('canvas.live.yieldedToOtherView')
  })

  it('tells a yielded mirror that the agent dashboard shows the terminal', async () => {
    const mirror = render(<AgentTerminalPreview ptyId="pty-1" mode="mirror" />)
    render(<AgentTerminalPreview ptyId="pty-1" />)
    await settle()
    expect(mirror.container.textContent).toBe('canvas.live.yieldedToDashboard')
  })
})
