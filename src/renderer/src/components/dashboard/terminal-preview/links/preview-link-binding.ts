import type { Terminal } from '@xterm/xterm'
import type { PreviewTerminalLinkHandler } from '../../../standalone-terminal/rendering/preview-terminal-links'
import { installDashboardPreviewLinkInteraction } from './dashboard-preview-link-interaction'

type LinkDeps = Parameters<typeof installDashboardPreviewLinkInteraction>[1]

/** Re-installs link handling on each (re)created xterm while one handler object serves the terminal for its whole life. */
export function createPreviewLinkBinding(deps: Omit<LinkDeps, 'defaultHandlers'>): {
  install: (terminal: Terminal | null) => void
  dispose: () => void
  handlers: (defaults: PreviewTerminalLinkHandler) => PreviewTerminalLinkHandler
  sendInput: (data: string) => boolean | Promise<boolean>
} {
  let defaults: PreviewTerminalLinkHandler | undefined
  let interaction: ReturnType<typeof installDashboardPreviewLinkInteraction> | null = null
  return {
    install: (terminal) => {
      if (terminal && deps.getSource()) {
        interaction = installDashboardPreviewLinkInteraction(terminal, {
          ...deps,
          defaultHandlers: defaults
        })
      }
    },
    dispose: () => {
      interaction?.dispose()
      interaction = null
    },
    handlers: (next) => {
      defaults = next
      return {
        activate: (event, uri, range) => interaction?.handlers.activate(event, uri, range),
        hover: (event, uri, range) => interaction?.handlers.hover?.(event, uri, range),
        leave: (event, uri, range) => interaction?.handlers.leave?.(event, uri, range)
      }
    },
    sendInput: (data) => (interaction ? interaction.sendInput(data) : deps.sendInput(data))
  }
}
