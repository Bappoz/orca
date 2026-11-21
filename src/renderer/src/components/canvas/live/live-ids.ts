import type { CanvasTarget } from '../../../../../shared/canvas/canvas-model'

/** Ids of the derived live layer (D7). Agent nodes use the pane key itself, which has exactly one
 *  ':'; task ids always have at least two, so the two families never collide. */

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

/** A pane key's stable leaf (`${tabId}:${leafId}`); a key without a tab part is its own leaf.
 *  Moving a pane to another tab changes its key, not its leaf. */
export function leafOf(paneKey: string): string {
  return paneKey.slice(paneKey.indexOf(':') + 1)
}

/** One terminal across tab moves, and never confused with a pane of the same leaf on another host. */
export function paneIdentity(target: CanvasTarget, paneKey: string): string {
  return `${canvasTargetKey(target)}|${leafOf(paneKey)}`
}
