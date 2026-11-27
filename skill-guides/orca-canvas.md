---
name: orca-canvas
description: >-
  Read and write an Orca Agents Canvas board through `orca canvas`: notes,
  text, shapes, arrows, frames and comment threads beside the agents and Runs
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

## What you may change

- Create anything: notes, text, shapes, arrows, frames, comments.
- Update or delete only items whose `author` is you (`agent` with your pane). Items the user made
  are theirs unless the board allows agents to edit them (`Agents may edit the user's items: yes`
  in `show`). Never try to change another agent's item.
- Reply to any comment; resolve only threads you opened.
- Boards themselves (rename, delete, settings, attached Runs) are the user's.

An agent Orca started, in its terminal or as an Orca session, carries its proof automatically, so
its items are stamped as its own. A plain shell, or a terminal Orca has not seen an agent in, is
stamped `cli`: it can only create, and never change or delete, even what it made.

## Commands

Use `--json` for agent-driven calls. Positions and sizes are board units; leave them out and
Orca places a new item to the right of the others.

| Goal                   | Command                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------- |
| List boards            | `ORCA canvas boards --json`                                                                              |
| Read a board           | `ORCA canvas show --json`                                                                                |
| Sticky note (markdown) | `ORCA canvas note add --text "..." [--color yellow] [--x 0 --y 0] --json`                                |
| Text label             | `ORCA canvas text add --text "..." [--font-size 24] --json`                                              |
| Shape                  | `ORCA canvas shape add --shape rectangle\|ellipse\|diamond [--label "..."] [--w 160 --h 100] --json`     |
| Arrow                  | `ORCA canvas arrow add --from <ci_id\|x,y> --to <ci_id\|x,y> [--label "..."] --json`                     |
| Frame (group)          | `ORCA canvas frame add --title "..." [--x --y --w --h] --json`                                           |
| Comment                | `ORCA canvas comment add --text "..." [--x --y] --json`                                                  |
| Reply                  | `ORCA canvas comment reply --id <ci_id> --text "..." --json`                                             |
| Resolve / reopen       | `ORCA canvas comment resolve --id <ci_id> [--reopen] --json`                                             |
| Change an item         | `ORCA canvas item update --id <ci_id> --rev <n> [--text --label --title --color --x --y --w --h] --json` |
| Delete an item         | `ORCA canvas item delete --id <ci_id> --rev <n> --json`                                                  |
| Show it to the user    | `ORCA canvas focus [--node <id>] --json`                                                                 |

Colors: `default`, `yellow`, `green`, `blue`, `purple`, `red`, `gray`. `--text` on `item update`
edits the item's main text: a note's markdown, a text label, a shape's or arrow's label, a frame's
title. Comments change only by reply.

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
| `invalid_argument` | A flag or field is wrong for that kind, or a text is over 20000 characters.                                               | Fix the command; the message names the field. Shorten long text.                                                                        |
| `limit_exceeded`   | The board already holds 2000 items.                                                                                       | Remove or merge items you made, or ask the user.                                                                                        |

Keep boards readable: place related items inside a frame's area (frames are titled regions), prefer a few clear notes over many small
ones, and link related items with arrows rather than repeating text.
