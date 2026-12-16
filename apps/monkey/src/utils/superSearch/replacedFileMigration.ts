import type { IndexedVideo } from './types'
import { MANUAL_COLLECTIONS_STORAGE_KEY } from '@/utils/mediaIndex/collectionStore'
import { MANUAL_ENTRY_ACTORS_STORAGE_KEY } from '@/utils/mediaIndex/manualEntryActorsStore'
import { MANUAL_AV_BINDINGS_STORAGE_KEY } from '@/utils/mediaIndex/manualMatchStore'
import { MEDIA_PLAYLISTS_STORAGE_KEY } from '@/utils/mediaIndex/playlistStore'
import { WATCH_HISTORY_STORAGE_KEY } from '@/utils/mediaIndex/watchHistoryStore'

export const PRESERVED_MTIME_STORAGE_KEY = '115Master_preserved_mtime_v1'

export interface ReplacedFilePair {
  oldFid: string
  newFid: string
  cid?: string
  name?: string
  preservedMtime?: number
  oldPickCode?: string
  newPickCode?: string
}

export interface MigrationSummary {
  migratedPairsCount: number
  preservedMtimeCount: number
  migratedLocalKeysCount: number
  migratedCoversCount: number
}

function normalizeTimestampSec(value: unknown): number | undefined {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num) || num <= 0)
    return undefined
  return num > 1e12 ? Math.floor(num / 1000) : Math.floor(num)
}

export function loadPreservedMtimeMap(): Record<string, number> {
  if (typeof localStorage === 'undefined')
    return {}
  try {
    const raw = localStorage.getItem(PRESERVED_MTIME_STORAGE_KEY)
    if (!raw)
      return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return {}
    const result: Record<string, number> = {}
    for (const [k, v] of Object.entries(parsed)) {
      const fid = k.trim()
      const ts = normalizeTimestampSec(v)
      if (fid && ts)
        result[fid] = ts
    }
    return result
  }
  catch {
    return {}
  }
}

export function savePreservedMtimeMap(map: Readonly<Record<string, number>>): void {
  if (typeof localStorage === 'undefined')
    return
  try {
    const clean: Record<string, number> = {}
    for (const [k, v] of Object.entries(map)) {
      const fid = k.trim()
      const ts = normalizeTimestampSec(v)
      if (fid && ts)
        clean[fid] = ts
    }
    localStorage.setItem(PRESERVED_MTIME_STORAGE_KEY, JSON.stringify(clean))
  }
  catch {
    // 忽略存储写入异常
  }
}

export function applyPreservedMtimes(
  items: readonly IndexedVideo[],
  preservedMap: Readonly<Record<string, number>>,
): IndexedVideo[] {
  if (!preservedMap || Object.keys(preservedMap).length === 0)
    return [...items]
  return items.map((item) => {
    const preserved = preservedMap[item.fid]
    if (preserved && preserved > 0 && item.mtime !== preserved) {
      return { ...item, mtime: preserved }
    }
    return item
  })
}

