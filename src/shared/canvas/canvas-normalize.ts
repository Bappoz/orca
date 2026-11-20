import {
  CANVAS_MAX_ITEMS_PER_BOARD,
  CanvasBoardShellSchema,
  CanvasItemSchema,
  CanvasRunBindingSchema,
  type CanvasBoard,
  type CanvasItem,
  type CanvasRunBinding
} from './canvas-model'

/**
 * Reads `canvasBoards` from a profile without trusting it: a board whose shell is invalid is
 * dropped, and otherwise only its invalid items and run bindings are (an unknown kind from a newer
 * build, a missing field, text over the limit). `dropped` counts what was lost so the caller can
 * rewrite the profile.
 */
export function normalizePersistedCanvasBoards(value: unknown): {
  boards: CanvasBoard[]
  dropped: number
} {
  if (!Array.isArray(value)) {
    return { boards: [], dropped: 0 }
  }
  const boards: CanvasBoard[] = []
  const seenBoards = new Set<string>()
  let dropped = 0
  for (const candidate of value) {
    const shell = CanvasBoardShellSchema.safeParse(candidate)
    if (!shell.success || seenBoards.has(shell.data.id)) {
      dropped += 1
      continue
    }
    seenBoards.add(shell.data.id)
    const runs = keepValid(field(candidate, 'runs'), (entry) =>
      CanvasRunBindingSchema.safeParse(entry)
    )
    const items = keepValid(
      field(candidate, 'items'),
      (entry) => CanvasItemSchema.safeParse(entry),
      (item) => item.id
    )
    const kept = items.kept.slice(0, CANVAS_MAX_ITEMS_PER_BOARD)
    dropped += runs.dropped + items.dropped + (items.kept.length - kept.length)
    boards.push({ ...shell.data, runs: runs.kept, items: kept })
  }
  return { boards, dropped }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function field(value: unknown, name: string): unknown {
  return isRecord(value) ? value[name] : undefined
}

function keepValid<T extends CanvasItem | CanvasRunBinding>(
  value: unknown,
  parse: (entry: unknown) => { success: true; data: T } | { success: false },
  key?: (entry: T) => string
): { kept: T[]; dropped: number } {
  if (!Array.isArray(value)) {
    return { kept: [], dropped: value === undefined ? 0 : 1 }
  }
  const kept: T[] = []
  const seen = new Set<string>()
  let dropped = 0
  for (const entry of value) {
    const parsed = parse(entry)
    const id = parsed.success && key ? key(parsed.data) : null
    if (!parsed.success || (id !== null && seen.has(id))) {
      dropped += 1
      continue
    }
    if (id !== null) {
      seen.add(id)
    }
    kept.push(parsed.data)
  }
  return { kept, dropped }
}

/** Where the board this build reads as `boardId` sits among the persisted entries, or -1. */
export function readableCanvasBoardIndex(entries: readonly unknown[], boardId: string): number {
  return entries.findIndex((entry) => CanvasBoardShellSchema.safeParse(entry).data?.id === boardId)
}

/**
 * The persisted entry for `board`, keeping what this build cannot read from the entry it
 * replaces: unknown fields, and items and Run bindings a newer build wrote. Those go back
 * unchanged so a downgrade never erases them.
 */
export function mergeCanvasBoardForSave(previous: unknown, board: CanvasBoard): unknown {
  if (typeof previous !== 'object' || previous === null) {
    return board
  }
  const read = normalizePersistedCanvasBoards([previous]).boards[0]
  const readItemIds = new Set(read?.items.map((item) => item.id))
  const rawItems = arrayField(previous, 'items')
  // Fields a newer build added to an item this build reads ride along with it.
  const rawById = new Map(
    rawItems.flatMap((entry) => {
      const id = field(entry, 'id')
      return typeof id === 'string' && readItemIds.has(id) && typeof entry === 'object' && entry
        ? [[id, entry] as const]
        : []
    })
  )
  return {
    ...previous,
    ...board,
    runs: [
      ...board.runs,
      ...arrayField(previous, 'runs').filter(
        (entry) => !CanvasRunBindingSchema.safeParse(entry).success
      )
    ],
    items: [
      ...board.items.map((item) => ({ ...rawById.get(item.id), ...item })),
      ...rawItems.filter((entry) => {
        const id = field(entry, 'id')
        return !(typeof id === 'string' && readItemIds.has(id))
      })
    ]
  }
}

function arrayField(value: unknown, name: string): unknown[] {
  const entry = field(value, name)
  return Array.isArray(entry) ? entry : []
}
