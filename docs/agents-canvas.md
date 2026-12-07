# Agents Canvas Architecture

Agents Canvas is an infinite canvas view built on `@xyflow/react` where live orchestration Runs, agent and terminal panes, bots, browser snapshots, files, and whiteboard annotations share one surface. It is gated behind the **Agents Canvas** experimental setting (`settings.showCanvasButton`, rendered by [`CanvasExperimentalSetting.tsx`](../src/renderer/src/components/settings/canvas/CanvasExperimentalSetting.tsx)) and lazy-loaded via [`CanvasPage.tsx`](../src/renderer/src/components/canvas/CanvasPage.tsx) so `@xyflow/react` stays out of the main renderer bundle.

## 1. Board Data Model

Boards are defined with Zod schemas in [`src/shared/canvas/canvas-model.ts`](../src/shared/canvas/canvas-model.ts) and persisted in the host profile under the `canvasBoards` domain by [`src/main/persistence/loading-store/canvas-state/canvas-persistence.ts`](../src/main/persistence/loading-store/canvas-state/canvas-persistence.ts).

### Board structure and limits

Each `CanvasBoard` stores:

- `schemaVersion`: `1 | 2` (`CANVAS_SCHEMA_VERSION = 2`; created at `1` and upgraded to `2` when an `ink` item is created in [`canvas-board-ops.ts`](../src/main/runtime/canvas/canvas-board-ops.ts)).
- `id` (`cb_*`), `name` (trimmed, 1–200 characters), `createdAt`, `updatedAt`, `rev` (monotonic positive integer).
- `defaultWorkspace`: `{ target, worktreeId } | null`.
- `agentsMayEditUserItems`: boolean (defaults to `false`).
- `pins`: `Record<string, { x, y }>` storing user-dragged position overrides for derived live-layer nodes.
- `runs`: `CanvasRunBinding[]` with `{ target, runId, state: 'bound' | 'detached', source: 'auto' | 'manual' }`.
- `items`: `CanvasItem[]`, up to `CANVAS_MAX_ITEMS_PER_BOARD = 2000`.

Every `CanvasItem` shares base fields (`id` `ci_*`, `x`, `y`, `w`, `h`, `z`, `frameId`, optional `locked`, `author`, `createdAt`, `updatedAt`, `rev` starting at `1`) plus kind-specific fields from `CANVAS_ITEM_KIND_FIELDS`:

| Kind      | Persisted fields                                                            | Notes                                                                                                                    |
| --------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `note`    | `markdown`, `color`                                                         | Markdown sticky note (`CANVAS_MAX_TEXT_CHARS = 20_000`).                                                                 |
| `text`    | `text`, `fontSize`, `color?`                                                | Plain text label (default `fontSize: 16`).                                                                               |
| `shape`   | `shape` (`rectangle \| ellipse \| diamond`), `label`, `color`, `stroke?`    | Labeled geometric shape.                                                                                                 |
| `frame`   | `title`, `color?`, `stroke?`                                                | Spatial grouping container; contained items reference `frameId`.                                                         |
| `ink`     | `points`, `stroke?`, `strokeWidth?`                                         | Relative `[x, y]` or `[x, y, pressure]` tuples (`<= 2000` points/stroke, `<= 100_000` points/board, `strokeWidth` 1–64). |
| `arrow`   | `from`, `to`, `label`, `stroke?`, `strokeWidth?`, `startHead?`, `endHead?`  | Endpoints are `{ itemId }` or `{ x, y }`; heads are `'none' \| 'arrow'`.                                                 |
| `comment` | `attachedTo?`, `resolved`, `thread`, `askedBot?`, `pageRef?`                | Threaded comment pin; optional bot session link and browser snapshot annotation `pageRef`.                               |
| `pane`    | `pane` (`{ target, worktreeId, tabId, paneKey }`), `endedAt`                | Persisted reference to a terminal/agent pane placed on the board.                                                        |
| `bot`     | `bot` (`{ target, botId }`), `display` (`'avatar' \| 'card'`)               | Persisted bot card or avatar on the board.                                                                               |
| `file`    | `source` (`worktree` relative path or `asset` SHA-256 blob metadata)        | Workspace file link or uploaded board asset.                                                                             |
| `browser` | `page` (`{ target, worktreeId, browserTabId }`), `url`, `title`, `snapshot` | Captured browser tab card with optional snapshot asset metadata.                                                         |

