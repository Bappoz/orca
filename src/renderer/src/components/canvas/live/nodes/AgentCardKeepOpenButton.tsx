import React from 'react'
import { Pin } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import {
  setWorkerKeptOpen,
  useWorkerAutoClose
} from '@/runtime/agent-orchestration/worker-auto-close'
import { FooterButton } from './AgentCardFooterButton'

const LOCAL = { kind: 'local' } as const

/** Owns the auto-close subscription, so its status refetches and per-second clock re-render only this button. */
export const AgentCardKeepOpenButton = React.memo(function AgentCardKeepOpenButton({
  paneKey
}: {
  paneKey: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const subject = React.useMemo(() => ({ paneKey }), [paneKey])
  const { state } = useWorkerAutoClose(LOCAL, subject, paneKey, true)
  if (!state) {
    return null
  }
  const kept = state.kept === true
  return (
    <FooterButton
      label={t('components.orchestration.workerAutoClose.keepOpen', 'Keep open')}
      pressed={kept}
      onClick={() => {
        const keep = !kept
        const failed = (description?: string): void => {
          toast.error(
            t('canvas.live.keepOpenFailed', 'Orca couldn’t change keep open.'),
            description ? { description } : undefined
          )
        }
        setWorkerKeptOpen(LOCAL, subject, keep).then(
          // The host refuses a keep once a release was admitted meanwhile, and answers without a state.
          (next) => (keep && next?.kept !== true ? failed() : undefined),
          (error) => failed(error instanceof Error ? error.message : undefined)
        )
      }}
    >
      <Pin className="size-4" />
    </FooterButton>
  )
})
