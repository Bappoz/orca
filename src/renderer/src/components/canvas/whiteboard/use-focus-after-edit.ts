import React from 'react'

/** When an edit ends and focus has dropped to the page body (its textarea or dialog unmounted),
 *  puts it on the node, or the canvas root if the node is gone, so canvas shortcuts keep working. */
export function useFocusAfterEdit(
  root: React.RefObject<HTMLElement | null>,
  editing: boolean
): void {
  const wasEditing = React.useRef(editing)
  React.useEffect(() => {
    const ended = wasEditing.current && !editing
    wasEditing.current = editing
    const active = document.activeElement
    if (!ended || (active && active !== document.body)) {
      return
    }
    const node = root.current?.closest<HTMLElement>('.react-flow__node')
    const canvas = root.current?.closest<HTMLElement>('.react-flow')
    ;(node ?? canvas)?.focus()
  }, [editing, root])
}
