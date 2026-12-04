import {
  CanvasBoardNameSchema,
  type CanvasAnchor,
  type CanvasBoard,
  type CanvasItem,
  type CanvasTarget
} from '../../../shared/canvas/canvas-model'
import type {
  CanvasActor,
  CanvasApplyReceipt,
  CanvasBoardFrame,
  CanvasBoardSummary,
  CanvasOp
} from '../../../shared/canvas/canvas-ops'
import type { RuntimeStore } from '../construction/runtime-store-contract'
import { CanvasFocusHub } from './canvas-focus-hub'
import { applyCanvasOps } from './canvas-board-ops'
import { canvasApplyFrame, canvasMetaFrame } from './canvas-change-frame'
import { CanvasError } from './canvas-error'
import { canMutateBoard } from './canvas-permission'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import type { CanvasAssetStore } from './canvas-asset-store'
import { canvasItemAssetId, prepareCanvasAssetWrite } from './canvas-asset-board-budget'
import { bindRunToBoards, type CanvasBindableRun } from './canvas-run-binding'

type CanvasServiceDeps = {
  store: () => RuntimeStore | null
  assets?: CanvasAssetStore
  readRun: (runId: string) => CanvasBindableRun | null
  now: () => number
  newId: (prefix: 'cb_' | 'ci_') => string
}

type BoardEmit = (frame: CanvasBoardFrame) => void

/** Boards of this runtime's profile: reads, writes, per-board change streams and Run binding. */
export class CanvasService {
  private readonly subscribers = new Map<string, Set<BoardEmit>>()
  readonly focus = new CanvasFocusHub()
  // Each coordinator identity is considered once per Run, even if another identity arrives later.
  private readonly consideredRuns = new Set<string>()

  constructor(private readonly deps: CanvasServiceDeps) {}

  get assets(): CanvasAssetStore {
    if (!this.deps.assets) {
      throw new CanvasError('invalid_argument', 'Canvas assets are unavailable on this runtime.')
    }
    return this.deps.assets
  }

  listBoards(): CanvasBoardSummary[] {
    return this.boards().map((board) => ({
      id: board.id,
      name: board.name,
      updatedAt: board.updatedAt,
      itemCount: board.items.length,
      runCount: board.runs.filter((binding) => binding.state === 'bound').length
    }))
  }

  getBoard(boardId: string): CanvasBoard {
    const board = this.boards().find((entry) => entry.id === boardId)
    if (!board) {
      throw new CanvasError(
        'board_not_found',
        `Board ${boardId} is not on this runtime; boards live on the runtime that serves the window that created them.`,
        { boardId }
      )
    }
    return board
  }

  createBoard(
    actor: CanvasActor,
    input: { name: string; defaultWorkspace?: CanvasBoard['defaultWorkspace'] }
  ): CanvasBoard {
    requireBoardActor(actor)
    const now = this.deps.now()
    const board: CanvasBoard = {
      schemaVersion: 1,
      id: this.deps.newId('cb_'),
      name: boardName(input.name),
      createdAt: now,
      updatedAt: now,
      rev: 1,
      defaultWorkspace: input.defaultWorkspace ?? null,
      agentsMayEditUserItems: false,
      runs: [],
      pins: {},
      items: []
    }
    this.write(board)
    return board
  }

  renameBoard(actor: CanvasActor, boardId: string, name: string, expectedRev: number): CanvasBoard {
    requireBoardActor(actor)
    const board = this.getBoard(boardId)
    if (board.rev !== expectedRev) {
      throw new CanvasError(
        'stale_rev',
        `Board ${boardId} changed since it was read (rev ${board.rev}, not ${expectedRev}).`,
        { boardId, rev: board.rev }
      )
    }
    return this.writeMeta({ ...board, name: boardName(name) })
  }

