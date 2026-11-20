import { randomUUID } from 'node:crypto'
import { CanvasService } from '../../canvas/canvas-service'
import type { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import { OrcaRuntimeWithOrchestrationDatabaseBinding } from './orchestration-database-binding'

export abstract class OrcaRuntimeWithCanvasOperations extends OrcaRuntimeWithOrchestrationDatabaseBinding {
  // Not field initializers: a base constructor can bind the database before this class's fields run.
  declare private canvasServiceSlot: CanvasService | undefined
  declare private canvasRunWatchSlot: (() => void) | undefined

  /** This runtime's boards (D1: a board lives on the runtime serving the window that made it). */
  getCanvasService(): CanvasService {
    return (this.canvasServiceSlot ??= new CanvasService({
      store: () => this.store,
      readRun: (runId) => {
        const row = this._orchestrationDb?.getRun(runId)
        return row ? { id: row.id, coordinatorPaneKey: row.coordinator_pane_key } : null
      },
      now: () => Date.now(),
      newId: (prefix) => `${prefix}${randomUUID()}`
    }))
  }

  /** Binding runs in main, so a Run binds to its coordinator's boards with no canvas view open (D3). */
  protected bindRunGraphChanges(db: OrchestrationDb): void {
    super.bindRunGraphChanges(db)
    this.canvasRunWatchSlot ??= this.watchOrchestrationRunGraph((runIds) =>
      this.getCanvasService().noteRunsChanged(runIds)
    )
  }
}