Colors come from `CANVAS_COLORS` (`default`, `yellow`, `green`, `blue`, `purple`, `red`, `gray`) and map to theme tokens in [`src/renderer/src/components/canvas/surface/canvas.css`](../src/renderer/src/components/canvas/surface/canvas.css).

### Forward-compatible persistence

`CanvasPersistence` stores raw persisted board entries in profile state and reads them through [`normalizePersistedCanvasBoards`](../src/shared/canvas/canvas-normalize.ts). Boards with invalid shells are ignored on read; within readable boards, invalid or unknown items/bindings are skipped on read without mutating disk state. On save, `mergeCanvasBoardForSave` writes back unknown board fields, unknown item kinds, and unreadable entries from newer builds so downgrading does not silently discard future data.

## 2. Store, RPC, Permissions, and CLI

### Host service and atomic operations

[`CanvasService`](../src/main/runtime/canvas/canvas-service.ts) owns board CRUD, op execution, per-board subscriptions, `CanvasFocusHub` ([`canvas-focus-hub.ts`](../src/main/runtime/canvas/canvas-focus-hub.ts)), and Run auto-binding on the runtime serving the window that created the board.

Mutations go through [`applyCanvasOps`](../src/main/runtime/canvas/canvas-board-ops.ts), which executes up to `CANVAS_MAX_OPS_PER_APPLY = 200` ops atomically (`create`, `update`, `delete`, `comment-reply`, `comment-resolve`, `pin`):

- Any validation, permission, limit, or `expectedRev` failure throws a [`CanvasError`](../src/main/runtime/canvas/canvas-error.ts) and leaves the board unchanged.
- `update` checks a per-kind `PATCHABLE_FIELDS` allow-list (`ink` refuses `points`, `w`, and `h`; `bot` and `file` allow only geometry/frame/lock changes; `comment` thread/resolved changes require `comment-reply` / `comment-resolve`).
- Browser writes are guarded by `expectedSnapshot`, `expectedAbsentPage`, `expectedPins`, and the `browser-write` op wrapper in [`canvas-params.ts`](../src/shared/rpc-contract/canvas/canvas-params.ts) so legacy hosts reject partial browser writes before mutating state. Browser URLs and titles pass through [`redactCanvasBrowserUrl` / `redactCanvasBrowserText`](../src/shared/canvas/canvas-browser-url-redaction.ts).
- Board asset writes and `canvas.apply` serialize through `CanvasAssetStore.runExclusive` (`withAssets`) and re-check the board revision (`assertCurrent`) before committing.

### Authorship and permissions

[`resolveCanvasActor`](../src/main/runtime/canvas/canvas-actor.ts) stamps every write on the host:

- Verified orchestration session callers become `{ kind: 'agent', id, label, botId? }`, deriving `botId` on the host from the session's workspace via `botOfHomeWorkspace`.
- Desktop IPC, paired mobile, and paired web windows carrying the person-approvals capability (`isPersonCaller`) become `{ kind: 'user' }`.
- Terminal compatibility callers verified via `verifyOrchestrationCompatibilityCaller` become `{ kind: 'agent', id: paneKey, label: null }`.
- All other callers receive `{ kind: 'cli' }`.

[`canvas-permission.ts`](../src/main/runtime/canvas/canvas-permission.ts) enforces:

- Board-level mutations (`boardCreate`, `boardRename`, `boardDuplicate`, `boardDelete`, `boardSettings`, `runAttach`, `runDetach`, `pin`) and all `browser` items and `pageRef` pins are user-only.
- Locked items are user-only (`canMutateItem`, `refuseLockedComment`).
- `cli` actors may create items but cannot update or delete existing items.
- Agents may mutate items they authored (matching moved panes via `isEquivalentPaneKey`), or user-authored items only if `board.agentsMayEditUserItems` is `true` (enforced on the host; no renderer toggle is exposed yet).

### RPC surface and renderer store

