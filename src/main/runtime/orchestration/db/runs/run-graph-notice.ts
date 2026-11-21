import type Database from '../../../../sqlite/sync-database'

const NOTICE_FUNCTION = 'orca_run_graph_changed'

// The columns readRunGraph projects; a write touching none of the others cannot change the graph.
const DISPATCH_PROJECTED_COLUMNS = [
  'run_id',
  'id',
  'task_id',
  'status',
  'depth',
  'creator_dispatch_id',
  'assignee_handle',
  'assignee_pane_key',
  'created_at'
]
const MESSAGE_PROJECTED_COLUMNS = [
  'run_id',
  'to_handle',
  'from_handle',
  'type',
  'subject',
  'thread_id'
]

const changed = (before: string, after: string, columns: readonly string[]): string =>
  columns.map((column) => `${before}.${column} IS NOT ${after}.${column}`).join(' OR ')

/** Runs whose graph (Run row, Tasks, Dispatches, mail) changed, told once per tick after the writes,
 *  so a reader rereads committed rows and never runs inside a trigger. */
export class RunGraphChanges {
  private readonly listeners = new Set<(runIds: ReadonlySet<string>) => void>()
  private pending: Set<string> | null = null
  private closed = false

  subscribe(listener: (runIds: ReadonlySet<string>) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  note(runId: string): void {
    if (this.closed || this.listeners.size === 0) {
      return
    }
    if (this.pending) {
      this.pending.add(runId)
      return
    }
    const pending = new Set([runId])
    this.pending = pending
    queueMicrotask(() => {
      this.pending = null
      if (this.closed) {
        return
      }
      for (const listener of this.listeners) {
        try {
          listener(pending)
        } catch (error) {
          // One broken reader must not starve the others or escape the microtask.
          console.warn('[orchestration] run graph listener failed', error)
        }
      }
    })
  }

  close(): void {
    this.closed = true
    this.pending = null
    this.listeners.clear()
  }
}

/**
 * Calls `notice` with the Run id on every write to a Run or Task row, on a Dispatch write that changes a
 * column the graph shows, and on a message insert or a change to the columns it shows, whichever writer
 * made it. Heartbeats (messages and `last_heartbeat_at`) and delivery/read-state updates are left out:
 * they fire constantly and never change the graph. Message DELETEs are left out too: any DELETE trigger
 * turns `DELETE FROM messages` into a row-by-row delete (SQLite skips its truncate), so a reset that
 * clears mail announces its Runs itself (resetMessages). Same TEMP-trigger rules as worker-status-notice:
 * this connection only, and a rolled-back change still calls it.
 */
export function installRunGraphNotice(
  db: Database.Database,
  notice: (runId: string) => void
): void {
  db.function(NOTICE_FUNCTION, (runId: unknown) => {
    try {
      if (typeof runId === 'string') {
        notice(runId)
      }
    } catch (error) {
      // A throw here would fail the write that fired it.
      console.warn('[orchestration] run graph notice failed', error)
    }
    return null
  })
  const rowTriggers = (table: string, column: string, updateWhen = ''): string => `
    CREATE TEMP TRIGGER IF NOT EXISTS orca_run_graph_${table}_insert
    AFTER INSERT ON main.${table}
    BEGIN SELECT ${NOTICE_FUNCTION}(NEW.${column}); END;
    CREATE TEMP TRIGGER IF NOT EXISTS orca_run_graph_${table}_update
    AFTER UPDATE ON main.${table}${updateWhen}
    BEGIN
      SELECT ${NOTICE_FUNCTION}(OLD.${column}) WHERE OLD.${column} IS NOT NEW.${column};
      SELECT ${NOTICE_FUNCTION}(NEW.${column});
    END;
    CREATE TEMP TRIGGER IF NOT EXISTS orca_run_graph_${table}_delete
    AFTER DELETE ON main.${table}
    BEGIN SELECT ${NOTICE_FUNCTION}(OLD.${column}); END;`
  db.exec(`
    ${rowTriggers('runs', 'id')}
    ${rowTriggers('tasks', 'run_id')}
    ${rowTriggers(
      'dispatch_contexts',
      'run_id',
      `
    WHEN ${changed('OLD', 'NEW', DISPATCH_PROJECTED_COLUMNS)}`
    )}
    CREATE TEMP TRIGGER IF NOT EXISTS orca_run_graph_messages_insert
    AFTER INSERT ON main.messages
    WHEN NEW.type <> 'heartbeat'
    BEGIN SELECT ${NOTICE_FUNCTION}(NEW.run_id); END;
    CREATE TEMP TRIGGER IF NOT EXISTS orca_run_graph_messages_update
    AFTER UPDATE ON main.messages
    WHEN (OLD.type <> 'heartbeat' OR NEW.type <> 'heartbeat')
      AND (${changed('OLD', 'NEW', MESSAGE_PROJECTED_COLUMNS)})
    BEGIN
      SELECT ${NOTICE_FUNCTION}(OLD.run_id) WHERE OLD.run_id IS NOT NEW.run_id;
      SELECT ${NOTICE_FUNCTION}(NEW.run_id);
    END;
  `)
}
