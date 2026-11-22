import type { Terminal } from '@xterm/xterm'
import { buildPreviewTerminalOptions } from '../../standalone-terminal/rendering/preview-terminal-options'
import { createPreviewGridClaim } from './geometry/preview-grid-claim'
import type { Translate } from '@/i18n/use-translate'

export type AgentTerminalPreviewMode = 'interactive' | 'mirror'

type GridClaimArgs = Parameters<typeof createPreviewGridClaim>[0]

/** A mirror only watches: it must not resize the pty for its box, so it gets a claim that does nothing. */
export function createModeGridClaim(
  mode: AgentTerminalPreviewMode,
  args: GridClaimArgs
): ReturnType<typeof createPreviewGridClaim> & { renew: () => void } {
  const make = (): ReturnType<typeof createPreviewGridClaim> =>
    mode === 'mirror' ? { schedule: () => {}, dispose: () => {} } : createPreviewGridClaim(args)
  let claim = make()
  return {
    schedule: () => claim.schedule(),
    dispose: () => claim.dispose(),
    // Losing the pty releases main's claim, so the next ownership must request its size again.
    renew: () => {
      claim.dispose()
      claim = make()
    }
  }
}

/** The line a yielded preview shows in place of its terminal. */
export function yieldedPreviewNotice(mode: AgentTerminalPreviewMode, t: Translate): string {
  return mode === 'mirror'
    ? t('canvas.live.yieldedToDashboard', 'Shown in the agent dashboard')
    : t('canvas.live.yieldedToOtherView', 'Open in another view')
}

/** A mirror must not steal keyboard focus from the canvas. */
export function focusPreviewTerminal(mode: AgentTerminalPreviewMode, terminal: Terminal): void {
  if (mode === 'interactive') {
    terminal.focus()
  }
}

/** A mirror swallows keystrokes at the terminal, so none can reach the pty. */
export function buildModePreviewTerminalOptions(
  mode: AgentTerminalPreviewMode,
  args: Parameters<typeof buildPreviewTerminalOptions>[0]
): ReturnType<typeof buildPreviewTerminalOptions> {
  const options = buildPreviewTerminalOptions(args)
  return mode === 'mirror' ? { ...options, disableStdin: true } : options
}

/** Paste and link paths call sendInput directly, bypassing disableStdin, so a mirror's sender writes nothing. */
export function previewInputSender(
  mode: AgentTerminalPreviewMode,
  previewApi: { input: (ptyId: string, data: string) => Promise<boolean> },
  ptyId: string
): (data: string) => boolean | Promise<boolean> {
  return mode === 'mirror' ? () => false : (data) => previewApi.input(ptyId, data)
}
