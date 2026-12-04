import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getDefaultPersistedState } from '../../../../shared/orca-profiles/constants'
import { setSecretStore } from '../../../../shared/secure-storage/secret-store'
import type { CanvasBoard } from '../../../../shared/canvas/canvas-model'
import { ProfileStateSqliteAuthority } from '../../profile-state/profile-state-sqlite-authority'
import { Store } from '../store'
import { profileStateDatabaseBackupPath } from '../../profile-state/backup/profile-state-backup-path'
import { writeProfileStateBackup } from '../../profile-state/backup/profile-state-backup-job'
import { profileStateJsonExportPath } from '../../profile-state/legacy-json/profile-state-export-path'
import { CanvasAssetStore } from '../../../runtime/canvas/canvas-asset-store'
import { collectCanvasAssets } from '../../../runtime/canvas/canvas-asset-store-gc'
import { readCanvasAssetRecoveryInventory } from './canvas-asset-recovery-inventory'

vi.mock('electron', () => ({
  app: {
    getPath: () => tmpdir(),
    getName: () => 'orca-test',
    getVersion: () => '0.0.0-test',
    isPackaged: false,
    on: () => {},
    whenReady: () => Promise.resolve()
  },
  ipcMain: { on: () => {}, handle: () => {} },
  BrowserWindow: { getAllWindows: () => [] }
}))
vi.mock('../../../telemetry/client', () => ({ track: vi.fn() }))
vi.mock('../../../ssh/config/ssh-config-parser', () => ({
  loadUserSshConfig: () => ({ hosts: [] }),
  sshConfigHostsToTargets: () => []
}))

const directories: string[] = []
const stores: Store[] = []

beforeEach(() => {
  setSecretStore({
    isEncryptionAvailable: () => true,
    encryptString: (plaintext) => Buffer.from(plaintext),
    decryptString: (ciphertext) => ciphertext.toString(),
    describeProtectionGap: () => null
  })
  vi.spyOn(ProfileStateSqliteAuthority.prototype, 'scheduleBackup').mockImplementation(() => {})
})

afterEach(async () => {
  for (const store of stores.splice(0)) {
    store.freezeWrites()
    await store.flushAsync()
  }
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
  vi.restoreAllMocks()
})

function profile(saved: Record<string, unknown> = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'orca-canvas-boards-'))
  directories.push(directory)
  const databasePath = join(directory, 'profile-state.db')
  const profileId = 'canvas-boards'
  const authority = () => new ProfileStateSqliteAuthority(databasePath, profileId)
  authority().writeSerializedState(
    Buffer.from(JSON.stringify({ ...getDefaultPersistedState(directory), ...saved }))
  )
  const open = () => {
    const store = new Store({
      dataFile: join(directory, 'orca-data.json'),
      profileStateAuthority: authority()
    })
    stores.push(store)
    return store
  }
  const read = (): Record<string, unknown> => JSON.parse(authority().readSerializedState() ?? '{}')
  return { open, saved: read }
}

const itemBase = {
  x: 0,
  y: 0,
  w: 240,
  h: 160,
  z: 0,
  frameId: null,
  author: { kind: 'user' },
  createdAt: 1,
  updatedAt: 1,
  rev: 1
} as const

const board: CanvasBoard = {
  schemaVersion: 1,
  id: 'cb_1',
  name: 'Plan',
  createdAt: 1,
  updatedAt: 1,
  rev: 1,
  defaultWorkspace: null,
  agentsMayEditUserItems: false,
  runs: [],
  pins: {},
  items: [
    {
      ...itemBase,
      id: 'ci_1',
      kind: 'note',
      markdown: 'hi',
      color: 'yellow'
    }
  ]
}

it('persists a saved board across a reload and stays absent until the first board', () => {
  const { open, saved } = profile()
  const store = open()
  store.updateUI({ sidebarWidth: 300 })
  store.flushOrThrow()
  expect(saved()).not.toHaveProperty('canvasBoards')

  const boardWithBot: CanvasBoard = {
    ...board,
    schemaVersion: 2,
    items: [
      ...board.items,
      {
        ...itemBase,
        id: 'ci_bot',
        kind: 'bot',
        bot: { target: { kind: 'local' }, botId: 'bot_1' },
        display: 'card'
      }
    ]
  }
  store.saveCanvasBoard(boardWithBot)
  store.flushOrThrow()
  expect(saved().canvasBoards).toEqual([boardWithBot])
  const reloaded = open()
  expect(reloaded.getCanvasBoards()).toEqual([boardWithBot])

  expect(reloaded.removeCanvasBoard(board)).toBe(true)
  expect(reloaded.removeCanvasBoard(board)).toBe(false)
  reloaded.flushOrThrow()
  expect(open().getCanvasBoards()).toEqual([])
})

