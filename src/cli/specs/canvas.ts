import type { CommandSpec } from '../discovery/command-spec'
import { LOCAL_COMMAND_FLAGS } from '../arguments/args'

const BOARD = [...LOCAL_COMMAND_FLAGS, 'board']
const AT = ['x', 'y']
const SIZE = ['w', 'h']
const BOARD_HINT = '--board defaults to ORCA_CANVAS_BOARD_ID, set on terminals opened from a board.'

export const CANVAS_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['canvas', 'boards'],
    summary: 'List the Agents Canvas boards on this runtime',
    usage: 'orca canvas boards [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS]
  },
  {
    path: ['canvas', 'show'],
    summary: 'Show a board compactly: frames, item counts, bound Runs and every item with its rev',
    usage: `orca canvas show [--board <id>] [--json] [--points]. ${BOARD_HINT}`,
    allowedFlags: [...BOARD, 'points'],
    booleanFlags: ['points']
  },
  {
    path: ['canvas', 'focus'],
    summary: 'Show a board, or one node on it, in the Orca windows running Canvas',
    usage: `orca canvas focus [--node <id>] [--board <id>] [--json]. ${BOARD_HINT}`,
    allowedFlags: [...BOARD, 'node'],
    examples: ['orca canvas focus --node "local:<runId>:<taskId>"']
  },
  {
    path: ['canvas', 'note', 'add'],
    summary: 'Add a markdown sticky note',
    usage:
      'orca canvas note add --text <markdown> [--color default|yellow|green|blue|purple|red|gray] [--x <n> --y <n>] [--board <id>] [--json]',
    allowedFlags: [...BOARD, 'text', 'color', ...AT],
    examples: ['orca canvas note add --text "Ship the parser first" --color yellow']
  },
  {
    path: ['canvas', 'text', 'add'],
    summary: 'Add a text label',
    usage:
      'orca canvas text add --text <text> [--font-size <n>] [--x <n> --y <n>] [--board <id>] [--json]',
    allowedFlags: [...BOARD, 'text', 'font-size', ...AT]
  },
  {
    path: ['canvas', 'shape', 'add'],
    summary: 'Add a rectangle, ellipse or diamond',
    usage:
      'orca canvas shape add --shape rectangle|ellipse|diamond [--label <text>] [--color <color>] [--x <n> --y <n> --w <n> --h <n>] [--board <id>] [--json]',
    allowedFlags: [...BOARD, 'shape', 'label', 'color', ...AT, ...SIZE]
  },
  {
    path: ['canvas', 'ink', 'add'],
    summary: 'Add a freehand ink stroke from relative point tuples',
    usage:
      'orca canvas ink add --points "x,y[,p] x,y …" [--stroke <color>] [--stroke-width <n>] [--x <n> --y <n>] [--board <id>] [--json]',
    allowedFlags: [...BOARD, 'points', 'stroke', 'stroke-width', ...AT],
    valueFlags: ['points'],
    notes: [
      'For shell portability, send at most 100 points per command, keep --points under 6000 characters, and split long strokes (host limit: 2000 points per stroke).'
    ]
  },
  {
    path: ['canvas', 'arrow', 'add'],
    summary: 'Add an arrow between two items (ci_…) or points (x,y)',
    usage:
      'orca canvas arrow add --from <ci_id|x,y> --to <ci_id|x,y> [--label <text>] [--stroke <color>] [--stroke-width <n>] [--start-head none|arrow] [--end-head none|arrow] [--board <id>] [--json]',
    allowedFlags: [
      ...BOARD,
      'from',
      'to',
      'label',
      'stroke',
      'stroke-width',
      'start-head',
      'end-head'
    ],
    valueFlags: ['from', 'to']
  },
  {
    path: ['canvas', 'frame', 'add'],
    summary: 'Add a titled frame that groups items',
    usage:
      'orca canvas frame add --title <text> [--x <n> --y <n> --w <n> --h <n>] [--board <id>] [--json]',
    allowedFlags: [...BOARD, 'title', ...AT, ...SIZE]
  },
  {
    path: ['canvas', 'comment', 'add'],
    summary: 'Pin a comment thread on the board',
    usage:
      'orca canvas comment add --text <text> [--on <ci_id>] [--x <n> --y <n>] [--board <id>] [--json]',
    allowedFlags: [...BOARD, 'text', 'on', ...AT]
  },
  {
    path: ['canvas', 'comment', 'reply'],
    summary: 'Reply in a comment thread',
    usage: 'orca canvas comment reply --id <ci_id> --text <text> [--board <id>] [--json]',
    allowedFlags: [...BOARD, 'id', 'text']
  },
  {
    path: ['canvas', 'comment', 'resolve'],
    summary: 'Resolve a comment thread you opened, or reopen it',
    usage: 'orca canvas comment resolve --id <ci_id> [--reopen] [--board <id>] [--json]',
    allowedFlags: [...BOARD, 'id', 'reopen'],
    booleanFlags: ['reopen']
  },
  {
    path: ['canvas', 'item', 'update'],
    summary: 'Change an item you authored, at the rev you last read',
    usage:
      'orca canvas item update --id <ci_id> --rev <n> [--text <text>] [--label <text>] [--title <text>] [--color <color>] [--stroke <color>] [--stroke-width <n>] [--from <ci_id|x,y>] [--to <ci_id|x,y>] [--start-head none|arrow] [--end-head none|arrow] [--x <n> --y <n> --w <n> --h <n>] [--board <id>] [--json]',
    allowedFlags: [
      ...BOARD,
      'id',
      'rev',
      'text',
      'label',
      'title',
      'color',
      'stroke',
      'stroke-width',
      'from',
      'to',
      'start-head',
      'end-head',
      ...AT,
      ...SIZE
    ],
    valueFlags: ['from', 'to']
  },
  {
    path: ['canvas', 'item', 'delete'],
    destructive: true,
    summary: 'Delete an item you authored, at the rev you last read',
    usage: 'orca canvas item delete --id <ci_id> --rev <n> [--board <id>] [--json]',
    allowedFlags: [...BOARD, 'id', 'rev']
  }
]
