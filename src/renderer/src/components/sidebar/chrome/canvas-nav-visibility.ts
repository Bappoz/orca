import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'

/** Canvas is opt-in while it is experimental: only an explicit `true` shows its entry. */
export function shouldShowCanvasButton(
  settings: Partial<Pick<GlobalSettings, 'showCanvasButton'>> | null | undefined
): boolean {
  return settings?.showCanvasButton === true
}
