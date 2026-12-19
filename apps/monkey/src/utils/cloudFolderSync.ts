import type {
  CustomActorMergeGroup,
  FolderRulesMap,
  MediaPlaylist,
  NonJunkWhitelistState,
} from '@/utils/mediaIndex'
import type { CustomLibrarySection, IndexRootFolder } from '@/utils/userSettings'
import { drive115 } from '@/utils/drive115Instance'
import {
  ACTOR_MERGE_GROUPS_STORAGE_KEY,
  FOLDER_RULES_STORAGE_KEY,
  MANUAL_AV_BINDINGS_STORAGE_KEY,
  MEDIA_PLAYLISTS_STORAGE_KEY,
  mergeMediaPlaylists,
  mergeNonJunkWhitelists,
  NON_JUNK_WHITELIST_STORAGE_KEY,
  sanitizeActorMergeGroups,
  sanitizeFolderRulesMap,
  sanitizeManualAvBindings,
  sanitizeMediaPlaylists,
  sanitizeNonJunkWhitelist,
} from '@/utils/mediaIndex'
import {
  normalizeCustomSections,
  normalizeIndexRootFolders,
  userSettings,
} from '@/utils/userSettings'

export const CLOUD_SYNC_ROOT_NAME = '.115master_sync'
export const CLOUD_SYNC_START = '[115M:SYNC:v1]'
export const CLOUD_SYNC_END = '[/115M]'
export const CLOUD_SYNC_CHUNK_MAX_LEN = 1800
export const CLOUD_SYNC_LAST_AT_STORAGE_KEY = '115Master_cloud_sync_last_at_v1'

const HIDDEN_ACTORS_KEY = '115Master_library_hidden_actors'
const FAVORITE_ACTORS_KEY = '115Master_library_favorite_actors'
const ACTOR_GENDER_OVERRIDES_KEY = '115Master_library_actor_gender_overrides'
const ACTOR_NOTES_KEY = '115Master_library_actor_notes_v1'

export interface CloudSyncActorsPayload {
  favoriteActors: string[]
  hiddenActors: string[]
  genderOverrides: Record<string, 0 | 1>
  actorMerges: CustomActorMergeGroup[]
  actorNotes: Record<string, string>
}

export interface CloudSyncBindingsPayload {
  manualAvBindings: Record<string, string>
  folderRules: FolderRulesMap
  nonJunkWhitelist: NonJunkWhitelistState
}

export interface CloudSyncSettingsPayload {
  indexRootFolders: IndexRootFolder[]
  enableCinemaLibrary: boolean
  customSections: CustomLibrarySection[]
}

export interface CloudSyncBundle {
  actors?: CloudSyncActorsPayload
  bindings?: CloudSyncBindingsPayload
  playlists?: MediaPlaylist[]
  settings?: CloudSyncSettingsPayload
}

export interface CloudSyncApplySummary {
  appliedSlots: number
  favoriteActorCount: number
  playlistCount: number
  folderRuleCount: number
}

function readJsonFromStorage<T>(key: string, fallback: T): T {
  if (typeof localStorage === 'undefined')
    return fallback
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) as T : fallback
  }
  catch {
    return fallback
  }
}

function writeJsonToStorage(key: string, value: unknown): void {
  if (typeof localStorage === 'undefined')
    return
  try {
    localStorage.setItem(key, JSON.stringify(value))
  }
  catch {
    // 忽略配额或隐私模式异常
  }
}

function sanitizeStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw))
    return []
  return Array.from(new Set(
    raw
      .filter((item): item is string => typeof item === 'string')
      .map(item => item.trim())
      .filter(Boolean),
  ))
}

function sanitizeStringRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim()
    if (key && typeof v === 'string' && v.trim())
      out[key] = v.trim()
  }
  return out
}

function sanitizeGenderOverrides(raw: unknown): Record<string, 0 | 1> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return {}
  const out: Record<string, 0 | 1> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim()
    if (key && (v === 0 || v === 1))
      out[key] = v
  }
  return out
}

