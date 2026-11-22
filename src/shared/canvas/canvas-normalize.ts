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
 * build, a missing field, text over the limit). `dropped` counts what was lost from this read; the
 * persisted entries are not rewritten here, and a later save of the board writes back what this
 * build could not read (see `mergeCanvasBoardForSave`).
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
    const read = readBoard(candidate)
    if (!read || seenBoards.has(read.board.id)) {
      dropped += 1
      continue
    }
    seenBoards.add(read.board.id)
    dropped += read.dropped
    boards.push(read.board)
  }
  return { boards, dropped }
}

/** A board as this build reads it, plus the raw index each kept item and run binding came from. */
type BoardRead = {
  board: CanvasBoard
  itemSources: number[]
  runSources: number[]
  dropped: number
}

function readBoard(candidate: unknown): BoardRead | null {
  const shell = CanvasBoardShellSchema.safeParse(candidate)
  if (!shell.success) {
    return null
  }
  const runs = keepValid(field(candidate, 'runs'), (entry) =>
    CanvasRunBindingSchema.safeParse(entry)
  )
  const items = keepValid(
    field(candidate, 'items'),
    (entry) => CanvasItemSchema.safeParse(entry),
    (item) => item.id
  )
  const kept = items.kept.slice(0, CANVAS_MAX_ITEMS_PER_BOARD)
  return {
    board: { ...shell.data, runs: runs.kept, items: kept },
    itemSources: items.sources.slice(0, kept.length),
    runSources: runs.sources,
    dropped: runs.dropped + items.dropped + (items.kept.length - kept.length)
  }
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
): { kept: T[]; sources: number[]; dropped: number } {
  if (!Array.isArray(value)) {
    return { kept: [], sources: [], dropped: value === undefined ? 0 : 1 }
  }
  const kept: T[] = []
  const sources: number[] = []
  const seen = new Set<string>()
  let dropped = 0
  for (const [index, entry] of value.entries()) {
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
    sources.push(index)
  }
  return { kept, sources, dropped }
}

/** Whether `entry` is a board this build reads, with the id `boardId`. */
export function isReadableCanvasBoardEntry(entry: unknown, boardId: string): boolean {
  return CanvasBoardShellSchema.safeParse(entry).data?.id === boardId
}

/** Where the board this build reads as `boardId` sits among the persisted entries, or -1. */
export function readableCanvasBoardIndex(entries: readonly unknown[], boardId: string): number {
  return entries.findIndex((entry) => isReadableCanvasBoardEntry(entry, boardId))
}

/**
 * The persisted entry for `board`, keeping what this build cannot read from the entry it
 * replaces: unknown fields (at any depth of a record this build still reads), and the items and
 * Run bindings it rejected (a newer kind, a duplicate id). Those go back unchanged so a downgrade
 * never erases them. Each kept item or binding is matched to the raw occurrence the reader
 * accepted, never to a rejected one that shares its id.
 */
