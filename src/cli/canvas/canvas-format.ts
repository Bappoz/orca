import type {
  CanvasAnchor,
  CanvasAuthor,
  CanvasBoard,
  CanvasItem
} from '../../shared/canvas/canvas-model'
import type { CanvasBoardSummary } from '../../shared/canvas/canvas-ops'

const TEXT_PREVIEW_CHARS = 80

export function summarizeCanvasBoard({ board }: { board: CanvasBoard }) {
  return {
    board: {
      ...board,
      items: board.items.map((item) => {
        if (item.kind !== 'ink') {
          return item
        }
        const { points, ...fields } = item
        return { ...fields, pointCount: points.length }
      })
    }
  }
}

export function formatCanvasFocus(nodeId: string | null) {
  return ({ delivered }: { delivered: number }): string =>
    delivered === 0
      ? 'No Orca window is showing Canvas. Turn it on in Settings → Experimental.'
      : `Focused ${escapeCanvasText(nodeId ?? 'the board')} in ${delivered} window${delivered === 1 ? '' : 's'}.`
}

export function formatCanvasBoards({ boards }: { boards: CanvasBoardSummary[] }): string {
  if (boards.length === 0) {
    return 'No boards. Create one from the Canvas view.'
  }
  return boards
    .map(
      (board) =>
        `${escapeCanvasText(board.id)}  ${escapeCanvasText(board.name)}  (${board.itemCount} items, ${board.runCount} Runs)`
    )
    .join('\n')
}

/** A compact read for agents: frames, counts by kind, bound Runs, then one line per item. */
export function formatCanvasBoard({ board }: { board: CanvasBoard }): string {
  const counts = new Map<string, number>()
  for (const item of board.items) {
    counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1)
  }
  const frames = board.items.filter((item) => item.kind === 'frame')
  const runs = board.runs.filter((binding) => binding.state === 'bound')
  const lines = [
    `${escapeCanvasText(board.name)} (${escapeCanvasText(board.id)}, rev ${board.rev})`,
    `Items: ${board.items.length === 0 ? 'none' : [...counts].map(([kind, n]) => `${n} ${kind}`).join(', ')}`,
    `Frames: ${frames.length === 0 ? 'none' : frames.map((frame) => `${escapeCanvasText(frame.id)} "${preview(itemText(frame))}"`).join(', ')}`,
    `Runs: ${runs.length === 0 ? 'none' : runs.map((binding) => escapeCanvasText(binding.runId)).join(', ')}`,
    `Agents may edit the user's items: ${board.agentsMayEditUserItems ? 'yes' : 'no'}`,
    ...board.items.flatMap((item) =>
      item.kind === 'comment'
        ? [
            `${escapeCanvasText(item.id)}  comment  rev ${item.rev}  ${item.resolved ? '[resolved]' : '[open]'}${item.attachedTo ? ` on=${escapeCanvasText(item.attachedTo)}` : ''}`,
            ...item.thread.map(
              (entry) => `  ${authorLabel(entry.author)}: "${escapeCanvasText(entry.body)}"`
            )
          ]
        : [
            `${escapeCanvasText(item.id)}  ${item.kind}  rev ${item.rev}  ${authorLabel(item.author)}  ${preview(itemText(item))}`
          ]
    )
  ]
  return lines.join('\n')
}

export function formatCanvasWrite(result: {
  rev: number
  upserted: CanvasItem[]
  removed: string[]
}): string {
  const lines = [
    ...result.upserted.map(
      (item) => `${item.kind} ${escapeCanvasText(item.id)} at rev ${item.rev}`
    ),
    ...result.removed.map((id) => `Deleted ${escapeCanvasText(id)}`)
  ]
  return lines.length > 0 ? lines.join('\n') : 'No change.'
}

function authorLabel(author: CanvasAuthor): string {
  const label =
    author.kind === 'agent'
      ? `agent:${author.id}${author.label ? ` (${author.label})` : ''}`
      : author.kind
  return escapeCanvasText(label)
}

function itemText(item: CanvasItem): string {
  switch (item.kind) {
    case 'ink':
      return `${item.points.length} points at ${item.x},${item.y} ${item.w}×${item.h}`
    case 'note':
      return item.markdown
    case 'text':
      return item.text
    case 'shape':
      return `${item.shape} ${item.label}`
    case 'frame':
      return item.title
    case 'arrow':
      return `${anchorText(item.from)} -> ${anchorText(item.to)} ${item.label}`
    case 'comment': {
      const replies = item.thread.length - 1
      return `${item.resolved ? '[resolved] ' : ''}${item.thread[0]?.body ?? ''}${replies > 0 ? ` (+${replies})` : ''}`
    }
    case 'pane':
      return `${item.pane.paneKey}${item.endedAt === null ? '' : ' (ended)'}`
    case 'bot':
    case 'file':
    case 'browser':
      return ''
  }
}

function anchorText(anchor: CanvasAnchor): string {
  return 'itemId' in anchor ? anchor.itemId : `${anchor.x},${anchor.y}`
}

function preview(text: string): string {
  const flat = escapeCanvasText(text).replace(/\s+/g, ' ').trim()
  return flat.length > TEXT_PREVIEW_CHARS ? `${flat.slice(0, TEXT_PREVIEW_CHARS - 1)}…` : flat
}

function escapeCanvasText(text: string): string {
  return JSON.stringify(text)
    .slice(1, -1)
    .replace(
      /[\u007f-\u009f\u061c\u200e-\u200f\u2028-\u202e\u2066-\u206f]/g,
      (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`
    )
}
