import type { CanvasTarget } from '../../../../../shared/canvas/canvas-model'

/** Ids of the derived live layer (D7). A local agent node uses the pane key itself, which has
 *  exactly one ':'; a remote one prefixes its host with '|' (agentNodeId); task ids always have at
 *  least two ':' and no '|', so the families never collide. */

export function canvasTargetKey(target: CanvasTarget): string {
  return target.kind === 'local' ? 'local' : `env:${target.environmentId}`
}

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

/** A pane key's stable leaf (`${tabId}:${leafId}`); a key without a tab part is its own leaf.
 *  Moving a pane to another tab changes its key, not its leaf. */
export function leafOf(paneKey: string): string {
  return paneKey.slice(paneKey.indexOf(':') + 1)
}

/** One terminal across tab moves, and never confused with a pane of the same leaf on another host. */
export function paneIdentity(target: CanvasTarget, paneKey: string): string {
  return `${canvasTargetKey(target)}|${leafOf(paneKey)}`
}
