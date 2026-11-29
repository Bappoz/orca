---
name: orca-canvas
description: >-
  Read and write an Orca Agents Canvas board through `orca canvas`: notes,
  text, shapes, ink, arrows, frames and comment threads beside the agents and Runs
  on the board. Use when you were started from a board (ORCA_CANVAS_BOARD_ID
  is set), when the user asks you to sketch, plan or annotate on the canvas,
  or when Ask AI hands you a board. Use `orchestration` to run workers and
  `orca-cli` for terminals and worktrees.
---

# Orca Agents Canvas

`ORCA` is a placeholder for the executable you resolved in the stub; substitute it before running.

## Which board

Every command takes `--board <id>`. Without it, Orca uses `ORCA_CANVAS_BOARD_ID`, which terminals
opened from a board carry. With neither, the command refuses; run `ORCA canvas boards --json` and
ask the user which board to use. Boards live on the Orca runtime that serves the window that
created them, so a CLI connected to another runtime gets `board_not_found` for them.

## Read before you write

Run `ORCA canvas show --json` first. It returns the board's frames, bound Runs and every item with
its `id`, `kind`, `author` and `rev`. Read again before each change you base on what is there:
the user and other agents edit the same board.
Ink items return `pointCount` instead of their point arrays by default. Use
`ORCA canvas show --json --points` when you need the stored points, including any pen pressure.

## What you may change

- Create anything: notes, text, shapes, ink, arrows, frames, comments.
- Update or delete only items whose `author` is you (`agent` with your pane). Items the user made
  are theirs unless the board allows agents to edit them (`Agents may edit the user's items: yes`
  in `show`). Never try to change another agent's item.
- Never change a locked item; the user must unlock it first.
- Reply to any comment; resolve only threads you opened.
- Boards themselves (rename, delete, settings, attached Runs) are the user's.

An agent Orca started, in its terminal or as an Orca session, carries its proof automatically, so
its items are stamped as its own. A plain shell, or a terminal Orca has not seen an agent in, is
stamped `cli`: it can only create, and never change or delete, even what it made.

## Commands

Use `--json` for agent-driven calls. Positions and sizes are board units; leave them out and
Orca places a new item to the right of the others, except ink, whose origin defaults to `0,0`,
and attached comments, which default to the target's top-right corner.

| Goal                   | Command                                                                                                                                                                     |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| List boards            | `ORCA canvas boards --json`                                                                                                                                                 |
| Read a board           | `ORCA canvas show --json`                                                                                                                                                   |
| Sticky note (markdown) | `ORCA canvas note add --text "..." [--color yellow] [--x 0 --y 0] --json`                                                                                                   |
| Text label             | `ORCA canvas text add --text "..." [--font-size 24] --json`                                                                                                                 |
| Shape                  | `ORCA canvas shape add --shape rectangle\|ellipse\|diamond [--label "..."] [--w 160 --h 100] --json`                                                                        |
| Ink stroke             | `ORCA canvas ink add --points "-10,0 0,20,0.5 30,0,1" [--stroke blue] [--stroke-width 4] [--x 0 --y 0] --json`                                                              |
| Arrow                  | `ORCA canvas arrow add --from <ci_id\|x,y> --to <ci_id\|x,y> [--label "..."] [--stroke blue] [--stroke-width 4] [--start-head none\|arrow] [--end-head none\|arrow] --json` |
| Frame (group)          | `ORCA canvas frame add --title "..." [--x --y --w --h] --json`                                                                                                              |
| Comment                | `ORCA canvas comment add --text "..." [--on <ci_id>] [--x --y] --json`                                                                                                      |
| Reply                  | `ORCA canvas comment reply --id <ci_id> --text "..." --json`                                                                                                                |
| Resolve / reopen       | `ORCA canvas comment resolve --id <ci_id> [--reopen] --json`                                                                                                                |
| Change an item         | `ORCA canvas item update --id <ci_id> --rev <n> [--text --label --title --color --stroke --stroke-width --from --to --start-head --end-head --x --y --w --h] --json`        |
| Delete an item         | `ORCA canvas item delete --id <ci_id> --rev <n> --json`                                                                                                                     |
| Show it to the user    | `ORCA canvas focus [--node <id>] --json`                                                                                                                                    |