function mergeActorMerges(
  local: CustomActorMergeGroup[],
  incoming: CustomActorMergeGroup[],
): CustomActorMergeGroup[] {
  const byId = new Map<string, CustomActorMergeGroup>()
  for (const item of local)
    byId.set(item.id, item)
  for (const item of incoming) {
    const prev = byId.get(item.id)
    if (!prev || item.updatedAt >= prev.updatedAt)
      byId.set(item.id, item)
  }
  return Array.from(byId.values())
}

/** 将槽位数据编码为不超过 1800 字符的文件夹备注分片列表 */
export function encodeSyncPayloadChunks(
  slotName: string,
  data: unknown,
  updatedAt = Date.now(),
  maxChunkLen = CLOUD_SYNC_CHUNK_MAX_LEN,
): Array<{ folderName: string, desc: string }> {
  const rawJson = JSON.stringify(data)
  const sampleHeader = `${CLOUD_SYNC_START}\nslot=${slotName}\npart=1/1\nts=${updatedAt}\n`
  const sampleFooter = `\n${CLOUD_SYNC_END}`
  const bodyBudget = Math.max(200, maxChunkLen - sampleHeader.length - sampleFooter.length - 12)

  const parts: string[] = []
  for (let i = 0; i < rawJson.length; i += bodyBudget)
    parts.push(rawJson.slice(i, i + bodyBudget))
  if (parts.length === 0)
    parts.push('{}')

  const total = parts.length
  return parts.map((chunk, idx) => {
    const partNo = idx + 1
    const folderName = partNo === 1 ? slotName : `${slotName}_p${partNo}`
    const desc = [
      CLOUD_SYNC_START,
      `slot=${slotName}`,
      `part=${partNo}/${total}`,
      `ts=${updatedAt}`,
      chunk,
      CLOUD_SYNC_END,
    ].join('\n')
    return { folderName, desc }
  })
}

/** 从分片备注映射中重组并解析指定槽位数据 */
export function decodeSyncPayloadFromChunks(
  slotName: string,
  folderDescs: Readonly<Record<string, string>>,
): { data: unknown, updatedAt: number } | null {
  const parsedParts: Array<{ part: number, total: number, ts: number, payload: string }> = []

  for (const [folderName, rawDesc] of Object.entries(folderDescs)) {
    if (folderName !== slotName && !folderName.startsWith(`${slotName}_p`))
      continue
    if (!rawDesc)
      continue
    const startIdx = rawDesc.indexOf(CLOUD_SYNC_START)
    if (startIdx < 0)
      continue
    const endIdx = rawDesc.indexOf(CLOUD_SYNC_END, startIdx + CLOUD_SYNC_START.length)
    if (endIdx < 0)
      continue

    const body = rawDesc.slice(startIdx + CLOUD_SYNC_START.length, endIdx).trim()
    const lines = body.split(/\r?\n/)
    let slot = ''
    let part = 0
    let total = 0
    let ts = 0
    const payloadLines: string[] = []

    for (const line of lines) {
      if (!slot && line.startsWith('slot=')) {
        slot = line.slice(5).trim()
        continue
      }
      if (!part && line.startsWith('part=')) {
        const [p, t] = line.slice(5).split('/')
        part = Number(p)
        total = Number(t)
        continue
      }
      if (!ts && line.startsWith('ts=')) {
        ts = Number(line.slice(3))
        continue
      }
      payloadLines.push(line)
    }

    if (slot !== slotName || !Number.isFinite(part) || part < 1 || !Number.isFinite(total) || total < 1)
      continue
    parsedParts.push({
      part,
      total,
      ts: Number.isFinite(ts) ? ts : 0,
      payload: payloadLines.join('\n'),
    })
  }

  if (parsedParts.length === 0)
    return null

  const expectedTotal = Math.max(...parsedParts.map(item => item.total))
  const byPart = new Map<number, string>()
  let latestTs = 0
  for (const item of parsedParts) {
    byPart.set(item.part, item.payload)
    if (item.ts > latestTs)
      latestTs = item.ts
  }

  const joined: string[] = []
  for (let p = 1; p <= expectedTotal; p += 1) {
    const seg = byPart.get(p)
    if (seg === undefined)
      return null
    joined.push(seg)
  }

  try {
    return {
      data: JSON.parse(joined.join('')),
      updatedAt: latestTs,
    }
  }
  catch {
    return null
  }
}