export function mergeCanvasBoardForSave(previous: unknown, board: CanvasBoard): unknown {
  const read = isRecord(previous) ? readBoard(previous) : null
  if (!isRecord(previous) || !read) {
    return board
  }
  const rawItems = arrayField(previous, 'items')
  const rawRuns = arrayField(previous, 'runs')

  const itemIndexById = new Map(read.board.items.map((item, index) => [item.id, index] as const))
  const items = board.items.map((item) => {
    const index = itemIndexById.get(item.id)
    return index === undefined
      ? item
      : restoreExtensions(rawItems[read.itemSources[index]], read.board.items[index], item)
  })
  const acceptedItems = new Set(read.itemSources)
  // A readable duplicate of an item the edit deleted would take its place on the next read, so it
  // goes with it. An occurrence this build cannot read (a newer kind) stays for the build that can.
  const keptIds = new Set(board.items.map((item) => item.id))
  const deletedIds = new Set(
    read.board.items.map((item) => item.id).filter((id) => !keptIds.has(id))
  )
  const rejectedItems = rawItems.filter((entry, index) => {
    if (acceptedItems.has(index)) {
      return false
    }
    const parsed = CanvasItemSchema.safeParse(entry)
    return !(parsed.success && deletedIds.has(parsed.data.id))
  })

  // Run bindings have no id: match by Run and target, one raw occurrence per kept binding.
  const runIndexes = new Map<string, number[]>()
  for (const [index, run] of read.board.runs.entries()) {
    runIndexes.set(runKey(run), [...(runIndexes.get(runKey(run)) ?? []), index])
  }
  const runs = board.runs.map((run) => {
    const index = runIndexes.get(runKey(run))?.shift()
    return index === undefined
      ? run
      : restoreExtensions(rawRuns[read.runSources[index]], read.board.runs[index], run)
  })
  const acceptedRuns = new Set(read.runSources)
  const rejectedRuns = rawRuns.filter((_, index) => !acceptedRuns.has(index))

  const shell = restoreExtensions(
    withoutCollections(previous),
    withoutCollections(read.board),
    withoutCollections(board)
  )
  return {
    ...(isRecord(shell) ? shell : withoutCollections(board)),
    // `pins` is a map keyed by node id: adding or removing a pin is not a new variant of it, so
    // each kept pin restores its own extensions.
    pins: restoreEntriesById(field(previous, 'pins'), read.board.pins, board.pins),
    runs: [...runs, ...rejectedRuns],
    items: [...items, ...rejectedItems]
  }
}

function runKey(run: CanvasRunBinding): string {
  const { target } = run
  return JSON.stringify([
    run.runId,
    target.kind,
    target.kind === 'environment' ? target.environmentId : null
  ])
}

function withoutCollections(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => key !== 'runs' && key !== 'items')
  )
}

/**
 * `next` with the unknown fields `raw` carried restored. `read` is what the schemas made of `raw`
 * (unknown fields stripped), so a key of `raw` missing from `read` is an extension; known fields
 * take `next`'s value. A record whose shape or `kind` changed is a different variant, so the old
 * one's extensions do not apply to it.
 */
function restoreExtensions(raw: unknown, read: unknown, next: unknown): unknown {
  if (Array.isArray(next)) {
    if (!Array.isArray(raw) || !Array.isArray(read)) {
      return next
    }
    // Entries with an id (comment threads) keep their own extensions; `read` mirrors `raw`'s order.
    return next.map((entry) => {
      const id = field(entry, 'id')
      const index = typeof id === 'string' ? read.findIndex((r) => field(r, 'id') === id) : -1
      return index === -1 ? entry : restoreExtensions(raw[index], read[index], entry)
    })
  }
  if (!isRecord(raw) || !isRecord(read) || !isRecord(next) || !sameVariant(read, next)) {
    return next
  }
  const merged: Record<string, unknown> = {}
  for (const key of Object.keys(raw)) {
    if (!(key in read)) {
      merged[key] = raw[key]
    }
  }
  for (const [key, value] of Object.entries(next)) {
    merged[key] = key in raw && key in read ? restoreExtensions(raw[key], read[key], value) : value
  }
  return merged
}

/** `next`, a map keyed by id, with each entry also in `raw` and `read` keeping its extensions. */
function restoreEntriesById(
  raw: unknown,
  read: Record<string, unknown>,
  next: Record<string, unknown>
): Record<string, unknown> {
  if (!isRecord(raw)) {
    return next
  }
  return Object.fromEntries(
    Object.entries(next).map(([id, entry]) => [
      id,
      id in raw && id in read ? restoreExtensions(raw[id], read[id], entry) : entry
    ])
  )
}

function sameVariant(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => key in b) && a.kind === b.kind
}

function arrayField(value: unknown, name: string): unknown[] {
  const entry = field(value, name)
  return Array.isArray(entry) ? entry : []
}
