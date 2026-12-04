import type { CanvasTarget } from './canvas-model'

export function canvasTargetKey(target: CanvasTarget): string {
  return target.kind === 'local' ? 'local' : `env:${target.environmentId}`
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
