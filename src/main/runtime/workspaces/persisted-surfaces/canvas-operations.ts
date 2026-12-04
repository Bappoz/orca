import { randomUUID } from 'node:crypto'
import { botOfSession } from '../../../bots/bot-session-tabs'
import { CanvasAssetStore } from '../../canvas/canvas-asset-store'
import { collectCanvasAssets } from '../../canvas/canvas-asset-store-gc'
import { CanvasService } from '../../canvas/canvas-service'
import type { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import { currentRunCoordinatorOrcaSessionId } from '../../orchestration/db/runs/run-coordinator-orca-session'
import { OrcaRuntimeWithOrchestrationDatabaseBinding } from './orchestration-database-binding'

export abstract class OrcaRuntimeWithCanvasOperations extends OrcaRuntimeWithOrchestrationDatabaseBinding {
  // Not field initializers: a base constructor can bind the database before this class's fields run.
  declare private canvasAssetCollectionSlot: AbortController | undefined
  declare private canvasServiceSlot: CanvasService | undefined
  declare private canvasRunWatchSlot: (() => void) | undefined

  /** This runtime's boards (D1: a board lives on the runtime serving the window that made it). */
  getCanvasService(): CanvasService {
    if (this.canvasServiceSlot) {
      return this.canvasServiceSlot
    }
    const directory = this.store?.getProfileStorageDirectory?.()
    const assets = directory && new CanvasAssetStore(directory)
    if (assets) {
      const collection = new AbortController()
      this.canvasAssetCollectionSlot = collection
      void collectCanvasAssets(
        assets,
        async () => this.store?.getCanvasAssetInventory?.(collection.signal),
        Date.now(),
        collection.signal
      ).catch((error: unknown) => console.warn('[canvas] Asset collection did not complete', error))
    }
    return (this.canvasServiceSlot = new CanvasService({
      assets: assets || undefined,
      store: () => this.store,
      readRun: (runId) => {
        const row = this._orchestrationDb?.getRun(runId)
        if (!row) {
          return null
        }
        const sessionId = currentRunCoordinatorOrcaSessionId(row)
        return {
          id: row.id,
          coordinatorPaneKey: row.coordinator_pane_key,
          coordinatorBotId: sessionId ? (botOfSession(this.bots, sessionId)?.id ?? null) : null
        }
      },
      now: () => Date.now(),
      newId: (prefix) => `${prefix}${randomUUID()}`
    }))
  }

  closeCanvasAssets(): Promise<void> | undefined {
    this.canvasAssetCollectionSlot?.abort()
    return this.canvasServiceSlot?.closeAssets()
  }

  /** Binding runs in main, so a Run binds to its coordinator's boards with no canvas view open (D3). */
  protected bindRunGraphChanges(db: OrchestrationDb): void {
    super.bindRunGraphChanges(db)
    this.canvasRunWatchSlot ??= this.watchOrchestrationRunGraph((runIds) =>
      this.getCanvasService().noteRunsChanged(runIds)
    )
  }
}
