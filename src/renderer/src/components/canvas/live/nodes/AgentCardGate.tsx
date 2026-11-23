import React from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { SecuritySurface } from '@/components/ui/security-surface'
import { useTranslate } from '@/i18n/use-translate'
import { refreshPendingGates, removePendingGate, usePendingGates } from '../pending-gates'
import { unwrapRuntimeRpcResult } from '@/runtime/rpc/calls/runtime-rpc-result'
import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../../../../../shared/orchestration/orchestration-runtime-capabilities'

export function AgentCardGate({
  runId,
  taskId
}: {
  runId: string
  taskId: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const gates = usePendingGates(runId)
  const [busy, setBusy] = React.useState(false)
  const gate = gates.find((item) => item.task_id === taskId)
  if (!gate) {
    return null
  }
  let options: string[] = []
  try {
    const parsed: unknown = JSON.parse(gate.options)
    if (Array.isArray(parsed) && parsed.every((option) => typeof option === 'string')) {
      options = parsed
    }
  } catch {
    /* A malformed option list falls back to the standard decisions. */
  }
  const choices = options.length
    ? options.map((value) => ({ value, label: value }))
    : [
        { value: 'Approve', label: t('canvas.live.gateApprove', 'Approve') },
        { value: 'Deny', label: t('canvas.live.gateDeny', 'Deny') }
      ]
  return (
    <SecuritySurface>
      <div className="flex flex-col gap-1 rounded-md border border-border p-2">
        <p className="break-words">{gate.question}</p>
        <div className="flex flex-wrap gap-1">
          {choices.map((choice) => (
            <Button
              key={choice.value}
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void resolveGate(
                  runId,
                  gate.id,
                  choice.value,
                  t('canvas.live.gateRefused', 'Orca couldn’t resolve the gate.'),
                  setBusy
                )
              }
            >
              {choice.label}
            </Button>
          ))}
        </div>
      </div>
    </SecuritySurface>
  )
}

async function resolveGate(
  runId: string,
  gateId: string,
  resolution: string,
  message: string,
  setBusy: (busy: boolean) => void
): Promise<void> {
  setBusy(true)
  try {
    const response = await window.api.runtime.call({
      method: 'orchestration.gateResolve',
      params: { id: gateId, resolution, run: runId },
      orchestration: {
        contractVersion: ORCHESTRATION_CONTRACT_VERSION,
        requestId: createNonSecureContextUuid()
      }
    })
    unwrapRuntimeRpcResult(response)
    removePendingGate(runId, gateId)
  } catch (error) {
    toast.error(message, {
      description: error instanceof Error ? error.message : String(error)
    })
    void refreshPendingGates(runId)
  } finally {
    setBusy(false)
  }
}
