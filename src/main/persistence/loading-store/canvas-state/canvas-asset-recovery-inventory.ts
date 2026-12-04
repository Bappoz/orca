import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { profileStateDatabaseBackups } from '../../profile-state/backup/profile-state-backup-path'
import { readProfileStateDomain } from '../../profile-state/documents/profile-state-domain-reader'
import { profileStateJsonExportPaths } from '../../profile-state/legacy-json/profile-state-export-path'
import {
  PROFILE_STATE_LEGACY_BACKUP_COUNT,
  profileStateLegacyBackupPath
} from '../../profile-state/legacy-json/profile-state-legacy-backup-path'

/** Include every startup/recovery source the authority can admit. Unknown reads postpone GC. */
export function readCanvasAssetRecoveryInventory(options: {
  dataFile: string
  databaseFile: string
  profileId: string
}): readonly unknown[] | undefined {
  const { dataFile, databaseFile, profileId } = options
  if (
    readdirSync(dirname(databaseFile)).some((name) => name.startsWith('profile-state-corrupt-'))
  ) {
    return undefined
  }
  const roots: unknown[] = []
  const databases = [
    databaseFile,
    ...profileStateDatabaseBackups(databaseFile).map(({ path }) => path)
  ]
  for (const path of databases) {
    if (!lstatSync(path).isFile()) {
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
    ...profileStateJsonExportPaths(dataFile),
    ...Array.from({ length: PROFILE_STATE_LEGACY_BACKUP_COUNT }, (_, index) =>
      profileStateLegacyBackupPath(dataFile, index)
    )
  ]
  for (const path of jsonPaths) {
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat) {
      continue
    }
    if (!stat.isFile()) {
      return undefined
    }
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return undefined
    }
    if ('canvasBoards' in parsed) {
      roots.push(parsed.canvasBoards)
    }
  }
  return roots
}