/** 收集本地轻量配置用于云同步推送 */
export function collectLocalCloudSyncData(): CloudSyncBundle {
  return {
    actors: {
      favoriteActors: sanitizeStringArray(readJsonFromStorage(FAVORITE_ACTORS_KEY, [])),
      hiddenActors: sanitizeStringArray(readJsonFromStorage(HIDDEN_ACTORS_KEY, [])),
      genderOverrides: sanitizeGenderOverrides(readJsonFromStorage(ACTOR_GENDER_OVERRIDES_KEY, {})),
      actorMerges: sanitizeActorMergeGroups(readJsonFromStorage(ACTOR_MERGE_GROUPS_STORAGE_KEY, [])),
      actorNotes: sanitizeStringRecord(readJsonFromStorage(ACTOR_NOTES_KEY, {})),
    },
    bindings: {
      manualAvBindings: sanitizeManualAvBindings(readJsonFromStorage(MANUAL_AV_BINDINGS_STORAGE_KEY, {})),
      folderRules: sanitizeFolderRulesMap(readJsonFromStorage(FOLDER_RULES_STORAGE_KEY, {})),
      nonJunkWhitelist: sanitizeNonJunkWhitelist(readJsonFromStorage(NON_JUNK_WHITELIST_STORAGE_KEY, null)),
    },
    playlists: sanitizeMediaPlaylists(readJsonFromStorage(MEDIA_PLAYLISTS_STORAGE_KEY, [])),
    settings: {
      indexRootFolders: normalizeIndexRootFolders(userSettings.value.indexRootFolders),
      enableCinemaLibrary: Boolean(userSettings.value.enableCinemaLibrary),
      customSections: normalizeCustomSections(userSettings.value.customSections),
    },
  }
}

