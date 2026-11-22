type SelectedNode = { id: string; data: unknown }

export type CanvasLiveKeyAction = { kind: 'open'; nodeId: string } | { kind: 'close' }

function isAgentData(data: unknown): boolean {
  return typeof data === 'object' && data !== null && 'kind' in data && data.kind === 'agent'
}

/** Enter opens the one selected agent card; Esc returns a live card to its preview. The caller has
 *  already refused events from the terminal or any editable field (canvasShortcutAllowed). */
export function canvasLiveKeyAction(
  event: KeyboardEvent,
  selected: readonly SelectedNode[],
  live: { nodeId: string } | null
): CanvasLiveKeyAction | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
    return null
  }
  if (event.key === 'Escape') {
    return live ? { kind: 'close' } : null
  }
  if (event.key !== 'Enter') {
    return null
  }
  // Enter on a focused control is that control's activation, not a Focus request.
  if (event.target instanceof Element && event.target.closest('button, a, [role="button"]')) {
    return null
  }
  const [only] = selected
  return selected.length === 1 && only && isAgentData(only.data)
    ? { kind: 'open', nodeId: only.id }
    : null
}
