// `orca canvas show`'s text of a board, also what a bot is shown of a selection.
import { redactCanvasBrowserText, redactCanvasBrowserUrl } from './canvas-browser-url-redaction'
import type { CanvasAnchor, CanvasAuthor, CanvasBoard, CanvasItem } from './canvas-model'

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

/** A compact read for agents: frames, counts by kind, bound Runs, then one line per item.
 *  Past `maxChars` it stops early; the result is still longer than that when it was cut. */
export function formatCanvasBoard({
  board,
  maxChars = Infinity
}: {
  board: CanvasBoard
  maxChars?: number
}): string {
  const counts = new Map<string, number>()
  for (const item of board.items) {
    counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1)
  }
  const frames = board.items.filter((item) => item.kind === 'frame')
  const runs = board.runs.filter((binding) => binding.state === 'bound')
  const lines = [
    `${escapeCanvasText(board.name)} (${escapeCanvasText(board.id)}, rev ${board.rev})`,
    `Items: ${board.items.length === 0 ? 'none' : [...counts].map(([kind, n]) => `${n} ${kind}`).join(', ')}`,
    `Frames: ${frames.length === 0 ? 'none' : frames.map((frame) => `${escapeCanvasText(frame.id)} "${preview(itemText(frame).slice(0, maxChars))}"`).join(', ')}`,
    `Runs: ${runs.length === 0 ? 'none' : runs.map((binding) => escapeCanvasText(binding.runId)).join(', ')}`,
    `Agents may edit the user's items: ${board.agentsMayEditUserItems ? 'yes' : 'no'}`
  ]
  let length = lines.join('\n').length
  for (const line of itemLines(board.items, maxChars)) {
    if (length > maxChars) {
      break
    }
    lines.push(line)
    length += line.length + 1
  }
  return lines.join('\n')
}

/** Lazy, so a cut read never escapes the text past its budget. */
function* itemLines(items: readonly CanvasItem[], maxChars: number): Generator<string> {
  for (const item of items) {
    if (item.kind !== 'comment') {
      yield `${escapeCanvasText(item.id)}  ${item.kind}  rev ${item.rev}  ${authorLabel(item.author)}  ${preview(itemText(item).slice(0, maxChars))}`
      continue
    }
    yield `${escapeCanvasText(item.id)}  comment  rev ${item.rev}  ${item.resolved ? '[resolved]' : '[open]'}${item.attachedTo ? ` on=${escapeCanvasText(item.attachedTo)}` : ''}`
    for (const entry of item.thread) {
      yield `  ${authorLabel(entry.author)}: "${escapeCanvasText(entry.body.slice(0, maxChars))}"`
    }
  }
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
    case 'browser':
      return [redactCanvasBrowserText(item.title), redactCanvasBrowserUrl(item.url)]
        .filter(Boolean)
        .join(' — ')
    case 'bot':
    case 'file':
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

export function escapeCanvasText(text: string): string {
  return JSON.stringify(text)
    .slice(1, -1)
    .replace(
      /[\u007f-\u009f\u061c\u200e-\u200f\u2028-\u202e\u2066-\u206f]/g,
      (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`
    )
}
