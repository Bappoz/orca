import { toast } from 'sonner'
import { z } from 'zod'
import { translate } from '@/i18n/i18n'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../shared/identifiers/non-secure-context-uuid'
import { unwrapRuntimeRpcResult } from '@/runtime/rpc/calls/runtime-rpc-result'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../../shared/orchestration/orchestration-runtime-capabilities'

const WorkerReleaseReceipt = z.object({
  state: z.string().nullish(),
  recovery: z.string().nullish(),
  reason: z.string().nullish(),
  lastError: z.string().nullish()
})

/** The host's own worker-release: it archives and closes only a proven worker and says what it kept. */
export async function releaseOrchestrationWorker(dispatchId: string): Promise<void> {
  try {
    const response = await window.api.runtime.call({
      method: 'orchestration.workerRelease',
      params: { dispatch: dispatchId },
      orchestration: {
        contractVersion: ORCHESTRATION_CONTRACT_VERSION,
        requestId: createBrowserUuid()
      }
    })
    const receipt = WorkerReleaseReceipt.safeParse(unwrapRuntimeRpcResult(response))
    const data = receipt.success ? receipt.data : null
    const state = data?.state
    if (state === 'released' || state === 'already_released') {
      return
    }
    if (state === 'release_pending') {
      // The host is still closing it and says when it retries; that is not a failure.
      toast.info(
        data?.recovery ?? translate('canvas.live.releasePending', 'The worker is still closing.'),
        data?.lastError ? { description: data.lastError } : undefined
      )
      return
    }
    notReleased(data ? (data.lastError ?? data.reason ?? data.recovery ?? null) : null)
  } catch (error) {
    notReleased(error instanceof Error ? error.message : String(error))
  }
}

function notReleased(reason: string | null): void {
  toast.error(
    translate('canvas.live.releaseRefused', 'Orca couldn’t release the worker.'),
    reason ? { description: reason } : undefined
  )
}
