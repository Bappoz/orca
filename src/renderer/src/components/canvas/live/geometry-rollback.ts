type Restorer = (ids: ReadonlySet<string>) => void

const restorers = new Map<string, Restorer>()
// Per node, the gestures that hold it, oldest first; the newest owns it.
const holders = new Map<string, Map<string, number[]>>()
let lastToken = 0

/** The board's surface registers how to put nodes back to the authoritative board. */
export function registerGeometryRestorer(boardId: string, restorer: Restorer): () => void {
  restorers.set(boardId, restorer)
  return () => {
    if (restorers.get(boardId) === restorer) {
      restorers.delete(boardId)
      holders.delete(boardId)
    }
  }
}

/** A gesture (drag or resize) claims the nodes it changes when it starts, so an earlier failed
 *  write cannot restore them mid-gesture. Pass the gesture's token again to add nodes to it. */
export function claimGeometry(
  boardId: string,
  nodeIds: Iterable<string>,
  token: number = ++lastToken
): number {
  const byNode = holders.get(boardId) ?? new Map<string, number[]>()
  for (const id of nodeIds) {
    const stack = byNode.get(id) ?? []
    byNode.set(id, [...stack.filter((held) => held !== token), token])
  }
  holders.set(boardId, byNode)
  return token
}

function release(boardId: string, token: number): string[] {
  const byNode = holders.get(boardId)
  const owned: string[] = []
  for (const [id, stack] of byNode ?? []) {
    if (!stack.includes(token)) {
      continue
    }
    if (stack.at(-1) === token) {
      owned.push(id)
    }
    const rest = stack.filter((held) => held !== token)
    if (rest.length > 0) {
      byNode?.set(id, rest)
    } else {
      byNode?.delete(id)
    }
  }
  return owned
}

/** The write succeeded: it supersedes every older gesture on these nodes, whose later failure must
 *  not restore over it. */
export function settleGeometry(boardId: string, token: number): void {
  for (const [id, stack] of holders.get(boardId) ?? []) {
    const at = stack.indexOf(token)
    if (at !== -1) {
      holders.get(boardId)?.set(id, stack.slice(at))
    }
  }
  release(boardId, token)
}

/** The gesture was cancelled without a write: its nodes go back to the older gesture, if any. */
export function releaseGeometry(boardId: string, token: number): void {
  release(boardId, token)
}

/** A failed write: restore only the nodes this gesture still owns, from the latest board. */
export function rollbackGeometry(boardId: string, token: number): void {
  const ids = release(boardId, token)
  if (ids.length > 0) {
    restorers.get(boardId)?.(new Set(ids))
  }
}