export function detectInPlaceReplacements(
  prevItems: readonly IndexedVideo[],
  nextItems: readonly IndexedVideo[],
  options: { mode: 'full' | 'incremental', fetchedFids?: ReadonlySet<string> },
): ReplacedFilePair[] {
  if (prevItems.length === 0 || nextItems.length === 0)
    return []

  const prevByFid = new Map<string, IndexedVideo>()
  for (const item of prevItems)
    prevByFid.set(item.fid, item)

  const nextByFid = new Map<string, IndexedVideo>()
  for (const item of nextItems)
    nextByFid.set(item.fid, item)

  const added = nextItems.filter(v => !prevByFid.has(v.fid))
  if (added.length === 0)
    return []

  const oldCandidates = options.mode === 'full'
    ? prevItems.filter(v => !nextByFid.has(v.fid))
    : prevItems.filter(v => !options.fetchedFids?.has(v.fid))

  if (oldCandidates.length === 0)
    return []

  const oldGroups = new Map<string, IndexedVideo[]>()
  for (const item of oldCandidates) {
    const key = `${item.cid}\u0000${item.name}`
    const list = oldGroups.get(key)
    if (list)
      list.push(item)
    else
      oldGroups.set(key, [item])
  }

  const addedGroups = new Map<string, IndexedVideo[]>()
  for (const item of added) {
    const key = `${item.cid}\u0000${item.name}`
    const list = addedGroups.get(key)
    if (list)
      list.push(item)
    else
      addedGroups.set(key, [item])
  }

  const pairs: ReplacedFilePair[] = []
  for (const [key, newList] of addedGroups.entries()) {
    const oldList = oldGroups.get(key)
    if (!oldList || oldList.length !== 1 || newList.length !== 1)
      continue
    const oldItem = oldList[0]!
    const newItem = newList[0]!
    if (oldItem.fid === newItem.fid)
      continue
    if (oldItem.duration > 0 && newItem.duration > 0 && Math.abs(oldItem.duration - newItem.duration) > 5)
      continue
    if (newItem.mtime < oldItem.mtime && newItem.size >= oldItem.size)
      continue

    pairs.push({
      oldFid: oldItem.fid,
      newFid: newItem.fid,
      cid: newItem.cid,
      name: newItem.name,
      ...(oldItem.mtime > 0 ? { preservedMtime: oldItem.mtime } : {}),
      ...(oldItem.pickCode ? { oldPickCode: oldItem.pickCode } : {}),
      ...(newItem.pickCode ? { newPickCode: newItem.pickCode } : {}),
    })
  }

  return pairs
}

export function parseLedgerMigrationPairs(rawJson: unknown): ReplacedFilePair[] {
  if (!rawJson)
    return []

  const pairs: ReplacedFilePair[] = []
  const seen = new Set<string>()

  const pushPair = (raw: Record<string, unknown>) => {
    const oldFid = String(raw.oldFid ?? raw.fid ?? '').trim()
    const newFid = String(raw.newFid ?? '').trim()
    if (!oldFid || !newFid || oldFid === newFid)
      return
    const dedupKey = `${oldFid}->${newFid}`
    if (seen.has(dedupKey))
      return
    seen.add(dedupKey)
    const preservedMtime = normalizeTimestampSec(raw.preservedMtime ?? raw.utime ?? raw.mtime)
    pairs.push({
      oldFid,
      newFid,
      ...(raw.cid ? { cid: String(raw.cid) } : {}),
      ...(raw.name ? { name: String(raw.name) } : {}),
      ...(preservedMtime ? { preservedMtime } : {}),
      ...(raw.oldPickCode ? { oldPickCode: String(raw.oldPickCode) } : {}),
      ...(raw.newPickCode ? { newPickCode: String(raw.newPickCode) } : {}),
    })
  }

  if (Array.isArray(rawJson)) {
    for (const item of rawJson) {
      if (item && typeof item === 'object')
        pushPair(item as Record<string, unknown>)
    }
    return pairs
  }

  if (typeof rawJson === 'object') {
    const obj = rawJson as Record<string, unknown>
    if (Array.isArray(obj.migrations)) {
      for (const item of obj.migrations) {
        if (item && typeof item === 'object')
          pushPair(item as Record<string, unknown>)
      }
      return pairs
    }

    if (obj.entries && typeof obj.entries === 'object' && !Array.isArray(obj.entries)) {
      for (const entry of Object.values(obj.entries as Record<string, unknown>)) {
        if (!entry || typeof entry !== 'object')
          continue
        const rec = entry as Record<string, unknown>
        if (rec.status === 'replaced' && rec.newFid)
          pushPair(rec)
      }
    }
  }

  return pairs
}

