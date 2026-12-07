type SelectedNode = { id: string; data: unknown }

export type CanvasLiveKeyAction =
  | { kind: 'open'; nodeId: string }
  | { kind: 'browser'; nodeId: string }
  | { kind: 'edit'; nodeId: string }
  | { kind: 'close' }

function dataKind(data: unknown): unknown {
  return typeof data === 'object' && data !== null && 'kind' in data ? data.kind : undefined
}

function isAgentData(data: unknown): boolean {
  return dataKind(data) === 'agent'
}

function isEditableItemData(data: unknown): boolean {
  const kind = dataKind(data)
  return kind === 'note' || kind === 'text' || kind === 'arrow'
}

/** Enter opens the one selected agent or browser card, or edits the focused selected note/text (or the only
 *  selected one); Esc returns a live card to its preview. The caller has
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
  const focusedId =
    event.target instanceof Element
      ? event.target.closest<HTMLElement>('.react-flow__node')?.dataset.id
      : undefined
  const [only] = selected
  // A focused node owns the key; only without one does the single selection stand in.
  const editable = focusedId
    ? selected.find((node) => node.id === focusedId)
    : selected.length === 1
      ? only
      : undefined
  if (editable && isEditableItemData(editable.data)) {
    return { kind: 'edit', nodeId: editable.id }
  }
  if (selected.length === 1 && editable && dataKind(editable.data) === 'browser') {
    return { kind: 'browser', nodeId: editable.id }
  }
  return selected.length === 1 && only && isAgentData(only.data)
    ? { kind: 'open', nodeId: only.id }
    : null
}