- Board & focus RPCs in [`src/main/runtime/rpc/methods/canvas/canvas-methods.ts`](../src/main/runtime/rpc/methods/canvas/canvas-methods.ts): `canvas.boardList`, `canvas.boardGet`, `canvas.boardCreate`, `canvas.boardRename`, `canvas.boardDuplicate`, `canvas.boardDelete`, `canvas.boardSettings`, `canvas.apply`, `canvas.runAttach`, `canvas.runDetach`, `canvas.subscribe`, `canvas.unsubscribe`, `canvas.focus`, `canvas.focusSubscribe`.
- Media & workspace file RPCs in [`src/main/runtime/rpc/methods/canvas/canvas-asset-methods.ts`](../src/main/runtime/rpc/methods/canvas/canvas-asset-methods.ts): `canvas.assetUploadStart`, `canvas.assetUploadAppend`, `canvas.assetUploadCommit`, `canvas.assetUploadAbort`, `canvas.assetRead`, `canvas.workspaceFileRead` (all gated by `requireMediaCaller`, which requires a desktop or paired web user and rejects mobile callers).
- Companion RPCs: `bots.canvasAsk` ([`bots-canvas-ask.ts`](../src/main/runtime/rpc/methods/bots-canvas-ask.ts)) and `orchestration.runGraph` / `runGraphSubscribe` / `runGraphUnsubscribe` ([`run-graph-methods.ts`](../src/main/runtime/rpc/methods/orchestration/runs/run-graph-methods.ts)).
- Renderer state lives in [`canvas-store.ts`](../src/renderer/src/components/canvas/state/canvas-store.ts) and streams the active board via [`use-canvas-board-subscription.ts`](../src/renderer/src/components/canvas/state/use-canvas-board-subscription.ts). `canvas.subscribe` sends an initial `snapshot` frame followed by `changes` diffs (`rev`, `upserted`, `removed`, optional `meta`), `deleted`, or `end`. Transport drops reconnect with exponential backoff (`stream-backoff.ts`), and skipped revisions trigger a snapshot resync (`refreshBoardSnapshot`).

### CLI and bundled skill

CLI specs are registered in [`src/cli/specs/canvas.ts`](../src/cli/specs/canvas.ts) with handlers in [`src/cli/canvas/`](../src/cli/canvas/):

- Inspection & navigation: `orca canvas boards`, `orca canvas show [--points]`, `orca canvas focus [--node <id>]`.
- Creation & threads: `note add`, `text add`, `shape add`, `ink add`, `arrow add`, `frame add`, `comment add|reply|resolve`.
- Updates: `item update --id <ci_id> --rev <n> ...`, `item delete --id <ci_id> --rev <n>`.

Terminals and agents launched from a board receive `ORCA_CANVAS_BOARD_ID` in their startup environment ([`use-canvas-create.ts`](../src/renderer/src/components/canvas/create/use-canvas-create.ts)), which the CLI uses as the default `--board`. The bundled `orca-canvas` skill guide is packaged in [`src/cli/skills/bundled-skill-guides.ts`](../src/cli/skills/bundled-skill-guides.ts) and [`src/main/skills/bundled-skill-install/bundled-skill-sources.ts`](../src/main/skills/bundled-skill-install/bundled-skill-sources.ts).

## 3. Live Layer

The live layer is derived in memory from persisted `pane` items, `board.runs`, `board.pins`, and live `RunGraph` subscriptions; live agent/task/Run nodes are never persisted directly.