function replaceFileMediaKey(key: string, fidMap: ReadonlyMap<string, ReplacedFilePair>): string | null {
  if (key.startsWith('file:')) {
    const oldFid = key.slice('file:'.length)
    const pair = fidMap.get(oldFid)
    return pair ? `file:${pair.newFid}` : null
  }
  if (key.startsWith('sec:')) {
    const markerIdx = key.indexOf(':file:')
    if (markerIdx > 4) {
      const oldFid = key.slice(markerIdx + ':file:'.length)
      const pair = fidMap.get(oldFid)
      if (pair)
        return `${key.slice(0, markerIdx)}:file:${pair.newFid}`
    }
  }
  return null
}

function migrateRecordByMediaKey<T>(storageKey: string, fidMap: ReadonlyMap<string, ReplacedFilePair>): number {
  if (typeof localStorage === 'undefined')
    return 0
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw)
      return 0
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return 0

    const record = { ...(parsed as Record<string, T>) }
    let migrated = 0
    for (const [key, value] of Object.entries(parsed as Record<string, T>)) {
      const nextKey = replaceFileMediaKey(key, fidMap)
      if (!nextKey || nextKey === key)
        continue
      if (record[nextKey] === undefined)
        record[nextKey] = value
      delete record[key]
      migrated += 1
    }
    if (migrated > 0)
      localStorage.setItem(storageKey, JSON.stringify(record))
    return migrated
  }
  catch {
    return 0
  }
}