/** 将云端拉取的配置包应用到本地 */
export function applyCloudSyncBundle(
  bundle: CloudSyncBundle,
  mode: 'merge' | 'overwrite' = 'merge',
): CloudSyncApplySummary {
  let appliedSlots = 0

  if (bundle.actors) {
    appliedSlots += 1
    const incoming = bundle.actors
    if (mode === 'overwrite') {
      writeJsonToStorage(FAVORITE_ACTORS_KEY, sanitizeStringArray(incoming.favoriteActors))
      writeJsonToStorage(HIDDEN_ACTORS_KEY, sanitizeStringArray(incoming.hiddenActors))
      writeJsonToStorage(ACTOR_GENDER_OVERRIDES_KEY, sanitizeGenderOverrides(incoming.genderOverrides))
      writeJsonToStorage(ACTOR_MERGE_GROUPS_STORAGE_KEY, sanitizeActorMergeGroups(incoming.actorMerges))
      writeJsonToStorage(ACTOR_NOTES_KEY, sanitizeStringRecord(incoming.actorNotes))
    }
    else {
      const localFavs = sanitizeStringArray(readJsonFromStorage(FAVORITE_ACTORS_KEY, []))
      const localHidden = sanitizeStringArray(readJsonFromStorage(HIDDEN_ACTORS_KEY, []))
      const localGender = sanitizeGenderOverrides(readJsonFromStorage(ACTOR_GENDER_OVERRIDES_KEY, {}))
      const localMerges = sanitizeActorMergeGroups(readJsonFromStorage(ACTOR_MERGE_GROUPS_STORAGE_KEY, []))
      const localNotes = sanitizeStringRecord(readJsonFromStorage(ACTOR_NOTES_KEY, {}))

      writeJsonToStorage(FAVORITE_ACTORS_KEY, Array.from(new Set([...localFavs, ...sanitizeStringArray(incoming.favoriteActors)])))
      writeJsonToStorage(HIDDEN_ACTORS_KEY, Array.from(new Set([...localHidden, ...sanitizeStringArray(incoming.hiddenActors)])))
      writeJsonToStorage(ACTOR_GENDER_OVERRIDES_KEY, { ...localGender, ...sanitizeGenderOverrides(incoming.genderOverrides) })
      writeJsonToStorage(ACTOR_MERGE_GROUPS_STORAGE_KEY, mergeActorMerges(localMerges, sanitizeActorMergeGroups(incoming.actorMerges)))
      writeJsonToStorage(ACTOR_NOTES_KEY, { ...localNotes, ...sanitizeStringRecord(incoming.actorNotes) })
    }
  }

  if (bundle.bindings) {
    appliedSlots += 1
    const incoming = bundle.bindings
    if (mode === 'overwrite') {
      writeJsonToStorage(MANUAL_AV_BINDINGS_STORAGE_KEY, sanitizeManualAvBindings(incoming.manualAvBindings))
      writeJsonToStorage(FOLDER_RULES_STORAGE_KEY, sanitizeFolderRulesMap(incoming.folderRules))
      writeJsonToStorage(NON_JUNK_WHITELIST_STORAGE_KEY, sanitizeNonJunkWhitelist(incoming.nonJunkWhitelist))
    }
    else {
      const localBindings = sanitizeManualAvBindings(readJsonFromStorage(MANUAL_AV_BINDINGS_STORAGE_KEY, {}))
      const localRules = sanitizeFolderRulesMap(readJsonFromStorage(FOLDER_RULES_STORAGE_KEY, {}))
      const localWhitelist = sanitizeNonJunkWhitelist(readJsonFromStorage(NON_JUNK_WHITELIST_STORAGE_KEY, null))

      writeJsonToStorage(MANUAL_AV_BINDINGS_STORAGE_KEY, { ...localBindings, ...sanitizeManualAvBindings(incoming.manualAvBindings) })
      writeJsonToStorage(FOLDER_RULES_STORAGE_KEY, { ...localRules, ...sanitizeFolderRulesMap(incoming.folderRules) })
      writeJsonToStorage(NON_JUNK_WHITELIST_STORAGE_KEY, mergeNonJunkWhitelists(localWhitelist, sanitizeNonJunkWhitelist(incoming.nonJunkWhitelist)))
    }
  }

  if (Array.isArray(bundle.playlists)) {
    appliedSlots += 1
    const incomingPlaylists = sanitizeMediaPlaylists(bundle.playlists)
    if (mode === 'overwrite') {
      writeJsonToStorage(MEDIA_PLAYLISTS_STORAGE_KEY, incomingPlaylists)
    }
    else {
      const localPlaylists = sanitizeMediaPlaylists(readJsonFromStorage(MEDIA_PLAYLISTS_STORAGE_KEY, []))
      writeJsonToStorage(MEDIA_PLAYLISTS_STORAGE_KEY, mergeMediaPlaylists(localPlaylists, incomingPlaylists))
    }
  }

  if (bundle.settings) {
    appliedSlots += 1
    const incoming = bundle.settings
    if (mode === 'overwrite') {
      userSettings.value.indexRootFolders = normalizeIndexRootFolders(incoming.indexRootFolders)
      userSettings.value.enableCinemaLibrary = Boolean(incoming.enableCinemaLibrary)
      userSettings.value.customSections = normalizeCustomSections(incoming.customSections)
    }
    else {
      const mergedFolders = [...userSettings.value.indexRootFolders]
      for (const folder of normalizeIndexRootFolders(incoming.indexRootFolders)) {
        if (!mergedFolders.some(item => item.cid === folder.cid && item.category === folder.category))
          mergedFolders.push(folder)
      }
      userSettings.value.indexRootFolders = normalizeIndexRootFolders(mergedFolders)
      userSettings.value.enableCinemaLibrary = Boolean(userSettings.value.enableCinemaLibrary || incoming.enableCinemaLibrary)

      const sectionMap = new Map<string, CustomLibrarySection>()
      for (const sec of normalizeCustomSections(userSettings.value.customSections))
        sectionMap.set(sec.id, sec)
      for (const sec of normalizeCustomSections(incoming.customSections)) {
        if (!sectionMap.has(sec.id))
          sectionMap.set(sec.id, sec)
      }
      userSettings.value.customSections = Array.from(sectionMap.values())
    }
  }

  return {
    appliedSlots,
    favoriteActorCount: sanitizeStringArray(readJsonFromStorage(FAVORITE_ACTORS_KEY, [])).length,
    playlistCount: sanitizeMediaPlaylists(readJsonFromStorage(MEDIA_PLAYLISTS_STORAGE_KEY, [])).length,
    folderRuleCount: Object.keys(sanitizeFolderRulesMap(readJsonFromStorage(FOLDER_RULES_STORAGE_KEY, {}))).length,
  }
}

