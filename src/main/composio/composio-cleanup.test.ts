import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAppEnvironment, setAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { ElectronAppEnvironment } from '../host/electron-app-environment'
import { installOrcadHostAdapters } from '../orcad/host-runtime/orcad-host-adapters'
import { initDataPath } from '../persistence/loading-store/user-data-path'
import { ComposioCleanup, composioCleanupFile } from './composio-cleanup'

vi.mock('../../shared/app-lifecycle/app-environment', () => ({
  getAppEnvironment: vi.fn(),
  setAppEnvironment: vi.fn()
}))
vi.mock('electron', () => ({
  app: {
    get isPackaged() {
      return true
    },
    getPath: vi.fn(),
    getName: vi.fn(),
    commandLine: { hasSwitch: () => false }
  }
}))
vi.mock('../../shared/secure-storage/secret-store', () => ({ setSecretStore: vi.fn() }))
vi.mock('../speech/speech-runtime-service', () => ({ setSpeechServiceFactories: vi.fn() }))

const fileName = 'composio-pending-cleanup.json'
let root: string
let legacyFile: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'orca-composio-cleanup-'))
  const home = join(root, 'home')
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  vi.stubEnv('ORCA_USER_DATA', undefined)
  vi.stubEnv('ORCA_USER_DATA_PATH', undefined)
  vi.stubEnv('ORCA_DEV_USER_DATA_PATH', undefined)
  vi.stubEnv('ORCA_E2E_USER_DATA_DIR', undefined)
  vi.mocked(setAppEnvironment).mockImplementation((environment) => {
    vi.mocked(getAppEnvironment).mockReturnValue(environment)
  })
  expect(homedir()).toBe(home)
  legacyFile = join(home, '.orca', fileName)
  mkdirSync(dirname(legacyFile), { recursive: true })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

function useDesktopProfile(userData: string, appName = 'orca', isPackaged = true): ComposioCleanup {
  const appData = join(root, 'app-data')
  vi.spyOn(app, 'isPackaged', 'get').mockReturnValue(isPackaged)
  vi.mocked(app.getPath).mockImplementation((name) => (name === 'appData' ? appData : userData))
  vi.mocked(app.getName).mockReturnValue(appName)
  setAppEnvironment(new ElectronAppEnvironment())
  vi.stubEnv('ORCA_USER_DATA_PATH', userData)
  initDataPath()
  return new ComposioCleanup(composioCleanupFile())
}

function useOrcadProfile(): ComposioCleanup {
  installOrcadHostAdapters()
  vi.stubEnv('ORCA_USER_DATA_PATH', getAppEnvironment().getPath('userData'))
  initDataPath()
  return new ComposioCleanup(composioCleanupFile())
}

describe('Composio cleanup storage', () => {
  it('reads and writes only the isolated profile queue', () => {
    const legacy = '{"bots":[{"botId":"legacy","project":"old-project"}]}\n'
    writeFileSync(legacyFile, legacy)
    const userData = join(root, 'isolated-profile')
    const cleanup = useDesktopProfile(userData)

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
    const cleanup = useDesktopProfile(userData)

    expect(cleanup.pending()).toEqual([{ botId: 'legacy', project: 'old-project' }])
    expect(readFileSync(join(userData, fileName), 'utf8')).toBe(legacy)
    cleanup.relabel('old-project', 'new-project')

    expect(new ComposioCleanup(composioCleanupFile()).pending()).toEqual([
      { botId: 'legacy', project: 'new-project' }
    ])
    expect(readFileSync(legacyFile, 'utf8')).toBe(legacy)
  })

  it('skips the legacy import for a dev launch redirected to the default path', () => {
    writeFileSync(legacyFile, '{"bots":[{"botId":"legacy","project":null}]}\n')

    expect(useDesktopProfile(join(root, 'app-data', 'orca'), 'orca', false).pending()).toEqual([])
  })

  it('imports into the packaged binary’s own default profile', () => {
    writeFileSync(legacyFile, '{"bots":[{"botId":"legacy","project":null}]}\n')
    const userData = join(root, 'app-data', 'Orca Preview')

    expect(useDesktopProfile(userData, 'Orca Preview').pending()).toEqual([
      { botId: 'legacy', project: null }
    ])
  })

  it('skips the desktop import when ORCA_USER_DATA_PATH explicitly names the default path', () => {
    writeFileSync(legacyFile, '{"bots":[{"botId":"legacy","project":null}]}\n')
    const userData = join(root, 'app-data', 'orca')
    vi.stubEnv('ORCA_USER_DATA_PATH', userData)

    expect(useDesktopProfile(userData).pending()).toEqual([])
  })

  it('imports into the orcad default under XDG_DATA_HOME', () => {
    const legacy = '{"bots":[{"botId":"legacy","project":"old-project"}]}\n'
    writeFileSync(legacyFile, legacy)
    const dataHome = join(root, 'xdg-data')
    vi.stubEnv('XDG_DATA_HOME', dataHome)

    expect(useOrcadProfile().pending()).toEqual([{ botId: 'legacy', project: 'old-project' }])
    expect(readFileSync(join(dataHome, 'Orca', fileName), 'utf8')).toBe(legacy)
  })

  it('skips the orcad import when ORCA_USER_DATA explicitly pins the default path', () => {
    const legacy = '{"bots":[{"botId":"legacy","project":"old-project"}]}\n'
    writeFileSync(legacyFile, legacy)
    const dataHome = join(root, 'xdg-data')
    const userData = join(dataHome, 'Orca')
    vi.stubEnv('XDG_DATA_HOME', dataHome)
    vi.stubEnv('ORCA_USER_DATA', userData)
    const cleanup = useOrcadProfile()

    expect(cleanup.pending()).toEqual([])
    cleanup.add({ botId: 'isolated', project: null })

    expect(readFileSync(join(userData, fileName), 'utf8')).toBe(
      '{"bots":[{"botId":"isolated","project":null}]}\n'
    )
    expect(readFileSync(legacyFile, 'utf8')).toBe(legacy)
  })
})