- **Run binding** ([`canvas-run-binding.ts`](../src/main/runtime/canvas/canvas-run-binding.ts)): when local Runs change (`CanvasService.noteRunsChanged`), `bindRunToBoards` automatically binds a Run (`source: 'auto'`) to any board holding the Run's coordinator pane or coordinator bot that has no entry for that Run yet. Manual attach/detach uses `CanvasBoardMenu.tsx` / `CanvasAttachRunDialog.tsx` (`canvas.runAttach`, `canvas.runDetach`); detaching writes `state: 'detached'` so auto-binding never reattaches that Run.
- **Graph subscriptions & adapter**: [`use-run-graph-subscriptions.ts`](../src/renderer/src/components/canvas/live/use-run-graph-subscriptions.ts) subscribes to `orchestration.runGraphSubscribe` per bound Run (`method_not_found` -> `unsupported`, `run_not_found` -> `missing`, transient drops -> backoff reconnect). [`buildLiveLayer`](../src/renderer/src/components/canvas/live/run-graph-adapter.ts) merges free `pane` items and bound Runs, deduplicating panes by host + leaf identity (`paneIdentity`).
- **Layout & edges**: [`layoutRun`](../src/renderer/src/components/canvas/live/run-layout.ts) arranges a Run frame with coordinator + workers by dispatch depth in the top lane (`AGENT_CARD` 320×260) and tasks by dependency depth in the bottom lane (`TASK_CARD` 240×72), collapsing cleanly to its 44px header row. User drags persist offsets into `board.pins` (or item coordinates for persisted items) via `dragStopOps` ([`live-drag-ops.ts`](../src/renderer/src/components/canvas/live/live-drag-ops.ts)), with rollback tokens in [`geometry-rollback.ts`](../src/renderer/src/components/canvas/live/geometry-rollback.ts). [`buildRunEdges`](../src/renderer/src/components/canvas/live/run-graph-edges.ts) creates `canvasDependency`, `canvasDispatch`, `canvasAssign`, and transient `canvasMessage` pulse edges, rendered by [`CanvasLiveEdges.tsx`](../src/renderer/src/components/canvas/live/edges/CanvasLiveEdges.tsx).
- **Semantic zoom & rendering**: [`CANVAS_COMPACT_ZOOM = 0.4`](../src/renderer/src/components/canvas/live/semantic-zoom.ts). Below 40% zoom, [`AgentCardNode.tsx`](../src/renderer/src/components/canvas/live/nodes/AgentCardNode.tsx) hides `AgentCardMirror` and `AgentCardFooter` and renders only the header and state label. [`reuseStableNodes`](../src/renderer/src/components/canvas/live/reuse-stable-nodes.ts) preserves node object references between updates, and `ReactFlow` enables `onlyRenderVisibleElements` ([`CanvasSurface.tsx`](../src/renderer/src/components/canvas/surface/CanvasSurface.tsx)).
- **Session controls**: local agent cards mount [`AgentCardFooter.tsx`](../src/renderer/src/components/canvas/live/nodes/AgentCardFooter.tsx) with inline gate approval/denial (`AgentCardGate`), send/reply composer (`AgentCardSendRow`), **Open as tab**, **Stop worker**, **Keep open**, **Release worker**, and **Close** (with confirmation dialog). Remote cards show status only.
- **View options**: persisted per profile in `localStorage` under `orca.canvas.viewOptions.v1` ([`canvas-view-options.ts`](../src/renderer/src/components/canvas/state/canvas-view-options.ts), [`CanvasViewOptionsMenu.tsx`](../src/renderer/src/components/canvas/toolbar/CanvasViewOptionsMenu.tsx)): `background` (`dots | lines | none`), `edgeStyle` (`default | curved | step | straight`), `messageAnimations`, `snapToGrid` (20px), `minimapDefault`, and `defaultNoteColor`.

## 4. Focus (Live Terminal Portal & Browser Handoff)

[`useCanvasLivePane`](../src/renderer/src/components/canvas/focus/canvas-live-pane.ts) maintains a single focus slot per window, holding either an active `live` terminal card or a `pendingBrowser` tab-open request:

- **Agent/terminal cards**: resting local cards display a read-only [`AgentCardMirror`](../src/renderer/src/components/canvas/live/nodes/AgentCardMirror.tsx) (`AgentTerminalPreview mode="mirror"`). Double-clicking a card or pressing `Enter` when it is the single selected node ([`canvas-live-keys.ts`](../src/renderer/src/components/canvas/focus/canvas-live-keys.ts)) opens [`AgentCardLive`](../src/renderer/src/components/canvas/live/nodes/AgentCardLive.tsx). `AgentCardLive` requests background worktree mounting if needed and portals the real terminal into the card via `setTerminalPortals('canvas', ...)`, sizing the portal target by `zoom * 100%` and applying `scale(1 / zoom)` so xterm pointer geometry runs at net scale `1`. Pressing `Esc` (outside xterm/node controls), clicking the close button, or leaving the board/view (`useCloseLivePaneOnLeave`) returns the card to mirror mode.
- **Browser cards**: parked browser guests do not emit screencast frames and local IPC has no binary frame transport. Focusing a browser card (`Enter`, double-click, or **Open as tab**) runs [`focusCanvasBrowser`](../src/renderer/src/components/canvas/focus/focus-canvas-browser.ts), which clears any live terminal slot and activates or reopens the real Orca browser tab ([`open-canvas-browser.ts`](../src/renderer/src/components/canvas/browser/open-canvas-browser.ts)).
- **CLI focus**: `orca canvas focus` emits over `canvas.focusSubscribe`, handled by [`use-canvas-focus-requests.ts`](../src/renderer/src/components/canvas/focus/use-canvas-focus-requests.ts) and [`use-apply-canvas-focus.ts`](../src/renderer/src/components/canvas/focus/use-apply-canvas-focus.ts) to open the board and select/center the requested node or item ID.

