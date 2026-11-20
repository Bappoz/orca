import type { CanvasActor } from '../../../shared/canvas/canvas-ops'
import type { OrcaRuntimeService } from '../orca-runtime'
import type { RpcContext } from '../rpc/core'
import { sessionCallerOf } from '../orchestration/addressing/orchestration-caller-identity'

import { isPersonCaller } from '../rpc/methods/orchestration/access/worker-approval-access'

export type CanvasActorContext = Pick<
  RpcContext,
  | 'caller'
  | 'orchestrationCaller'
  | 'orchestrationCompatibilityEvidence'
  | 'clientKind'
  | 'clientCapabilities'
> & { runtime: Pick<OrcaRuntimeService, 'verifyOrchestrationCompatibilityCaller'> }

/**
 * A verified agent session or terminal supplies the agent author. Desktop IPC, a paired phone,
 * and a paired window with the person-approvals capability qualify as users under isPersonCaller.
 * Unverified callers get CLI authorship and may only create.
 */
export function resolveCanvasActor(
  context: CanvasActorContext,
  from: string | undefined
): CanvasActor {
  // Resolved at dispatch from verified session evidence; a paired Orca's peer caller is no agent here.
  const session = sessionCallerOf(context.orchestrationCaller)
  if (session) {
    return { kind: 'agent', id: session.paneKey ?? session.address, label: null }
  }
  if (!context.orchestrationCaller && isPersonCaller(context)) {
    return { kind: 'user' }
  }
  const attested = context.runtime.verifyOrchestrationCompatibilityCaller(
    context.orchestrationCompatibilityEvidence
  )
  if (attested && (from === undefined || attested.terminalHandle === from)) {
    return { kind: 'agent', id: attested.paneKey, label: null }
  }
  return { kind: 'cli' }
}
