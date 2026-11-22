import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useSystemPrefersDark } from '@/hooks/theme/use-system-prefers-dark'
import { TerminalKittyKeyboardModeTracker } from '../../../../../shared/terminal/protocol/input-modes/terminal-kitty-keyboard-mode-tracker'
import { replayPreviewConnectionSnapshot } from './transport/preview-terminal-snapshot-replay'
import { useEffectiveMacOptionAsAlt } from '@/lib/keyboard-layout/use-effective-mac-option-as-alt'
import {
  buildPreviewAppearanceOptions,
  previewAdvertisesKittyKeyboard
} from '../../standalone-terminal/rendering/preview-terminal-options'
import { syncPreviewTerminalLigatures } from '../../standalone-terminal/rendering/preview-terminal-ligatures'
import { terminalPreviewUnavailableMessage } from './terminal-preview-unavailable-message'
import { usePreviewTerminalTheme } from './geometry/use-preview-terminal-theme'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import { usePluginFontLoadKey } from '@/store/plugins/appearance/plugin-fonts'
import {
  createModeGridClaim,
  focusPreviewTerminal,
  previewInputSender,
  buildModePreviewTerminalOptions,
  yieldedPreviewNotice,
  type AgentTerminalPreviewMode
} from './preview-mirror-policy'
import { createPreviewBoxFit } from './geometry/preview-terminal-box-fit'
import { openStandaloneTerminal } from '../../standalone-terminal/open-standalone-terminal'
import type { StandaloneTerminal } from '../../standalone-terminal/open-standalone-terminal'
import { openOwnedPreviewConsumer } from './transport/terminal-preview-ownership'
import { LinkActionPopover } from '@/components/link-actions/LinkActionPopover'
import { closeLinkActionRequest } from '@/components/link-actions/link-action-request'
import type { LinkActionRequest } from '@/components/link-actions/link-action-request'
import { createPreviewLinkBinding } from './links/preview-link-binding'
import { useTranslate } from '@/i18n/use-translate'
import type { Terminal } from '@xterm/xterm'
import type { DashboardCardTerminalInput } from '../../../../../shared/agent-status/presentation/dashboard-snapshot'
import type { TerminalPreviewDataPayload } from '../../../../../shared/terminal/replay/terminal-preview'
import type { DashboardPreviewLinkSource } from './links/dashboard-preview-http-actions'

