import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { useTranslate } from '@/i18n/use-translate'
import { Label } from '../../ui/label'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { Switch } from '@/components/ui/switch'
import { getCanvasExperimentalSearchEntry } from './canvas-experimental-search'

export function CanvasExperimentalSetting({
  settings,
  updateSettings
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
}): React.JSX.Element {
  const t = useTranslate()
  const entry = getCanvasExperimentalSearchEntry()
  const enabled = settings.showCanvasButton === true
  return (
    <SearchableSetting
      title={entry.title}
      description={entry.description}
      keywords={entry.keywords}
      className="flex items-start justify-between gap-4 py-3"
      id="canvas"
    >
      <div className="min-w-0 shrink space-y-0.5">
        <Label>{entry.title}</Label>
        <p className="text-xs text-muted-foreground">{entry.description}</p>
      </div>
      <Switch
        checked={enabled}
        aria-label={t('canvas.settings.experimental.toggleLabel', 'Toggle Agents Canvas')}
        onCheckedChange={() => updateSettings({ showCanvasButton: !enabled })}
      />
    </SearchableSetting>
  )
}
