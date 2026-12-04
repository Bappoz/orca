import { useContext } from 'react'
import { ConfirmationDialogContext } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useTranslate } from '@/i18n/use-translate'

let acknowledged = false

export function useBrowserSnapshotPermission() {
  const confirm = useContext(ConfirmationDialogContext)
  const t = useTranslate()
  return async (): Promise<boolean> => {
    if (acknowledged) {
      return true
    }
    if (!confirm) {
      return false
    }
    acknowledged = await confirm({
      title: t('canvas.browser.snapshotPrivacyTitle', 'Save a browser snapshot?'),
      description: t(
        'canvas.browser.snapshotPrivacyBody',
        'The image is stored with the board and can include private information visible on the page.'
      ),
      confirmLabel: t('canvas.browser.saveSnapshot', 'Save snapshot')
    })
    return acknowledged
  }
}