const PREVIEW_SCROLLBACK_ROWS = 24
// Preview snapshots bound history; pane scrollback would only cost memory.
const PREVIEW_SCROLLBACK_BUFFER_ROWS = 1000
const FALLBACK_COLS = 80
const FALLBACK_ROWS = 24
const RESYNC_RETRY_DELAY_MS = 150

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Claim the dialog’s grid, retaining real PTY dimensions when another owner requires scaling; stream input/output through a DOM renderer without WebGL. */
export function AgentTerminalPreview({
  ptyId,
  terminalInput = null,
  className,
  onRequestClose,
  linkSource,
  onBrowserForeground,
  mode = 'interactive'
}: {
  ptyId: string
  /** Host-input facts relayed with the card; null routes bytes by client OS. */
  terminalInput?: DashboardCardTerminalInput | null
  className?: string
  onRequestClose?: () => void
  linkSource?: DashboardPreviewLinkSource
  onBrowserForeground?: () => void
  mode?: AgentTerminalPreviewMode
}): React.JSX.Element {
  const t = useTranslate()
  const containerRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const [linkRequest, setLinkRequest] = useState<LinkActionRequest | null>(null)
  const linkSourceRef = useRef(linkSource)
  const browserForegroundRef = useRef(onBrowserForeground)
  const settings = useAppStore((state) => state.settings)
  const terminalFontLoadKey = usePluginFontLoadKey(settings?.terminalFontFamily)
  const systemPrefersDark = useSystemPrefersDark()
  const macOptionAsAlt = useEffectiveMacOptionAsAlt(settings?.terminalMacOptionAsAlt)
  // Read live settings without terminal remount, PTY reconnect or snapshot repaint.
  const settingsRef = useRef(settings)
  const macOptionAsAltRef = useRef(macOptionAsAlt)
  const terminalInputRef = useRef(terminalInput)
  const onRequestCloseRef = useRef(onRequestClose)
  const { terminalTheme, terminalMode, terminalForcedColors } = usePreviewTerminalTheme(
    settings,
    systemPrefersDark
  )
  const terminalMinimumContrastRatio = settings?.terminalMinimumContrastRatio
  // A null snapshot means the serializer cannot find the PTY; show unavailable instead of a blank terminal.
  const [ptyGone, setPtyGone] = useState(false)
  const [yielded, setYielded] = useState(false)
  // Refresh committed refs in layout before xterm’s next native keydown; passive effects can miss a newly relayed input profile.
  useLayoutEffect(() => {
    linkSourceRef.current = linkSource
    browserForegroundRef.current = onBrowserForeground
    settingsRef.current = settings
    macOptionAsAltRef.current = macOptionAsAlt
    terminalInputRef.current = terminalInput
    onRequestCloseRef.current = onRequestClose
  }, [settings, macOptionAsAlt, terminalInput, onRequestClose, linkSource, onBrowserForeground])

  // Font changes retain the replay-driven fit, grid claim and input-owner reset.
  useEffect(() => {
    setPtyGone(false)
    setYielded(false)
    const container = containerRef.current
    if (!container) {
      return
    }
    let disposed = false
    let standalone: StandaloneTerminal | null = null
    let terminal: Terminal | null = null
    let offData: (() => void) | null = null
    const previewApi = openOwnedPreviewConsumer(ptyId, mode)
    const links = createPreviewLinkBinding({
      getSettings: () => settingsRef.current,
      getSource: () => linkSourceRef.current,
      onForegroundOpen: () => browserForegroundRef.current,
      request: setLinkRequest,
      sendInput: previewInputSender(mode, previewApi, ptyId)
    })
    // Why one read: the xterm's advertisement and its mirror must never disagree.
    const mountTerminalInput = terminalInputRef.current
    // Parse the same output as the pane so input policy sees the TUI’s negotiated kitty flags.
    const kittyKeyboardModes = new TerminalKittyKeyboardModeTracker({
      kittyKeyboard: previewAdvertisesKittyKeyboard(mountTerminalInput)
    })
    let refreshInFlight = false
    let ownershipEpoch = 0
    let refreshAgain = false
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    const pendingLivePayloads: Extract<TerminalPreviewDataPayload, { type: 'data' }>[] = []
    const boxFit = createPreviewBoxFit({ container, getTerminal: () => terminal })
    const gridClaim = createModeGridClaim(mode, {
      ptyId,
      container,
      getTerminal: () => terminal,
      canClaim: () => previewApi.owns()
    })
    // Box growth/shrink (window resize) changes the reachable grid.
    const boxResizeObserver =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            boxFit.schedule()
            gridClaim.schedule()
          })
    if (container.parentElement) {
      boxResizeObserver?.observe(container.parentElement)
    }
    boxResizeObserver?.observe(container)

    const writeReplayed = (chunk: string, onDone?: () => void, live = false): void => {
      standalone?.write(chunk, {
        live,
        onDone: () => {
          boxFit.schedule()
          onDone?.()
        }
      })
    }

    const writeLive = (payload: Extract<TerminalPreviewDataPayload, { type: 'data' }>): void => {
      if (!terminal) {
        pendingLivePayloads.push(payload)
        return
      }
      writeReplayed(
        payload.data,
        () => {
          if (!disposed) {
            previewApi.ack(payload)
          }
        },
        true
      )
    }

    const replayConnection = (
      connection: Awaited<ReturnType<typeof previewApi.connect>>,
      replaceExisting: boolean,
      requestRefresh: () => void
    ): void => {
      const snap = connection.snapshot!
      if (!terminal) {
        standalone = openStandaloneTerminal({
          container,
          options: buildModePreviewTerminalOptions(mode, {
            settings: settingsRef.current,
            terminalInput: mountTerminalInput,
            macOptionIsMeta: macOptionAsAltRef.current === 'true',
            theme: terminalTheme,
            appearance: { mode: terminalMode, forcedColors: terminalForcedColors },
            cols: clamp(snap.cols ?? FALLBACK_COLS, 2, 500),
            rows: clamp(snap.rows ?? FALLBACK_ROWS, 2, 200),
            scrollback: PREVIEW_SCROLLBACK_BUFFER_ROWS
          }),
          kittyKeyboardModes,
          sessionKey: ptyId,
          sendInput: links.sendInput,
          ...(linkSourceRef.current ? { linkHandlers: links.handlers } : {}),
          answersQueries: false,
          getSettings: () => settingsRef.current,
          getMacOptionAsAlt: () => macOptionAsAltRef.current,
          getTerminalInput: () => terminalInputRef.current,
          requestClose: () => onRequestCloseRef.current?.()
        })
        if (!standalone) {
          return
        }
        terminal = standalone.terminal
        terminalRef.current = terminal
        links.install(terminal)
      } else if (replaceExisting) {
        // Why: keep the old frame visible during capture, then atomically replace it once the authoritative snapshot arrives.
        terminal.resize(
          clamp(snap.cols ?? FALLBACK_COLS, 2, 500),
          clamp(snap.rows ?? FALLBACK_ROWS, 2, 200)
        )
        links.dispose()
        terminal.reset()
        links.install(terminal)
      }
      replayPreviewConnectionSnapshot({
        snapshot: snap,
        replay: connection.replay,
        kittyKeyboardModes,
        write: (chunk, live) => writeReplayed(chunk, undefined, live)
      })
      for (const payload of pendingLivePayloads.splice(0)) {
        writeLive(payload)
      }
      if (connection.resyncRequired) {
        refreshAgain = false
        // Why: sustained output can overflow every capture; delay retries so recovery cannot spin two serializations per event-loop turn.
        writeReplayed('', () => {
          if (disposed || retryTimer) {
            return
          }
          retryTimer = setTimeout(() => {
            retryTimer = null
            requestRefresh()
          }, RESYNC_RETRY_DELAY_MS)
        })
      } else if (refreshAgain) {
        refreshAgain = false
        // Queue behind every replay write so replacement never clears a half-parsed frame.
        writeReplayed('', requestRefresh)
      }
      boxFit.schedule()
      gridClaim.schedule()
      focusPreviewTerminal(mode, terminal)
    }

    const releaseTerminal = (): void => {
      links.dispose()
      standalone?.dispose()
      standalone = null
      terminal = null
      terminalRef.current = null
    }

    const setup = async (replaceExisting = false): Promise<void> => {
      if (refreshInFlight) {
        refreshAgain = true
        return
      }
      refreshInFlight = true
      const session = ownershipEpoch
      // Why: a failed or absent transport must show the unavailable message, not a blank dialog.
      const connection = await previewApi
        .connect({ scrollbackRows: PREVIEW_SCROLLBACK_ROWS })
        .catch(() => null)
      if (disposed || session !== ownershipEpoch) {
        return
      }
      if (!connection?.snapshot) {
        refreshInFlight = false
        setPtyGone(true)
        releaseTerminal()
        void previewApi.leave()
        return
      }
      refreshInFlight = false
      if (!connection.resyncRequired && retryTimer) {
        clearTimeout(retryTimer)
        retryTimer = null
      }
      replayConnection(connection, replaceExisting, () => void setup(true))
    }

    offData = previewApi.onData((payload) => {
      if (payload.ptyId !== ptyId) {
        return
      }
      if (payload.type === 'resync') {
        void setup(true)
        return
      }
      writeLive(payload)
    })

    const offOwnership = previewApi.onOwnershipChange((owned) => {
      ownershipEpoch += 1
      gridClaim.renew()
      if (owned) {
        setYielded(false)
        setPtyGone(false)
        void setup()
        return
      }
      refreshInFlight = false
      refreshAgain = false
      if (retryTimer) {
        clearTimeout(retryTimer)
        retryTimer = null
      }
      pendingLivePayloads.length = 0
      releaseTerminal()
      setYielded(true)
    })

    if (previewApi.owns()) {
      void setup()
    } else {
      setYielded(true)
    }

    return () => {
      disposed = true
      offOwnership()
      offData?.()
      boxFit.dispose()
      if (retryTimer) {
        clearTimeout(retryTimer)
      }
      gridClaim.dispose()
      boxResizeObserver?.disconnect()
      releaseTerminal()
      void previewApi.leave()
    }
  }, [
    ptyId,
    mode,
    terminalTheme,
    terminalMode,
    terminalForcedColors,
    terminalMinimumContrastRatio,
    settings?.terminalFontSize,
    settings?.terminalFontFamily,
    settings?.terminalFontWeight,
    settings?.terminalFontWeightBold,
    settings?.terminalLineHeight,
    settings?.terminalLigatures
  ])

  // Apply appearance and OS Option-as-Alt changes without reconnecting the PTY or repainting its snapshot.
  useEffect(() => {
    const terminal = terminalRef.current
    if (!terminal) {
      return
    }
    Object.assign(
      terminal.options,
      buildPreviewAppearanceOptions(settings, macOptionAsAlt === 'true', terminalForcedColors)
    )
    syncPreviewTerminalLigatures(terminal, settings)
  }, [settings, terminalFontLoadKey, macOptionAsAlt, terminalForcedColors])

  const hidden = ptyGone || yielded
  return (
    // Fix the box to the viewport so snapshot geometry cannot resize the dialog; fit/clip the true PTY frame at its cursor end.
    <div
      data-agent-terminal-preview
      className={cn(
        'relative h-[calc(100vh-140px)] w-full overflow-hidden bg-background p-1.5',
        className
      )}
      style={terminalTheme?.background ? { backgroundColor: terminalTheme.background } : undefined}
    >
      {linkRequest ? (
        <LinkActionPopover
          request={linkRequest}
          onClose={(dismissed) =>
            setLinkRequest((current) => closeLinkActionRequest(current, dismissed))
          }
          onOpenSettings={onBrowserForeground ?? null}
        />
      ) : null}
      {hidden ? (
        <div className="absolute inset-0 flex items-center justify-center px-2.5 py-8 text-center text-[11px] text-muted-foreground">
          {yielded
            ? yieldedPreviewNotice(mode, t)
            : terminalPreviewUnavailableMessage({ ptyId }, t)}
        </div>
      ) : null}
      <div
        aria-hidden={hidden || undefined}
        className={cn('flex h-full w-full items-end overflow-hidden', hidden && 'invisible')}
      >
        <div ref={containerRef} className="origin-bottom-left" />
      </div>
    </div>
  )
}
