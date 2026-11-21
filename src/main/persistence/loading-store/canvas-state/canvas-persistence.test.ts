import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getDefaultPersistedState } from '../../../../shared/orca-profiles/constants'
import { setSecretStore } from '../../../../shared/secure-storage/secret-store'
import type { CanvasBoard } from '../../../../shared/canvas/canvas-model'
import { ProfileStateSqliteAuthority } from '../../profile-state/profile-state-sqlite-authority'
import { Store } from '../store'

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
      id: 'ci_1',
      kind: 'note',
      markdown: 'hi',
      color: 'yellow',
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
    }
  ]
}

it('persists a saved board across a reload and stays absent until the first board', () => {
  const { open, saved } = profile()
  const store = open()
  store.updateUI({ sidebarWidth: 300 })
  store.flushOrThrow()
  expect(saved()).not.toHaveProperty('canvasBoards')

  store.saveCanvasBoard(board)
  store.flushOrThrow()
  const reloaded = open()
  expect(reloaded.getCanvasBoards()).toEqual([board])

  expect(reloaded.removeCanvasBoard(board)).toBe(true)
  expect(reloaded.removeCanvasBoard(board)).toBe(false)
  reloaded.flushOrThrow()
  expect(open().getCanvasBoards()).toEqual([])
})

it('writes back boards and items a newer build saved, untouched, when it saves another change', () => {
  const ink = { id: 'ci_ink', kind: 'ink', points: [[0, 0]], rev: 1 }
  const satellite = {
    target: { kind: 'satellite' },
    runId: 'run_s',
    state: 'bound',
    source: 'auto'
  }
  const newer = { ...board, id: 'cb_v2', schemaVersion: 2, layers: ['a'] }
  const { open, saved } = profile({
    canvasBoards: [
      newer,
      { ...board, items: [{ ...board.items[0], glow: true }, ink], runs: [satellite], theme: 'x' }
    ]
  })
  const store = open()
  expect(store.getCanvasBoards()).toEqual([board])

  store.saveCanvasBoard({ ...board, name: 'Renamed', rev: 2 })
  store.flushOrThrow()

  expect(saved().canvasBoards).toEqual([
    newer,
    {
      ...board,
      name: 'Renamed',
      rev: 2,
      items: [{ ...board.items[0], glow: true }, ink],
      runs: [satellite],
      theme: 'x'
    }
  ])
  expect(open().getCanvasBoards()).toEqual([{ ...board, name: 'Renamed', rev: 2 }])
})

it('deletes every entry that reads as the board id, so a duplicate does not come back', () => {
  const other = { ...board, id: 'cb_2' }
  const newer = { ...board, schemaVersion: 2 }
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