Colors: `default`, `yellow`, `green`, `blue`, `purple`, `red`, `gray`. `--text` on `item update`
edits the item's main text: a note's markdown, a text label, a shape's or arrow's label, a frame's
title. Comments change only by reply; ink has no text.
For ink and arrows, use `--stroke` instead of `--color`; `--stroke-width` applies to both.
`--stroke` also applies to shapes and frames.

Ink takes 1–2000 space-separated `x,y` or `x,y,pressure` tuples. Coordinates are relative to
`--x/--y`; pressure, when provided, is between 0 and 1. `--stroke` uses the colors above and
`--stroke-width` is between 1 and 64 board units. The host shifts points and the item origin
to its bounding box and derives the width and height.
Stored points are immutable: move or restyle ink with `item update`, or delete it and draw anew;
`--w`, `--h` and `--text` cannot edit ink. A board holds at most 100000 ink points across strokes.
For shell portability, send at most 100 points per command and keep the `--points` argument
under 6000 characters. Split long strokes across commands; 2000 points is the host's per-stroke
data limit, not a portable command-line size. The host rounds normalized geometry and pressure
to two decimals.

An arrow end is either a fixed `x,y` point or an item id (`ci_…`) other than an arrow or comment. Derived Run/task cards
are not items and cannot be endpoints. An item-bound end follows that item's outline with a
4-unit gap; a free point stays fixed, including when a frame moves. Binding to an item changes
nothing on that item. Use `item update --from "-5,3" --to ci_x --rev <n> --id <ci_arrow>` to move
or rebind ends. Arrows use straight lines and have no frame membership. Their optional styles
default to color `default`, width 2, start head `none` and end head `arrow`; width is 1–64 units
and heads are `none` or `arrow`. `--start-head` and `--end-head` work on add and update.
Deleting an endpoint through the CLI or an agent leaves other arrows' references dangling; delete your dangling arrows
when they are no longer useful.

Comments can be free pins or attached with `comment add --on <ci_id>` to an existing item other
than an arrow or comment. Run/task cards are not targets. Attached pins follow the target;
the host stores absolute `x,y` as a fallback and clears frame membership. Explicit coordinates
override the fallback position. On an older host, attachment may be dropped; send `--x/--y`
at the target's corner when that fallback matters. Deleting a target through the CLI leaves
its comments dangling at their stored position; it does not patch anyone else's comments.
`canvas show` text includes each thread's state, attachment and all entries with their authors.
A thread holds at most 200 entries, including the opening message; another reply fails with
`limit_exceeded`. Replies do not notify or wake agents; read the board to see them.

`canvas focus` opens the board in the Orca windows that show Canvas and zooms to `--node` (an
agent's pane key or its terminal item `ci_…`, a Run frame `run:local:<runId>`, or a Run task
`local:<runId>:<taskId>`), or fits the whole board. Notes, shapes and other items cannot be focused
yet.
`delivered: 0` means no window is showing Canvas; tell the user instead of retrying.

## Errors and what to do

| Code               | Meaning                                                                                                                   | Do                                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `stale_rev`        | The item changed since you read it.                                                                                       | Run `ORCA canvas show --json`, re-decide from the new content, and retry with the current `rev`. Never retry blindly with the same rev. |
| `not_permitted`    | The item is locked, is not yours, the board does not let agents edit the user's items, or you ran without terminal proof. | Leave it. Add your own note or a comment instead, or ask the user. Never insist.                                                        |
| `item_not_found`   | The item was deleted.                                                                                                     | Read the board again.                                                                                                                   |
| `board_not_found`  | No such board on this runtime.                                                                                            | List boards and ask the user.                                                                                                           |
| `invalid_argument` | A flag or field is wrong for that kind, text exceeds 20000 characters, or ink points/pressure/width are invalid.          | Fix the command; the message names the field. Shorten long text or split ink into strokes of at most 2000 points.                       |
| `limit_exceeded`   | The board already holds 2000 items or would exceed 100000 ink points.                                                     | Remove or merge items you made, or ask the user.                                                                                        |

Keep boards readable: place related items inside a frame's area (frames are titled regions), prefer a few clear notes over many small
ones, and link related items with arrows rather than repeating text.
