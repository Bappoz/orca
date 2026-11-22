import type {
  RunGraph,
  RunGraphTask
} from '../../../../../shared/orchestration/orchestration-run-graph'

export const AGENT_CARD = { w: 320, h: 260 } as const
export const TASK_CARD = { w: 240, h: 72 } as const
export const RUN_FRAME_MIN = { w: 360, h: 96 } as const
export const RUN_FRAME_HEADER = 44
const COLUMN_GAP = 64
const ROW_GAP = 20
const LANE_GAP = 48
const PADDING = 24

type Point = { x: number; y: number }

/** Positions relative to the Run frame's top-left corner. */
export type RunLayout = {
  size: { w: number; h: number }
  agents: Map<string, Point>
  tasks: Map<string, Point>
  coordinatorPaneKey: string | null
}

type Entry = { id: string; column: number; createdAt: string }

function byCreation(a: Entry, b: Entry): number {
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1
}

/** Places entries column by column; returns their positions and the lane's extent. */
function placeLane(
  entries: Entry[],
  card: { w: number; h: number },
  top: number
): { positions: Map<string, Point>; width: number; height: number } {
  const columns = new Map<number, Entry[]>()
  for (const entry of entries) {
    columns.set(entry.column, [...(columns.get(entry.column) ?? []), entry])
  }
  const positions = new Map<string, Point>()
  let width = 0
  let height = 0
  for (const [column, members] of columns) {
    members.sort(byCreation).forEach((entry, row) => {
      positions.set(entry.id, {
        x: PADDING + column * (card.w + COLUMN_GAP),
        y: top + row * (card.h + ROW_GAP)
      })
    })
    width = Math.max(width, (column + 1) * (card.w + COLUMN_GAP) - COLUMN_GAP)
    height = Math.max(height, members.length * (card.h + ROW_GAP) - ROW_GAP)
  }
  return { positions, width, height }
}

/** Dependency depth per task, iteratively; a dependency cycle drops the back edge, unknown deps count as none. */
function dependencyDepths(tasks: RunGraphTask[]): Map<string, number> {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const depths = new Map<string, number>()
  const visiting = new Set<string>()
  for (const root of tasks) {
    const stack: string[] = [root.id]
    for (let id = stack.at(-1); id !== undefined; id = stack.at(-1)) {
      if (depths.has(id)) {
        stack.pop()
        continue
      }
      visiting.add(id)
      const deps = (byId.get(id)?.deps ?? []).filter(
        (dep) => byId.has(dep) && dep !== id && !(visiting.has(dep) && !depths.has(dep))
      )
      const pending = deps.find((dep) => !depths.has(dep))
      if (pending) {
        stack.push(pending)
        continue
      }
      depths.set(id, deps.length === 0 ? 0 : 1 + Math.max(...deps.map((dep) => depths.get(dep)!)))
      visiting.delete(id)
      stack.pop()
    }
  }
  return depths
}

/** Layered layout of one Run: agents on top (coordinator, then worker depth), tasks below
 *  (dependency depth); rows by creation time. Only panes in `ownedPaneKeys` get a slot. */
export function layoutRun(graph: RunGraph, ownedPaneKeys: ReadonlySet<string>): RunLayout {
  const coordinator = graph.run.coordinatorPaneKey
  const coordinatorPaneKey = coordinator && ownedPaneKeys.has(coordinator) ? coordinator : null

  const workers = new Map<string, { depth: number; createdAt: string }>()
  for (const d of graph.dispatches) {
    const pane = d.assigneePaneKey
    if (!pane || pane === coordinatorPaneKey || !ownedPaneKeys.has(pane)) {
      continue
    }
    const seen = workers.get(pane)
    workers.set(pane, {
      depth: Math.min(seen?.depth ?? d.depth, d.depth),
      createdAt: seen && seen.createdAt < d.createdAt ? seen.createdAt : d.createdAt
    })
  }
  const depthColumns = [...new Set([...workers.values()].map((w) => w.depth))].sort((a, b) => a - b)
  const offset = coordinatorPaneKey ? 1 : 0
  const agentEntries: Entry[] = [...workers].map(([id, w]) => ({
    id,
    column: offset + depthColumns.indexOf(w.depth),
    createdAt: w.createdAt
  }))
  if (coordinatorPaneKey) {
    agentEntries.push({ id: coordinatorPaneKey, column: 0, createdAt: graph.run.createdAt })
  }

  const top = PADDING + RUN_FRAME_HEADER
  const agents = placeLane(agentEntries, AGENT_CARD, top)
  const taskTop = agents.height > 0 ? top + agents.height + LANE_GAP : top
  const depths = dependencyDepths(graph.tasks)
  const tasks = placeLane(
    graph.tasks.map((task) => ({
      id: task.id,
      column: depths.get(task.id) ?? 0,
      createdAt: task.createdAt
    })),
    TASK_CARD,
    taskTop
  )

  const contentBottom = tasks.height > 0 ? taskTop + tasks.height : top + agents.height
  return {
    size: {
      w: Math.max(RUN_FRAME_MIN.w, PADDING * 2 + Math.max(agents.width, tasks.width)),
      h: Math.max(RUN_FRAME_MIN.h, contentBottom + PADDING)
    },
    agents: agents.positions,
    tasks: tasks.positions,
    coordinatorPaneKey
  }
}
