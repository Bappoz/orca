import { lstat, readFile, readdir } from 'node:fs/promises'
import { isPathAbsentError } from '../../../filesystem/local-file-io/filesystem-path-containment'
import { dirname } from 'node:path'
import { profileStateDatabaseBackupsAsync } from '../../profile-state/backup/profile-state-backup-path'
import { readProfileStateDomain } from '../../profile-state/documents/profile-state-domain-reader'
import { profileStateJsonExportPathsAsync } from '../../profile-state/legacy-json/profile-state-export-path'
import {
  PROFILE_STATE_LEGACY_BACKUP_COUNT,
  profileStateLegacyBackupPath
} from '../../profile-state/legacy-json/profile-state-legacy-backup-path'

export type CanvasAssetRecoveryLocation = {
  dataFile: string
  databaseFile: string
  profileId: string
}

/** Worker-only: include all startup/recovery sources, including SQLite read snapshots. */
export async function readCanvasAssetRecoveryInventory(
  options: CanvasAssetRecoveryLocation
): Promise<readonly unknown[] | undefined> {
  const { dataFile, databaseFile, profileId } = options
  if (
    (await readdir(dirname(databaseFile))).some((name) => name.startsWith('profile-state-corrupt-'))
  ) {
    return undefined
  }
  const roots: unknown[] = []
  const databases = [
    databaseFile,
    ...(await profileStateDatabaseBackupsAsync(databaseFile)).map(({ path }) => path)
  ]
  for (const path of databases) {
    if (!(await lstat(path)).isFile()) {
      return undefined
    }
    const domain = readProfileStateDomain(path, profileId, 'canvasBoards')
    if (domain.kind === 'unreadable') {
      return undefined
    }
    if (domain.kind === 'value') {
      roots.push(domain.value)
    }
  }
  const jsonPaths = [
    dataFile,
    ...(await profileStateJsonExportPathsAsync(dataFile)),
    ...Array.from({ length: PROFILE_STATE_LEGACY_BACKUP_COUNT }, (_, index) =>
      profileStateLegacyBackupPath(dataFile, index)
    )
  ]
  for (const path of jsonPaths) {
    const stat = await lstat(path).catch((error: unknown) => {
      if (!isPathAbsentError(error)) {
        throw error
      }
    })
    if (!stat) {
      continue
    }
    if (!stat.isFile()) {
      return undefined
    }
    const parsed: unknown = JSON.parse(await readFile(path, 'utf8'))
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return undefined
    }
    if ('canvasBoards' in parsed) {
      roots.push(parsed.canvasBoards)
    }
  }
  return roots
}