  duplicateBoard(actor: CanvasActor, boardId: string, name?: string): CanvasBoard {
    requireBoardActor(actor)
    const source = this.getBoard(boardId)
    const now = this.deps.now()
    const ids = new Map(source.items.map((item) => [item.id, this.deps.newId('ci_')]))
    const relink = (anchor: CanvasAnchor): CanvasAnchor =>
      'itemId' in anchor ? { itemId: ids.get(anchor.itemId) ?? anchor.itemId } : anchor
    const items = source.items.map((item): CanvasItem => {
      const copied = {
        ...item,
        id: ids.get(item.id) ?? item.id,
        frameId: item.frameId ? (ids.get(item.frameId) ?? item.frameId) : null,
        updatedAt: now,
        rev: 1
      }
      return copied.kind === 'arrow'
        ? { ...copied, from: relink(copied.from), to: relink(copied.to) }
        : copied.kind === 'comment' && copied.attachedTo
          ? { ...copied, attachedTo: ids.get(copied.attachedTo) ?? copied.attachedTo }
          : copied
    })
    const board: CanvasBoard = {
      ...source,
      id: this.deps.newId('cb_'),
      name: boardName(name ?? `${source.name} copy`),
      createdAt: now,
      updatedAt: now,
      rev: 1,
      items
    }
    prepareCanvasAssetWrite(this.deps.assets, board, source, items, { duplicate: true })
    this.write(board)
    return board
  }

  deleteBoard(actor: CanvasActor, boardId: string): void {
    requireBoardActor(actor)
    const board = this.getBoard(boardId)
    this.requireStore().removeCanvasBoard?.(board)
    this.emit(boardId, { type: 'deleted' })
    this.subscribers.delete(boardId)
  }

  updateBoardSettings(
    actor: CanvasActor,
    boardId: string,
    patch: { agentsMayEditUserItems?: boolean; defaultWorkspace?: CanvasBoard['defaultWorkspace'] }
  ): CanvasBoard {
    requireBoardActor(actor)
    const board = this.getBoard(boardId)
    return this.writeMeta({
      ...board,
      agentsMayEditUserItems: patch.agentsMayEditUserItems ?? board.agentsMayEditUserItems,
      defaultWorkspace:
        patch.defaultWorkspace === undefined ? board.defaultWorkspace : patch.defaultWorkspace
    })
  }

  apply(
    actor: CanvasActor,
    boardId: string,
    ops: readonly CanvasOp[],
    caller?: string
  ): CanvasApplyReceipt {
    const board = this.getBoard(boardId)
    const result = applyCanvasOps(board, ops, actor, {
      now: this.deps.now(),
      newItemId: () => this.deps.newId('ci_')
    })
    if (result.board !== board) {
      const existing = new Map(board.items.map((item) => [item.id, item]))
      const introduced = result.upserted.filter((item) => {
        const previous = existing.get(item.id)
        return !previous || canvasItemAssetId(previous) !== canvasItemAssetId(item)
      })
      if (introduced.some((item) => item.kind === 'file')) {
        requireBoardActor(actor)
      }
      const released =
        result.removed.length > 0 ||
        introduced.some((item) => item.kind === 'file' || item.kind === 'browser')
          ? prepareCanvasAssetWrite(this.deps.assets, result.board, board, introduced, { caller })
          : []
      this.write(result.board)
      for (const id of released) {
        this.deps.assets?.rememberRemoved(boardId, id)
      }
      this.emit(boardId, canvasApplyFrame(board, result))
    }
    return { rev: result.board.rev, upserted: result.upserted, removed: result.removed }
  }

  attachRun(
    actor: CanvasActor,
    boardId: string,
    binding: { target: CanvasTarget; runId: string }
  ): CanvasBoard {
    requireBoardActor(actor)
    const board = this.getBoard(boardId)
    const others = board.runs.filter(
      (entry) => !(entry.runId === binding.runId && sameTarget(entry.target, binding.target))
    )
    return this.writeMeta({
      ...board,
      runs: [...others, { ...binding, state: 'bound', source: 'manual' }]
    })
  }