## 5. Whiteboard Tools

### Notes, text, shapes, frames, and properties bar

Whiteboard nodes live in [`src/renderer/src/components/canvas/whiteboard/`](../src/renderer/src/components/canvas/whiteboard/):

- `NoteNode.tsx` renders markdown via `CommentMarkdownAsync` (`math={false}`, `renderMermaid={false}`) and edits inline through `NoteDraftEditor.tsx` + `NoteConflictDialog.tsx` when an item's `rev` changes during editing.
- `TextNode.tsx`, `ShapeNode.tsx` (`rectangle`, `ellipse`, `diamond`), and `FrameNode.tsx` support inline editing, resize handles (`NodeResizeHandles.tsx`), and automatic frame containment (`frame-membership.ts`).
- [`CanvasPropertiesBar.tsx`](../src/renderer/src/components/canvas/properties/CanvasPropertiesBar.tsx) shows contextual controls (fill color, stroke color/width via `StrokeControls.tsx`, arrow heads, font size ±2, lock/unlock, z-order front/forward/backward/back, and `BrowserNodeActions.tsx`), clamped inside viewport bounds clear of toolbar, zoom, and minimap panels (`clamp-to-bounds.ts`). It uses roving arrow-key focus and can be entered with `Shift+P`.

### Ink and partial eraser

- **Drawing** ([`src/renderer/src/components/canvas/ink/`](../src/renderer/src/components/canvas/ink/)): `InkDraftLayer.tsx` captures pointer samples, simplifies them with iterative Douglas–Peucker ([`ink-simplify.ts`](../src/renderer/src/components/canvas/ink/ink-simplify.ts), starting at tolerance `0.75 / zoom` and doubling until `<= 2000` points), and renders filled outlines with `perfect-freehand` ([`ink-stroke-path.ts`](../src/renderer/src/components/canvas/ink/ink-stroke-path.ts), default stroke width `4`, simulating pressure only when points lack pressure values).
- **Partial erase** ([`ink-partial-erase.ts`](../src/renderer/src/components/canvas/ink/ink-partial-erase.ts), [`use-ink-eraser.ts`](../src/renderer/src/components/canvas/ink/use-ink-eraser.ts)): sweeps compute exact segment-vs-capsule intersections at reach `8 / zoom + (strokeWidth ?? 4) / 2` ([`ink-erase-hit-test.ts`](../src/renderer/src/components/canvas/ink/ink-erase-hit-test.ts)), interpolating pressure at cut points and dropping fragments with `< 2` points or length `< 1` board unit. Live previews update only affected strokes via `ink-erase-preview-store.ts`. On release, [`buildPartialEraseOps`](../src/renderer/src/components/canvas/ink/ink-partial-erase-ops.ts) emits one `applyUserOps` batch containing `delete` of each cut stroke, `0..N` `create` ops for surviving fragments (inheriting `stroke`, `strokeWidth`, and `frameId`), plus `update` ops detaching any arrows/comments bound to the deleted stroke. [`InkEraseUndoBudget`](../src/renderer/src/components/canvas/undo/canvas-delete-undo-budget.ts) checks board item/point ceilings, the 200-op apply limit, and the paired request byte budget (`PAIRED_REQUEST_PARAMS_MAX_BYTES` minus per-op remap headroom) so the resulting batch stays undoable.

### Arrows

[`src/renderer/src/components/canvas/arrows/`](../src/renderer/src/components/canvas/arrows/) implements `ArrowNode.tsx`, `ArrowDraftLayer.tsx`, and [`arrow-geometry.ts`](../src/renderer/src/components/canvas/arrows/arrow-geometry.ts). `resolveArrow` resolves `{ itemId }` anchors against live and whiteboard node bounding boxes, computing outline exit points (`outlineExit`) for rectangle, ellipse, and diamond geometry plus a 4-unit gap, and renders a 32-unit dangling stub if one bound target disappears. [`ArrowEndHandles.tsx`](../src/renderer/src/components/canvas/arrows/ArrowEndHandles.tsx) supports dragging endpoints to rebind and nudging free coordinate endpoints with arrow keys (`1` unit, or `10` with `Shift`).

