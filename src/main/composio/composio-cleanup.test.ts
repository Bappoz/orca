import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { initDataPath } from '../persistence/loading-store/user-data-path'
import { ComposioCleanup, composioCleanupFile } from './composio-cleanup'

vi.mock('../../shared/app-lifecycle/app-environment', () => ({ getAppEnvironment: vi.fn() }))

const fileName = 'composio-pending-cleanup.json'
let root: string
let legacyFile: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'orca-composio-cleanup-'))
  const home = join(root, 'home')
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  expect(homedir()).toBe(home)
  legacyFile = join(home, '.orca', fileName)
  mkdirSync(dirname(legacyFile), { recursive: true })
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

function useProfile(userData: string, isPackaged = true): ComposioCleanup {
  const appData = join(root, 'app-data')
  vi.mocked(getAppEnvironment).mockReturnValue({
    getPath: (name) => (name === 'appData' ? appData : userData),
    getAppPath: () => root,
    getVersion: () => '0.0.0',
    isPackaged: () => isPackaged,
    onWillQuit: () => {},
    exit: () => {},
    getAppMetrics: () => []
  })
  initDataPath()
  return new ComposioCleanup(composioCleanupFile())
}

describe('Composio cleanup storage', () => {
  it('reads and writes only the isolated profile queue', () => {
    const legacy = '{"bots":[{"botId":"legacy","project":"old-project"}]}\n'
    writeFileSync(legacyFile, legacy)
    const userData = join(root, 'isolated-profile')
    const cleanup = useProfile(userData)

    expect(cleanup.pending()).toEqual([])
    cleanup.add({ botId: 'isolated', project: null })

    expect(readFileSync(join(userData, fileName), 'utf8')).toBe(
      '{"bots":[{"botId":"isolated","project":null}]}\n'
    )
    expect(readFileSync(legacyFile, 'utf8')).toBe(legacy)
  })

  it('imports the legacy queue once into the packaged default profile', () => {
    const legacy = '{"bots":[{"botId":"legacy","project":"old-project"}]}\n'
    writeFileSync(legacyFile, legacy)
    const userData = join(root, 'app-data', 'orca')
    const cleanup = useProfile(userData)

    expect(cleanup.pending()).toEqual([{ botId: 'legacy', project: 'old-project' }])
    expect(readFileSync(join(userData, fileName), 'utf8')).toBe(legacy)
    cleanup.relabel('old-project', 'new-project')

    expect(useProfile(userData).pending()).toEqual([{ botId: 'legacy', project: 'new-project' }])
    expect(readFileSync(legacyFile, 'utf8')).toBe(legacy)
  })

  it('skips the legacy import for a dev launch redirected to the default path', () => {
    writeFileSync(legacyFile, '{"bots":[{"botId":"legacy","project":null}]}\n')

    expect(useProfile(join(root, 'app-data', 'orca'), false).pending()).toEqual([])
  })
})
