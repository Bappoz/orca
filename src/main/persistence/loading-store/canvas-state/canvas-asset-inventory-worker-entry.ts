import { parentPort, workerData } from 'node:worker_threads'
import { canvasAssetReferences } from '../../../runtime/canvas/canvas-asset-references'
import { installWorkerSendLedger } from '../../../worker-threads/worker-send-ledger'
import { isRecord } from '../../profile-state/documents/profile-state-document-validation'
import { readCanvasAssetRecoveryInventory } from './canvas-asset-recovery-inventory'

installWorkerSendLedger('orca-canvas-asset-inventory')

const port = parentPort
const location: unknown = workerData
if (
  !port ||
  !isRecord(location) ||
  typeof location.dataFile !== 'string' ||
  typeof location.databaseFile !== 'string' ||
  typeof location.profileId !== 'string'
) {
  throw new Error('Invalid Canvas asset inventory worker request')
}

void readCanvasAssetRecoveryInventory({
  dataFile: location.dataFile,
  databaseFile: location.databaseFile,
  profileId: location.profileId
})
  .then(
    (inventory) => port.postMessage(inventory && [...canvasAssetReferences(inventory)]),
    () => port.postMessage(undefined)
  )
  .finally(() => port.close())