### Comments

[`src/renderer/src/components/canvas/comments/`](../src/renderer/src/components/canvas/comments/) renders comment pins (`CommentPinNode.tsx`) and thread popovers (`CommentThreadPopover.tsx`, `CommentComposer.tsx`). Comments can stand alone or follow an item via `attachedTo`, support threaded replies (`comment-reply`) and resolve/reopen (`comment-resolve`, toggled in the toolbar via **Show resolved**), and display bot badges plus **Open chat** when created by `bots.canvasAsk` (`AskedBotPinFace.tsx`, `AskedBotOpenChat.tsx`).

## 6. Bots, Ask Bot, and Ask AI

- **Bot nodes** ([`BotNode.tsx`](../src/renderer/src/components/canvas/live/BotNode.tsx), [`BotNodePicker.tsx`](../src/renderer/src/components/canvas/live/BotNodePicker.tsx)): render persisted `bot` items (`avatar` or `card`, 2D only) bound to a host's bot catalog, displaying live presence (`ready`, `offline`, `pending`, `disabled`, `ended`), activity lines, up to 3 worker chips, state-transition cues (`nudge` / `settle` in [`BotNodeMotion.ts`](../src/renderer/src/components/canvas/live/BotNodeMotion.ts), paused offscreen and under `prefers-reduced-motion`), and `canvasDispatch` edges to worker panes on the board ([`BotNodeEdges.ts`](../src/renderer/src/components/canvas/live/BotNodeEdges.ts)).
- **Terminal-to-bot drop** ([`canvas-bot-drop.ts`](../src/renderer/src/components/canvas/ask/canvas-bot-drop.ts)): dragging a single terminal/agent card onto an active bot node opens the **Hand to bot** confirmation dialog when the worktree and host match, then returns the card to its original position.
- **Ask bot** ([`bots-canvas-ask.ts`](../src/main/runtime/rpc/methods/bots-canvas-ask.ts), [`bot-canvas-ask.ts`](../src/shared/bots/bot-canvas-ask.ts), [`AskBotPopover.tsx`](../src/renderer/src/components/canvas/ask/AskBotPopover.tsx)): triggered from `Shift+B`, right-click context menu (`canvas-ask-context-menu.ts`), or the Prompt Bar's **Bot** tab. Requires a selection (`<= 200` items and/or `<= 20` Runs; selecting a frame includes its children) and an objective (`<= 4,000` chars). The host enforces `personOnly`, writes a comment pin stamped with `askedBot` before dispatching, formats up to `12,000` chars of selected content inside `----- BEGIN BOARD CONTENT -----` / `----- END BOARD CONTENT -----` untrusted-data fences, and sends to either the bot's Home Chat or a new chat session. If dispatch fails before sending begins, the host rolls back the comment (and closes the new chat); if delivery fails after sending started, `bots.canvasAsk` returns `delivery: 'unknown'` and keeps the pin linked to the chat.
- **Ask AI prompt bar** ([`CanvasPromptBar.tsx`](../src/renderer/src/components/canvas/ask/CanvasPromptBar.tsx), [`start-canvas-agent-ask.ts`](../src/renderer/src/components/canvas/ask/start-canvas-agent-ask.ts), [`canvas-agent-prompt.ts`](../src/renderer/src/components/canvas/ask/canvas-agent-prompt.ts)): opened with `/` or the toolbar button. Offers **Default agent** (enabled only on the local board host via [`canAskAgentOnBoard`](../src/renderer/src/components/canvas/ask/canvas-ask-agent-availability.ts)) and **Bot** (enabled when bots are turned on and a selection exists). Choosing **Default agent** launches the workspace's default agent as a new `pane` on the board with `ORCA_CANVAS_BOARD_ID`, invokes the `orca-canvas` skill, includes the fenced selection or whole-board summary, and tracks prompt delivery—showing a **Copy prompt** fallback if prompt handoff is not confirmed.

## 7. Files, Images, and Browser Pins

### Files and board assets

