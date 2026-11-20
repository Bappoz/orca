import { shouldShowCanvasButton } from '@/components/sidebar/chrome/canvas-nav-visibility'
import { useAppStore } from '@/store/index'
import type { TopLevelView } from '../../../../shared/ui-chrome/ui-chrome-types'

export function createOpenCanvasShortcut(
  activeView: TopLevelView,
  claim: (action: 'view.canvas', run: () => void) => boolean
): () => boolean {
  return () => {
    const store = useAppStore.getState()
    return (
      activeView !== 'settings' &&
      shouldShowCanvasButton(store.settings) &&
      claim('view.canvas', store.openCanvasPage)
    )
  }
}
