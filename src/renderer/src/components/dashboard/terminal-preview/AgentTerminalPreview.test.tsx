// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'

type SendInput = (data: string) => unknown
type OpenOptions = { options: { disableStdin?: boolean } }

const mocks = vi.hoisted(() => ({
  fit: vi.fn(),
  focus: vi.fn(),
  input: vi.fn(),
  sendInputs: new Array<SendInput>(),
  openOptions: new Array<OpenOptions>()
}))

vi.mock('./transport/terminal-preview-api', () => ({
  terminalPreviewApiFor: () => ({
    connect: async () => ({
      snapshot: { cols: 80, rows: 24 },
      replay: null,
      resyncRequired: false
    }),
    onData: () => () => {},
    input: mocks.input,
    ack: async () => undefined,
    unsubscribe: async () => undefined,
    fit: mocks.fit
  })
}))
vi.mock('./transport/preview-terminal-snapshot-replay', () => ({
  replayPreviewConnectionSnapshot: () => {}
}))
vi.mock('../../standalone-terminal/open-standalone-terminal', () => ({
  openStandaloneTerminal: (args: {
    container: HTMLElement
    options: { disableStdin?: boolean }
    sendInput: (data: string) => unknown
  }) => {
    mocks.sendInputs.push(args.sendInput)
    mocks.openOptions.push({ options: args.options })
    const screen = document.createElement('div')
    screen.className = 'xterm-screen'
    args.container.appendChild(screen)
    return {
      terminal: {
        cols: 80,
        rows: 24,
        focus: mocks.focus,
        options: {},
        buffer: { active: { cursorY: 0 } }
      },
      write: () => {},
      dispose: () => {}
    }
  }
}))

import { AgentTerminalPreview } from './AgentTerminalPreview'

const FIT_DEBOUNCE_MS = 200

async function mount(mode?: 'interactive' | 'mirror'): Promise<void> {
  render(<AgentTerminalPreview ptyId="pty-1" {...(mode ? { mode } : {})} />)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(FIT_DEBOUNCE_MS + 50)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  mocks.fit.mockReset().mockResolvedValue(undefined)
  mocks.focus.mockReset()
  mocks.input.mockReset().mockResolvedValue(true)
  mocks.sendInputs.length = 0
  mocks.openOptions.length = 0
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, value: 800 })
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, value: 480 })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 400 })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 120 })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('AgentTerminalPreview mode', () => {
  it('claims the grid and focuses the terminal when interactive', async () => {
    await mount()
    expect(mocks.fit).toHaveBeenCalled()
    expect(mocks.focus).toHaveBeenCalled()
    expect(mocks.openOptions[0]?.options.disableStdin).toBeFalsy()
  })

  it('never resizes the pty, focuses the terminal or accepts stdin when mirroring', async () => {
    await mount('mirror')
    expect(mocks.openOptions).toHaveLength(1)
    expect(mocks.fit).not.toHaveBeenCalled()
    expect(mocks.focus).not.toHaveBeenCalled()
    expect(mocks.openOptions[0]?.options.disableStdin).toBe(true)
  })

  it('forwards pasted input to the pty when interactive', async () => {
    await mount()
    mocks.sendInputs[0]?.('ls')
    expect(mocks.input).toHaveBeenCalledWith('pty-1', 'ls')
  })

  it('never writes input to the pty when mirroring, even through the paste path', async () => {
    await mount('mirror')
    mocks.sendInputs[0]?.('rm -rf')
    expect(mocks.sendInputs).toHaveLength(1)
    expect(mocks.input).not.toHaveBeenCalled()
  })

  it('renders no terminal for a mirror while an interactive preview owns the pty', async () => {
    render(<AgentTerminalPreview ptyId="pty-1" />)
    render(<AgentTerminalPreview ptyId="pty-1" mode="mirror" />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FIT_DEBOUNCE_MS + 50)
    })
    expect(mocks.openOptions).toHaveLength(1)
    expect(mocks.openOptions[0]?.options.disableStdin).toBeFalsy()
  })
})
