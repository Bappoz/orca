import type { CanvasTarget } from '../../../../../shared/canvas/canvas-model'
import { canvasTargetKey } from '../../../../../shared/canvas/canvas-pane-identity'

export {
  canvasTargetKey,
  leafOf,
  paneIdentity
} from '../../../../../shared/canvas/canvas-pane-identity'

/** Ids of the derived live layer (D7). A local agent node uses the pane key itself, which has
 *  exactly one ':'; a remote one prefixes its host with '|' (agentNodeId); task ids always have at
 *  least two ':' and no '|', so the families never collide. */

/** A bound Run's key in the live store, and its frame node's id. */
export function runKey(target: CanvasTarget, runId: string): string {
  return `run:${canvasTargetKey(target)}:${runId}`
}

export function taskNodeId(target: CanvasTarget, runId: string, taskId: string): string {
  return `${canvasTargetKey(target)}:${runId}:${taskId}`
}

/** An agent card's node id, also its pin key: local panes keep the bare pane key (pins saved before
 *  hosts were told apart still apply), a remote pane is scoped to its host so the same pane key on
 *  two hosts is two nodes. */
export function agentNodeId(target: CanvasTarget, paneKey: string): string {
  return target.kind === 'local' ? paneKey : `${canvasTargetKey(target)}|${paneKey}`
}
