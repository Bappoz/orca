import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { ITheme } from '@xterm/xterm'
import { composeActiveTerminalTheme } from '@/components/terminal-pane/appearance/terminal-appearance'
import {
  resolveEffectiveTerminalAppearance,
  terminalSettingsUnderForcedColors
} from '@/lib/terminal/appearance/terminal-theme'
import { useForcedColorsPalette } from '@/hooks/theme/use-forced-colors-palette'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'

/** The theme is compared by value: settings arrive as cloned snapshots and a new identity would reconnect the PTY. */
export function usePreviewTerminalTheme(
  settings: GlobalSettings | null,
  systemPrefersDark: boolean
): { terminalTheme: ITheme | null; terminalMode: 'dark' | 'light'; terminalForcedColors: boolean } {
  const forcedColors = useForcedColorsPalette()
  const {
    terminalTheme: composedTheme,
    terminalMode,
    terminalForcedColors
  } = useMemo(() => {
    if (!settings) {
      return { terminalTheme: null, terminalMode: 'dark' as const, terminalForcedColors: false }
    }
    const appearance = resolveEffectiveTerminalAppearance(settings, systemPrefersDark, forcedColors)
    const theme = composeActiveTerminalTheme(
      appearance.theme,
      terminalSettingsUnderForcedColors(settings, appearance)
    )
    return {
      terminalTheme: theme,
      terminalMode: appearance.mode,
      terminalForcedColors: appearance.forcedColors
    }
  }, [settings, systemPrefersDark, forcedColors])
  // Settings arrive as cloned snapshots; compare theme values before reconnecting.
  const retainTheme = useShallow((theme: ITheme | null) => theme)
  const terminalTheme = retainTheme(composedTheme)
  return { terminalTheme, terminalMode, terminalForcedColors }
}
