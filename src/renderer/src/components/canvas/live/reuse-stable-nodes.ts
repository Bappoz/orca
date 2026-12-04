import type { Node } from '@xyflow/react'

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function equalRecord(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
  compareTarget: boolean
): boolean {
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => {
      const x = a[key]
      const y = b[key]
      return (
        Object.is(x, y) ||
        (compareTarget &&
          key === 'target' &&
          isPlainObject(x) &&
          isPlainObject(y) &&
          equalRecord(x, y, false))
      )
    })
  )
}

/** Ink points are the one list in node data; a board snapshot brings equal ones in new arrays. */
function listEqual(a: unknown, b: unknown): boolean {
  if (!Array.isArray(a) || !Array.isArray(b)) {
    return Object.is(a, b)
  }
  return a.length === b.length && a.every((value, index) => listEqual(value, b[index]))
}

/** Node data is flat except for small records (summary, target), compared one level down, and lists. */
function dataEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => {
      const x = a[key]
      const y = b[key]
      return (
        listEqual(x, y) ||
        (isPlainObject(x) && isPlainObject(y) && equalRecord(x, y, key === 'source'))
      )
    })
  )
}

function sameNode(a: Node, b: Node): boolean {
  return (
    a.type === b.type &&
    a.position.x === b.position.x &&
    a.position.y === b.position.y &&
    a.parentId === b.parentId &&
    a.hidden === b.hidden &&
    a.width === b.width &&
    a.height === b.height &&
    dataEqual(a.data, b.data)
  )
}

/** Keeps React Flow's node objects (and so memoised node components) when a rebuild changed
 *  nothing about them; carries selection, and leaves a node mid-drag where the pointer has it. */
export function reuseStableNodes<N extends Node>(previous: N[], next: N[]): N[] {
  const previousById = new Map(previous.map((node) => [node.id, node]))
  let reusedAll = previous.length === next.length
  const merged = next.map((node, index) => {
    const before = previousById.get(node.id)
    if (before && (before.dragging || sameNode(before, node))) {
      reusedAll &&= previous[index] === before
      return before
    }
    reusedAll = false
    return before?.selected ? { ...node, selected: true } : node
  })
  return reusedAll ? previous : merged
}