[`FileNodeIntake.ts`](../src/renderer/src/components/canvas/items/FileNodeIntake.ts) ingests files from drag-and-drop, paste, or the toolbar file picker (`Paperclip`):

- **Workspace files** (`source.kind === 'worktree'`): validated and previewed on demand via `canvas.workspaceFileRead` ([`canvas-workspace-file.ts`](../src/main/runtime/canvas/canvas-workspace-file.ts)), verifying containment inside the resolved workspace root and supporting conditional `ifVersion` refreshes.
- **Uploaded assets** (`source.kind === 'asset'`): streamed in chunks via `canvas.assetUploadStart` / `Append` / `Commit` / `Abort` into content-addressed SHA-256 blobs under `<profile>/canvas-assets/` ([`canvas-asset-store.ts`](../src/main/runtime/canvas/canvas-asset-store.ts)). Limits: `50 MiB` per file (`AGENT_SESSION_ATTACHMENT_MAX_BYTES`), `250 MiB` unique assets per board ([`canvas-asset-board-budget.ts`](../src/main/runtime/canvas/canvas-asset-board-budget.ts)), and at most `4` concurrent uploads (`5 min` idle TTL).
- **Previews** ([`canvas-asset-store-preview.ts`](../src/main/runtime/canvas/canvas-asset-store-preview.ts)): images (`<= 8 MiB` source, `<= 8192px` per side) are returned as PNG thumbnails (`<= 512 KiB`, static first frame for GIFs via [`canvas-static-gif.ts`](../src/main/runtime/canvas/canvas-static-gif.ts)); UTF-8 text files up to `4096` bytes render inline text previews; larger or binary files render as generic file cards.
- **Garbage collection** ([`canvas-asset-store-gc.ts`](../src/main/runtime/canvas/canvas-asset-store-gc.ts), [`canvas-asset-recovery-inventory.ts`](../src/main/persistence/loading-store/canvas-state/canvas-asset-recovery-inventory.ts)): runs under `CanvasAssetStore.runExclusive` against live boards plus recovery generations, marking unreferenced blobs with `.orphan-<hash>` for a `7-day` grace window before deletion and removing stale `.upload-*.part` files after `1 hour`.

### Browser cards and annotation pins

Browser items ([`BrowserNode.tsx`](../src/renderer/src/components/canvas/browser/BrowserNode.tsx), [`BrowserCreatePopover.tsx`](../src/renderer/src/components/canvas/browser/BrowserCreatePopover.tsx), [`canvas-snapshot-capture.ts`](../src/renderer/src/components/canvas/browser/canvas-snapshot-capture.ts)) capture a browser tab's viewport screenshot (gated by `useBrowserSnapshotPermission`, `<= 8 MiB` / `8192px`) and viewport/selector geometry, upload the image as a canvas asset, and store a `browser` item with redacted URL/title.

- **Annotation pins**: stored as `comment` items with `pageRef` (`itemId`, normalized `rect`, CSS `selector`, `rectPage`, `sourceFile`, `intent`, `priority`, optional `orphaned` and `originId`). Users can draw new pins directly on the snapshot (`BrowserPinLayer.tsx`) or send Design Mode annotations to a board via **Put on canvas** ([`BrowserAnnotationCanvasButton.tsx`](../src/renderer/src/components/browser-pane/annotate/BrowserAnnotationCanvasButton.tsx), [`put-browser-annotations.ts`](../src/renderer/src/components/canvas/browser/put-browser-annotations.ts)).
- **Refresh & drift**: `BrowserNode` flags snapshots as **Outdated** when the linked tab URL changes, **Browser tab closed** when the tab is gone, or **Browser host unavailable** when its host is offline. **Refresh snapshot** re-evaluates pin selectors and marks unmatched pins `orphaned` in an unplaced pin list rather than deleting them.
- **Sending pins**: [`BrowserSendPinsButton.tsx`](../src/renderer/src/components/canvas/browser/BrowserSendPinsButton.tsx) sends pins to a running workspace agent (with cropped snapshot PNGs via [`browser-pin-agent-send.ts`](../src/renderer/src/components/canvas/browser/browser-pin-agent-send.ts) and [`browser-pin-crop.ts`](../src/renderer/src/components/canvas/browser/browser-pin-crop.ts)) or asks a bot about the pinned browser context.

## 8. Undo and Redo

