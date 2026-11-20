import type { SettingsSearchEntry } from '../search/settings-search'
import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from '../search/settings-search-keywords'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'

export const getCanvasExperimentalSearchEntry = createLocalizedCatalog((): SettingsSearchEntry => ({
  title: translate('canvas.settings.experimental.title', 'Agents Canvas'),
  description: translate(
    'canvas.settings.experimental.description',
    'Adds a Canvas entry to the left sidebar: boards where Runs, agents and notes share one infinite surface.'
  ),
  keywords: [
    ...translateSearchKeyword(
      'auto.components.settings.experimental.search.0d24759f14',
      'experimental'
    ),
    ...translateSearchKeyword('canvas.settings.experimental.keywordCanvas', 'canvas'),
    ...translateSearchKeyword('canvas.settings.experimental.keywordBoard', 'board'),
    ...translateSearchKeyword('canvas.settings.experimental.keywordWhiteboard', 'whiteboard')
  ],
  targetSectionId: 'canvas'
}))