it('writes back boards and items a newer build saved, untouched, when it saves another change', () => {
  const assetId = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
  const file = {
    ...itemBase,
    id: 'ci_file',
    kind: 'file',
    source: { kind: 'asset', assetId, name: 'plan.png', mime: 'image/png', bytes: 2048 }
  } as const
  const browser = {
    ...itemBase,
    id: 'ci_browser',
    kind: 'browser',
    page: { target: { kind: 'local' }, worktreeId: 'wt_1', browserTabId: 'tab_1' },
    url: 'https://example.test/plan',
    title: 'Plan',
    snapshot: { assetId, width: 800, height: 600, scrollX: 0, scrollY: 200, dpr: 1, capturedAt: 5 }
  } as const
  const pin = {
    ...itemBase,
    id: 'ci_pin',
    kind: 'comment',
    resolved: false,
    thread: [],
    pageRef: {
      itemId: 'ci_browser',
      rect: { x: 2, y: 3, w: 4, h: 5 },
      selector: '#save',
      rectPage: { x: 2, y: 203, width: 4, height: 5 },
      sourceFile: 'src/plan.ts',
      intent: 'change',
      priority: 'important'
    }
  } satisfies CanvasBoard['items'][number]
  const futureItem = { id: 'ci_future', kind: 'hologram', opacity: 0.75 }
  const satellite = {
    target: { kind: 'satellite' },
    runId: 'run_s',
    state: 'bound',
    source: 'auto'
  }
  const newer = { ...board, id: 'cb_v3', schemaVersion: 3, layers: ['a'] }
  const raw = {
    ...board,
    items: [
      { ...board.items[0], glow: true },
      { ...file, source: { ...file.source, preview: { width: 400 } } },
      { ...browser, snapshot: { ...browser.snapshot, encoding: { format: 'png' } } },
      { ...pin, pageRef: { ...pin.pageRef, match: { role: 'button' } } },
      futureItem
    ],
    pins: { ci_browser: { x: 1, y: 2, snap: true } },
    runs: [satellite],
    theme: 'x'
  }
  const { open, saved } = profile({
    canvasBoards: [newer, raw]
  })
  const store = open()
  const [loaded] = store.getCanvasBoards()
  expect(loaded).toEqual({
    ...board,
    items: [...board.items, file, browser, pin],
    pins: { ci_browser: { x: 1, y: 2 } }
  })

  store.saveCanvasBoard({
    ...loaded,
    name: 'Renamed',
    rev: 2,
    items: loaded.items.map((entry) =>
      entry.kind === 'browser' ? { ...entry, title: 'Updated plan' } : entry
    )
  })
  store.flushOrThrow()

  expect(saved().canvasBoards).toEqual([
    newer,
    {
      ...raw,
      name: 'Renamed',
      rev: 2,
      items: raw.items.map((entry) =>
        entry.kind === 'browser' ? { ...entry, title: 'Updated plan' } : entry
      )
    }
  ])
  expect(open().getCanvasBoards()).toEqual([
    {
      ...board,
      name: 'Renamed',
      rev: 2,
      items: [...board.items, file, { ...browser, title: 'Updated plan' }, pin],
      pins: { ci_browser: { x: 1, y: 2 } }
    }
  ])
})

it('deletes every entry that reads as the board id, so a duplicate does not come back', () => {
  const other = { ...board, id: 'cb_2' }
  const newer = { ...board, schemaVersion: 3 }
  const { open, saved } = profile({
    canvasBoards: [board, other, { ...board, name: 'Twin' }, newer]
  })
  const store = open()
  expect(store.getCanvasBoards()).toEqual([board, other])

  expect(store.removeCanvasBoard(board)).toBe(true)
  store.flushOrThrow()

  expect(saved().canvasBoards).toEqual([other, newer])
  expect(open().getCanvasBoards()).toEqual([other])
})

it('retains blobs present only in an authoritative SQLite backup or JSON export', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'canvas-gc-recovery-'))
  directories.push(directory)
  const dataFile = join(directory, 'orca-data.json')
  const databaseFile = join(directory, 'profile-state.db')
  const profileId = 'canvas-gc-recovery'
  const authority = new ProfileStateSqliteAuthority(databaseFile, profileId)
  const assets = new CanvasAssetStore(directory)
  const owner = { caller: 'test', boardId: board.id }
  const publish = async (text: string) => {
    const blob = Buffer.from(text)
    const id = await assets.start(owner, { name: 'fixture.txt', bytes: blob.length })
    await assets.append(owner, id, 0, blob)
    return (await assets.commit(owner, id)).assetId
  }
  try {
    const backedUp = await publish('sqlite-backup')
    const exported = await publish('json-export')
    const orphan = await publish('true-orphan')
    const state = getDefaultPersistedState(directory)
    authority.writeSerializedState(
      Buffer.from(
        JSON.stringify({
          ...state,
          canvasBoards: [{ schemaVersion: 99, unknown: backedUp }]
        })
      )
    )
    const backup = profileStateDatabaseBackupPath(
      databaseFile,
      '1000-01234567-0123-4123-8123-0123456789ab'
    )
    await writeProfileStateBackup({ databasePath: databaseFile, profileId, targetPath: backup })
    authority.writeSerializedState(Buffer.from(JSON.stringify(state)))
    writeFileSync(
      profileStateJsonExportPath(dataFile, 1),
      JSON.stringify({
        ...state,
        canvasBoards: [{ schemaVersion: 99, unknown: exported }]
      })
    )

    const inventory = () => readCanvasAssetRecoveryInventory({ dataFile, databaseFile, profileId })
    await collectCanvasAssets(assets, inventory, 1)
    await collectCanvasAssets(assets, inventory, 604_800_002)

    expect(existsSync(join(assets.root, orphan))).toBe(false)
    expect(existsSync(join(assets.root, backedUp))).toBe(true)
    expect(existsSync(join(assets.root, exported))).toBe(true)
  } finally {
    authority.close()
    await assets.dispose()
  }
})