Undo/redo is maintained per board and per renderer session (not persisted) in [`src/renderer/src/components/canvas/undo/`](../src/renderer/src/components/canvas/undo/):

- [`canvas-undo-store.ts`](../src/renderer/src/components/canvas/undo/canvas-undo-store.ts) keeps up to `100` undo and `100` redo steps per board. Only user-initiated ops routed through [`applyUserOps`](../src/renderer/src/components/canvas/undo/apply-user-ops.ts) are recorded; agent/CLI writes never enter the user's stack.
- [`board-write-queue.ts`](../src/renderer/src/components/canvas/undo/board-write-queue.ts) serializes board writes and undo/redo steps per board.
- [`invert-canvas-ops.ts`](../src/renderer/src/components/canvas/undo/invert-canvas-ops.ts) computes inverse `canvas.apply` batches guarded by `expectedRev`. When recreating deleted items generates new `ci_*` IDs, [`canvas-undo-history.ts`](../src/renderer/src/components/canvas/undo/canvas-undo-history.ts) tracks ID aliases and [`complete-canvas-undo.ts`](../src/renderer/src/components/canvas/undo/complete-canvas-undo.ts) / [`resume-canvas-undo.ts`](../src/renderer/src/components/canvas/undo/resume-canvas-undo.ts) run a second phase to reattach referencing arrows or comments.
- If a target item changed since the recorded step (`rev` mismatch), the step is skipped with a toast so concurrent agent edits are never overwritten.
- On ambiguous transport/timeout failures, the step is requeued and [`reconcile-canvas-undo.ts`](../src/renderer/src/components/canvas/undo/reconcile-canvas-undo.ts) inspects a fresh host snapshot (using a bounded 4,000-ID per-board window record) before replaying or adopting landed writes. Capacity refusals (`limit_exceeded`) on creates also stay on the stack so the user can retry after freeing space.

## 9. Known Limits

- **Experimental & unbound shortcut**: requires **Settings → Experimental → Agents Canvas** (`showCanvasButton`); the global `view.canvas` shortcut has no default binding ([`definitions-canvas.ts`](../src/shared/keybindings/definitions-canvas.ts)).
- **Host locality & mobile**: boards live on the runtime that created them. Paired web boards disable the **Default agent** Ask AI destination (`canAskAgentOnBoard`), **New agent** / **New terminal** / **Add to Canvas** target local workspaces only, remote agent cards have no terminal preview or local footer controls, and mobile clients are not supported for canvas file/asset RPCs (`requireMediaCaller`).
- **No UI toggle for `agentsMayEditUserItems`**: enforced on the host (`canvas-permission.ts`) and configurable via `canvas.boardSettings`, but not exposed in the board menu UI yet.
- **Browser snapshots, not live embeds**: browser nodes display captured PNG snapshots; focusing a browser node opens its real Orca browser tab instead of streaming live frames into the canvas.
- **2D bots only**: bot nodes support `avatar` and `card` 2D modes; 3D bot avatars are not implemented.
- **Partial ink erase semantics**: because ink points cannot be patched in place, split fragments and undone strokes receive `author: { kind: 'user' }` and top-of-stack `z` (preserving relative z-order within the batch). During live drag, `InkEraseUndoBudget.admit` does not yet count detached arrow/comment `update` ops (commit still enforces the full budget safely), and undoing a batch close to the 200-op ceiling can fail if fragments later gain attached arrows or comments (`canvas-undo-actions.ts`).
- **200-op batch ceiling on high-fan-out deletes**: deleting an item with ~200+ attached comments/arrows cannot fit in a single `canvas.apply` batch (`CANVAS_MAX_OPS_PER_APPLY = 200`); a compound host delete/restore RPC is deferred.
- **Undo reconciliation edge cases**: in a mixed batch after a lost reply, an adopted `create` can lose its inverse if a sibling `update` advanced concurrently; a capacity-blocked step stays at the top of the stack until board capacity frees up; coincidental identical user-authored creates or delayed writes landing after snapshot comparison can cause adoption or duplicates; the per-board window ID record holds 4,000 IDs.
- **Hard capacity caps**: `2000` items/board, `100,000` ink points/board (`2000`/stroke), `20,000` chars/text field, `200` ops/apply, `50 MiB`/uploaded file, `250 MiB` unique assets/board, `100` undo/redo steps per board session.