interface FolderItemLite {
  cid: string
  name: string
}

async function listChildFolders(parentCid: string): Promise<FolderItemLite[]> {
  const res = await drive115.file.getFilesWithFallback({
    aid: 1,
    cid: parentCid,
    offset: 0,
    limit: 200,
    show_dir: 1,
  })
  const rows = Array.isArray(res.data) ? res.data : []
  const folders: FolderItemLite[] = []
  for (const row of rows) {
    const rec = row as unknown as Record<string, unknown>
    const isFile = Boolean(rec.fid)
    const cid = rec.cid !== undefined && rec.cid !== null ? String(rec.cid).trim() : ''
    const name = typeof rec.n === 'string' ? rec.n.trim() : ''
    if (!isFile && cid && name)
      folders.push({ cid, name })
  }
  return folders
}

function extractCreatedCid(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object')
    return null
  const record = raw as Record<string, unknown>
  const nested = record.data && typeof record.data === 'object' ? record.data as Record<string, unknown> : null
  const candidates = [record.cid, record.aid, nested?.cid, nested?.file_id, nested?.id]
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim())
      return val.trim()
    if (typeof val === 'number' && Number.isFinite(val))
      return String(val)
  }
  return null
}

async function findOrCreateFolder(parentCid: string, folderName: string, createIfMissing: boolean): Promise<string | null> {
  const existing = (await listChildFolders(parentCid)).find(item => item.name === folderName)
  if (existing)
    return existing.cid
  if (!createIfMissing)
    return null

  const addRes = await drive115.file.addFolder({ pid: parentCid, cname: folderName })
  const directCid = extractCreatedCid(addRes)
  if (directCid)
    return directCid

  const retry = (await listChildFolders(parentCid)).find(item => item.name === folderName)
  return retry?.cid ?? null
}

export function readLastCloudSyncAt(): number {
  const raw = readJsonFromStorage<unknown>(CLOUD_SYNC_LAST_AT_STORAGE_KEY, 0)
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : 0
}

function writeLastCloudSyncAt(ts: number): void {
  writeJsonToStorage(CLOUD_SYNC_LAST_AT_STORAGE_KEY, ts)
}

/** 探测 115 云端同步目录状态 */
export async function inspectCloudFolderSync(): Promise<{
  exists: boolean
  rootCid?: string
  updatedAt?: number
  slotCount: number
}> {
  const rootCid = await findOrCreateFolder('0', CLOUD_SYNC_ROOT_NAME, false)
  if (!rootCid)
    return { exists: false, slotCount: 0 }

  const childFolders = await listChildFolders(rootCid)
  let updatedAt = 0
  for (const folder of childFolders.slice(0, 4)) {
    const descRes = await drive115.file.getFileDesc({ file_id: folder.cid })
    const rawDesc = String(descRes.desc || descRes.file_desc || '')
    const match = rawDesc.match(/ts=(\d+)/)
    const ts = match ? Number(match[1]) : 0
    if (Number.isFinite(ts) && ts > updatedAt)
      updatedAt = ts
  }

  return {
    exists: true,
    rootCid,
    ...(updatedAt > 0 ? { updatedAt } : {}),
    slotCount: childFolders.length,
  }
}