  /** Keeps the Run listed as detached, so automatic binding never brings it back. */
  detachRun(actor: CanvasActor, boardId: string, runId: string): CanvasBoard {
    requireBoardActor(actor)
    const board = this.getBoard(boardId)
    if (!board.runs.some((entry) => entry.runId === runId)) {
      throw new CanvasError(
        'invalid_argument',
        `Run ${runId} is not attached to board ${boardId}.`,
        {
          boardId,
          runId
        }
      )
    }
    return this.writeMeta({
      ...board,
      runs: board.runs.map((entry) =>
        entry.runId === runId ? { ...entry, state: 'detached' } : entry
      )
    })
  }

  /** A snapshot now, then every change to this board until the returned function is called. */
  subscribe(boardId: string, emit: BoardEmit): () => void {
    const board = this.getBoard(boardId)
    emit({ type: 'snapshot', board })
    const emitters = this.subscribers.get(boardId) ?? new Set<BoardEmit>()
    emitters.add(emit)
    this.subscribers.set(boardId, emitters)
    return () => {
      emitters.delete(emit)
      if (emitters.size === 0 && this.subscribers.get(boardId) === emitters) {
        this.subscribers.delete(boardId)
      }
    }
  }

  noteRunsChanged(runIds: ReadonlySet<string>): void {
    for (const runId of runIds) {
      const run = this.deps.readRun(runId)
      if (!run) {
        continue
      }
      const pane = run.coordinatorPaneKey
      const bot = run.coordinatorBotId
      const leaf = pane && parsePaneKey(pane)?.leafId
      const paneKey = pane ? JSON.stringify([runId, leaf ? 'leaf' : 'pane', leaf ?? pane]) : null
      const botKey = bot ? JSON.stringify([runId, 'bot', bot]) : null
      const newPane = paneKey !== null && !this.consideredRuns.has(paneKey)
      const newBot = botKey !== null && !this.consideredRuns.has(botKey)
      if (!newPane && !newBot) {
        continue
      }
      if (newPane) {
        this.consideredRuns.add(paneKey)
      }
      if (newBot) {
        this.consideredRuns.add(botKey)
      }
      for (const board of bindRunToBoards(this.boards(), {
        id: runId,
        coordinatorPaneKey: newPane ? pane : null,
        coordinatorBotId: newBot ? bot : null
      })) {
        this.write(board)
        this.emitMeta(board)
      }
    }
  }

  private boards(): readonly CanvasBoard[] {
    return this.deps.store()?.getCanvasBoards?.() ?? []
  }

  private requireStore(): RuntimeStore {
    const store = this.deps.store()
    if (!store?.saveCanvasBoard) {
      throw new Error('Canvas boards are unavailable on this runtime.')
    }
    return store
  }

  private write(board: CanvasBoard): void {
    this.requireStore().saveCanvasBoard?.(board)
  }

  private writeMeta(board: CanvasBoard): CanvasBoard {
    const next = { ...board, rev: board.rev + 1, updatedAt: this.deps.now() }
    this.write(next)
    this.emitMeta(next)
    return next
  }

  private emitMeta(board: CanvasBoard): void {
    this.emit(board.id, canvasMetaFrame(board))
  }

  private emit(boardId: string, frame: CanvasBoardFrame): void {
    for (const emit of this.subscribers.get(boardId) ?? []) {
      try {
        emit(frame)
      } catch (error) {
        // One broken stream must not stop the write or the other streams.
        console.warn('[canvas] board subscriber failed', error)
      }
    }
  }
}

function requireBoardActor(actor: CanvasActor): void {
  if (!canMutateBoard(actor)) {
    throw new CanvasError(
      'not_permitted',
      'Only the user changes boards; agents add items and edit their own.'
    )
  }
}

function boardName(name: string): string {
  const parsed = CanvasBoardNameSchema.safeParse(name)
  if (!parsed.success) {
    throw new CanvasError('invalid_argument', 'A board name is 1 to 200 characters.')
  }
  return parsed.data
}

function sameTarget(a: CanvasTarget, b: CanvasTarget): boolean {
  return a.kind === 'local'
    ? b.kind === 'local'
    : b.kind === 'environment' && a.environmentId === b.environmentId
}
