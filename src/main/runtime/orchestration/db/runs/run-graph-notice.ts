import type Database from '../../../../sqlite/sync-database'

const NOTICE_FUNCTION = 'orca_run_graph_changed'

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
 * Calls `notice` with the Run id on every write to a Run, Task or Dispatch row, and on each new
 * message, whichever writer made it. Message UPDATEs are left out: delivery marks rows read on every
 * hand-off without changing the graph. Message DELETEs are left out too: any DELETE trigger turns
 * `DELETE FROM messages` into a row-by-row delete (SQLite skips its truncate), so a reset that clears
 * mail announces its Runs itself (resetMessages). Same TEMP-trigger rules as worker-status-notice:
 * any UPDATE fires (no column list, so migrations can still drop columns), this connection only, and
 * a rolled-back change still calls it.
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
  const rowTriggers = (table: string, column: string): string => `
    CREATE TEMP TRIGGER IF NOT EXISTS orca_run_graph_${table}_insert
    AFTER INSERT ON main.${table}
    BEGIN SELECT ${NOTICE_FUNCTION}(NEW.${column}); END;
    CREATE TEMP TRIGGER IF NOT EXISTS orca_run_graph_${table}_update
    AFTER UPDATE ON main.${table}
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
    ${rowTriggers('dispatch_contexts', 'run_id')}
    CREATE TEMP TRIGGER IF NOT EXISTS orca_run_graph_messages_insert
    AFTER INSERT ON main.messages
    BEGIN SELECT ${NOTICE_FUNCTION}(NEW.run_id); END;
  `)
}