/** 将本地轻量配置推送到 115 专用同步文件夹备注中（零文件上传） */
export async function pushCloudFolderSync(): Promise<{
  rootCid: string
  syncedSlots: number
  chunkCount: number
  updatedAt: number
}> {
  const rootCid = await findOrCreateFolder('0', CLOUD_SYNC_ROOT_NAME, true)
  if (!rootCid)
    throw new Error(`创建云同步目录「${CLOUD_SYNC_ROOT_NAME}」失败`)

  const bundle = collectLocalCloudSyncData()
  const updatedAt = Date.now()
  const slots: Array<[string, unknown]> = [
    ['actors', bundle.actors],
    ['bindings', bundle.bindings],
    ['playlists', bundle.playlists],
    ['settings', bundle.settings],
  ]

  let syncedSlots = 0
  let chunkCount = 0
  const existingChildren = await listChildFolders(rootCid)
  const existingMap = new Map(existingChildren.map(item => [item.name, item.cid]))

  for (const [slotName, data] of slots) {
    const chunks = encodeSyncPayloadChunks(slotName, data, updatedAt)
    syncedSlots += 1
    for (const chunk of chunks) {
      let targetCid: string | undefined = existingMap.get(chunk.folderName)
      if (!targetCid) {
        const created = await findOrCreateFolder(rootCid, chunk.folderName, true)
        if (!created)
          throw new Error(`创建云同步槽位目录「${chunk.folderName}」失败`)
        targetCid = created
        existingMap.set(chunk.folderName, targetCid)
      }
      const res = await drive115.file.setFileDesc({
        file_id: targetCid,
        file_desc: chunk.desc,
      })
      if (!res.state)
        throw new Error(res.error || res.message || `写入槽位「${chunk.folderName}」备注失败`)
      chunkCount += 1
    }
  }

  writeLastCloudSyncAt(updatedAt)
  return { rootCid, syncedSlots, chunkCount, updatedAt }
}

/** 从 115 专用同步文件夹备注拉取并合并配置到本地 */
export async function pullCloudFolderSync(
  mode: 'merge' | 'overwrite' = 'merge',
): Promise<{ found: boolean, updatedAt?: number, summary: CloudSyncApplySummary }> {
  const rootCid = await findOrCreateFolder('0', CLOUD_SYNC_ROOT_NAME, false)
  if (!rootCid) {
    return {
      found: false,
      summary: { appliedSlots: 0, favoriteActorCount: 0, playlistCount: 0, folderRuleCount: 0 },
    }
  }

  const children = await listChildFolders(rootCid)
  const folderDescs: Record<string, string> = {}
  for (const child of children) {
    const descRes = await drive115.file.getFileDesc({ file_id: child.cid })
    folderDescs[child.name] = String(descRes.desc || descRes.file_desc || '')
  }

  const actorsDecoded = decodeSyncPayloadFromChunks('actors', folderDescs)
  const bindingsDecoded = decodeSyncPayloadFromChunks('bindings', folderDescs)
  const playlistsDecoded = decodeSyncPayloadFromChunks('playlists', folderDescs)
  const settingsDecoded = decodeSyncPayloadFromChunks('settings', folderDescs)

  const bundle: CloudSyncBundle = {
    ...(actorsDecoded ? { actors: actorsDecoded.data as CloudSyncActorsPayload } : {}),
    ...(bindingsDecoded ? { bindings: bindingsDecoded.data as CloudSyncBindingsPayload } : {}),
    ...(playlistsDecoded ? { playlists: playlistsDecoded.data as MediaPlaylist[] } : {}),
    ...(settingsDecoded ? { settings: settingsDecoded.data as CloudSyncSettingsPayload } : {}),
  }

  const updatedAt = Math.max(
    actorsDecoded?.updatedAt ?? 0,
    bindingsDecoded?.updatedAt ?? 0,
    playlistsDecoded?.updatedAt ?? 0,
    settingsDecoded?.updatedAt ?? 0,
  )

  const summary = applyCloudSyncBundle(bundle, mode)
  const syncAt = updatedAt > 0 ? updatedAt : Date.now()
  if (summary.appliedSlots > 0)
    writeLastCloudSyncAt(syncAt)

  return {
    found: summary.appliedSlots > 0,
    ...(updatedAt > 0 ? { updatedAt } : {}),
    summary,
  }
}