export async function migrateLocalDataForReplacedFiles(
  pairs: readonly ReplacedFilePair[],
  options: { existingVideos?: readonly IndexedVideo[] } = {},
): Promise<MigrationSummary> {
  const summary: MigrationSummary = {
    migratedPairsCount: pairs.length,
    preservedMtimeCount: 0,
    migratedLocalKeysCount: 0,
    migratedCoversCount: 0,
  }
  if (pairs.length === 0)
    return summary

  const fidMap = new Map<string, ReplacedFilePair>()
  for (const pair of pairs) {
    if (pair.oldFid && pair.newFid && pair.oldFid !== pair.newFid)
      fidMap.set(pair.oldFid, pair)
  }
  if (fidMap.size === 0) {
    summary.migratedPairsCount = 0
    return summary
  }

  const existingByFid = new Map<string, IndexedVideo>()
  for (const video of options.existingVideos ?? [])
    existingByFid.set(video.fid, video)

  /** 1. 持久化原入库时间 mtime */
  const preservedMap = loadPreservedMtimeMap()
  let preservedUpdated = false
  for (const pair of fidMap.values()) {
    const existingOld = existingByFid.get(pair.oldFid)
    const candidateMtime = preservedMap[pair.oldFid]
      ?? normalizeTimestampSec(pair.preservedMtime)
      ?? normalizeTimestampSec(existingOld?.mtime)
    if (candidateMtime && candidateMtime > 0) {
      if (preservedMap[pair.newFid] !== candidateMtime) {
        preservedMap[pair.newFid] = candidateMtime
        summary.preservedMtimeCount += 1
        preservedUpdated = true
      }
      if (preservedMap[pair.oldFid] !== undefined) {
        delete preservedMap[pair.oldFid]
        preservedUpdated = true
      }
    }
  }
  if (preservedUpdated)
    savePreservedMtimeMap(preservedMap)

  // 2. 迁移 localStorage 中的手动绑定、手动演员、播放列表、手动合集、观看历史
  summary.migratedLocalKeysCount += migrateRecordByMediaKey<string>(MANUAL_AV_BINDINGS_STORAGE_KEY, fidMap)
  summary.migratedLocalKeysCount += migrateRecordByMediaKey<string[]>(MANUAL_ENTRY_ACTORS_STORAGE_KEY, fidMap)

  if (typeof localStorage !== 'undefined') {
    // 播放列表
    try {
      const rawPlaylists = localStorage.getItem(MEDIA_PLAYLISTS_STORAGE_KEY)
      if (rawPlaylists) {
        const playlists = JSON.parse(rawPlaylists) as unknown
        if (Array.isArray(playlists)) {
          let changed = false
          for (const pl of playlists) {
            if (!pl || typeof pl !== 'object' || !Array.isArray((pl as { items?: unknown }).items))
              continue
            for (const item of (pl as { items: Array<{ mediaKey?: string, fids?: string[] }> }).items) {
              if (typeof item.mediaKey === 'string') {
                const nextKey = replaceFileMediaKey(item.mediaKey, fidMap)
                if (nextKey) {
                  item.mediaKey = nextKey
                  changed = true
                  summary.migratedLocalKeysCount += 1
                }
              }
              if (Array.isArray(item.fids)) {
                item.fids = item.fids.map((fid) => {
                  const pair = fidMap.get(fid)
                  if (pair) {
                    changed = true
                    summary.migratedLocalKeysCount += 1
                    return pair.newFid
                  }
                  return fid
                })
              }
            }
          }
          if (changed)
            localStorage.setItem(MEDIA_PLAYLISTS_STORAGE_KEY, JSON.stringify(playlists))
        }
      }
    }
    catch {
      // 忽略播放列表迁移异常
    }

    // 手动合集
    try {
      const rawCollections = localStorage.getItem(MANUAL_COLLECTIONS_STORAGE_KEY)
      if (rawCollections) {
        const collections = JSON.parse(rawCollections) as unknown
        if (Array.isArray(collections)) {
          let changed = false
          for (const col of collections) {
            if (!col || typeof col !== 'object' || !Array.isArray((col as { fids?: unknown }).fids))
              continue
            const c = col as { fids: string[] }
            c.fids = c.fids.map((fid) => {
              const pair = fidMap.get(fid)
              if (pair) {
                changed = true
                summary.migratedLocalKeysCount += 1
                return pair.newFid
              }
              return fid
            })
          }
          if (changed)
            localStorage.setItem(MANUAL_COLLECTIONS_STORAGE_KEY, JSON.stringify(collections))
        }
      }
    }
    catch {
      // 忽略手动合集迁移异常
    }

    // 观看历史
    try {
      const rawHistory = localStorage.getItem(WATCH_HISTORY_STORAGE_KEY)
      if (rawHistory) {
        const records = JSON.parse(rawHistory) as unknown
        if (Array.isArray(records)) {
          let changed = false
          for (const rec of records) {
            if (!rec || typeof rec !== 'object')
              continue
            const r = rec as { fid?: string, pickCode?: string }
            if (r.fid && fidMap.has(r.fid)) {
              const pair = fidMap.get(r.fid)!
              r.fid = pair.newFid
              if (pair.newPickCode)
                r.pickCode = pair.newPickCode
              changed = true
              summary.migratedLocalKeysCount += 1
            }
          }
          if (changed)
            localStorage.setItem(WATCH_HISTORY_STORAGE_KEY, JSON.stringify(records))
        }
      }
    }
    catch {
      // 忽略观看历史迁移异常
    }
  }

  // 3. 迁移 IndexedDB 自定义封面
  if (typeof indexedDB !== 'undefined') {
    try {
      const videoIndexStore = await import('@/utils/mediaIndex/videoIndexStore')
      const coverKeys = await videoIndexStore.readCustomCoverKeys()
      const keysToMigrate: Array<{ oldKey: string, newKey: string }> = []
      for (const key of coverKeys) {
        const nextKey = replaceFileMediaKey(key, fidMap)
        if (nextKey && nextKey !== key)
          keysToMigrate.push({ oldKey: key, newKey: nextKey })
      }
      for (const { oldKey, newKey } of keysToMigrate) {
        const existingCover = await videoIndexStore.getCustomCover(oldKey)
        if (!existingCover)
          continue
        await videoIndexStore.saveCustomCover({
          ...existingCover,
          mediaKey: newKey,
        })
        await videoIndexStore.removeCustomCover(oldKey)
        summary.migratedCoversCount += 1
      }
    }
    catch {
      // 忽略测试环境或 IndexedDB 不可用场景
    }
  }

  return summary
}
