import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { evaluateCoarseFilter } from './probeEngine.mjs'

export const DEFAULT_LEDGER_PATH = path.join(
  os.homedir(),
  'Library/Caches/dev-builds/video-compressor/ledger.json',
)

export const DEFAULT_LIBRARY_INDEX_PATH = path.join(
  os.homedir(),
  '.115-mcp/library-index.json',
)

export const DIRECT_UPLOAD_LIMIT_BYTES = 4.5 * 1024 ** 3
const TIER_KEYS = ['uhd4k', 'fhd1080p', 'hd720p', 'sd']
const VALID_PROFILES = new Set(['balanced', 'compact'])

/**
 * 创建空增量账本结构
 */
export function createEmptyLedger() {
  return {
    version: 1,
    defaultProfile: 'balanced',
    protectStarred: true,
    protectLabeled: true,
    protectMarked: true,
    cidProfiles: {},
    lastSeenUtime: 0,
    lastFullSyncAt: null,
    lastIncrementalSyncAt: null,
    totalRemoteVideos: 0,
    replacedNewFids: {},
    entries: {},
  }
}

/**
 * 读取账本文件（不存在时返回空账本）
 */
export function loadLedger(filePath = DEFAULT_LEDGER_PATH) {
  if (!fs.existsSync(filePath))
    return createEmptyLedger()
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
  return {
    ...createEmptyLedger(),
    ...parsed,
    defaultProfile: VALID_PROFILES.has(parsed?.defaultProfile) ? parsed.defaultProfile : 'balanced',
    protectStarred: parsed?.protectStarred ?? true,
    protectLabeled: parsed?.protectLabeled ?? true,
    protectMarked: parsed?.protectMarked ?? true,
    cidProfiles: parsed?.cidProfiles ?? {},
    replacedNewFids: parsed?.replacedNewFids ?? {},
    entries: parsed?.entries ?? {},
  }
}

/**
 * 原子写入账本文件
 */
export function saveLedger(filePath, ledger) {
  const target = filePath || DEFAULT_LEDGER_PATH
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const tmpPath = `${target}.${process.pid}.tmp`
  fs.writeFileSync(tmpPath, JSON.stringify(ledger, null, 2), 'utf8')
  fs.renameSync(tmpPath, target)
}

/**
 * 判断影片是否命中一级（balanced）自动保护：星标 / 文字标签 / 视频打点
 */
export function isEntryProtectedBalanced(ledger, entry) {
  if (ledger?.protectStarred !== false && Boolean(entry?.starred))
    return true
  if (ledger?.protectLabeled !== false && Array.isArray(entry?.labels) && entry.labels.length > 0)
    return true
  if (
    ledger?.protectMarked !== false
    && (Boolean(entry?.hasMarkers)
      || Number(entry?.markerCount ?? 0) > 0
      || (Array.isArray(entry?.markers) && entry.markers.length > 0))
  ) {
    return true
  }
  return false
}

/**
 * 解析单条影片生效的压缩级别（星标 / 文字标签 / 视频打点 默认强制保护为 balanced）
 */
export function resolveEntryProfile(ledger, entry) {
  if (isEntryProtectedBalanced(ledger, entry))
    return 'balanced'
  const explicit = entry?.profile
  if (VALID_PROFILES.has(explicit))
    return explicit
  const cidProfile = ledger?.cidProfiles?.[String(entry?.cid ?? '')]
  if (VALID_PROFILES.has(cidProfile))
    return cidProfile
  return VALID_PROFILES.has(ledger?.defaultProfile) ? ledger.defaultProfile : 'balanced'
}

/**
 * 根据压缩级别（balanced / compact）、平台与清晰度解析实际编码计划
 */
export function resolveEncodingPlan(
  presets,
  { profile = 'balanced', platform = 'nvidia-nvenc', tierKey = 'fhd1080p', height = 0 } = {},
) {
  const normalizedProfile = VALID_PROFILES.has(profile) ? profile : 'balanced'
  const profileCfg = presets?.profiles?.[normalizedProfile] ?? presets?.profiles?.balanced ?? {}
  const presetName = platform === 'macos-videotoolbox'
    ? (profileCfg.defaultVtPreset || `hevc-vt-${normalizedProfile}`)
    : (profileCfg.defaultNvencPreset || `hevc-nvenc-${normalizedProfile}`)

  const presetCfg = presets?.presets?.[presetName] ?? {}
  const baseTier = presets?.filter?.tiers?.[tierKey] ?? presets?.filter?.tiers?.fhd1080p ?? {}
  const overrideTier = presetCfg?.tierOverrides?.[tierKey] ?? {}
  const tier = { ...baseTier, ...overrideTier }

  const maxOutputHeight = tier.maxOutputHeight ?? presetCfg.maxOutputHeight ?? profileCfg.maxOutputHeight ?? null
  const needsDownscale = maxOutputHeight === 1080 && (height > 1080 || (height === 0 && tierKey === 'uhd4k'))

  const rawCq = tier.cq ?? presetCfg.cq

  return {
    profile: normalizedProfile,
    presetName,
    tierKey,
    rateControlMode: String(presetCfg.rateControlMode ?? presets?.rateControlMode ?? 'constrained-vbr'),
    cq: rawCq != null && Number.isFinite(Number(rawCq)) ? Number(rawCq) : null,
    targetVideoMbps: Number(tier.targetVideoMbps ?? 4.2),
    maxrateMbps: Number(tier.maxrateMbps ?? 6.3),
    bufsizeMbps: Number(tier.bufsizeMbps ?? 8.4),
    maxOutputHeight,
    scaleFilter: needsDownscale ? 'scale=-2:1080' : null,
    audioCopyMaxBitrateKbps: Number(
      presetCfg.audioCopyMaxBitrateKbps
      ?? profileCfg.audioCopyMaxBitrateKbps
      ?? presets?.audioPolicy?.copyMaxBitrateKbps
      ?? 256,
    ),
    audioFallbackBitrate: String(
      profileCfg.audioFallbackBitrate
      ?? presets?.audioPolicy?.stereoFallbackBitrate
      ?? '192k',
    ),
  }
}

function evaluateEntryMetrics(video, { ledger, presets, platform = 'nvidia-nvenc' }) {
  const effectiveProfile = resolveEntryProfile(ledger, video)
  const coarse = evaluateCoarseFilter(video, presets.filter)
  const plan = resolveEncodingPlan(presets, {
    profile: effectiveProfile,
    platform,
    tierKey: coarse.tierKey,
  })
  const size = Number(video.size ?? 0)
  const duration = Number(video.duration ?? 0)
  const audioMbps = effectiveProfile === 'compact' ? 0.15 : 0.25

  let estTargetBytes = 0
  let estSavedBytes = 0
  if (duration > 0) {
    estTargetBytes = Math.round(((plan.targetVideoMbps + audioMbps) * 1_000_000 * duration) / 8)
    estSavedBytes = Math.max(0, size - estTargetBytes)
  }

  const minDurationSec = presets?.filter?.minDurationSec ?? 300
  const meetsDuration = duration === 0 || duration >= minDurationSec
  const hasEnoughSavings = duration <= 0 || estSavedBytes > size * 0.25

  let isEligible = false
  let reason = coarse.reason
  if (effectiveProfile === 'compact' && size > 0 && meetsDuration && hasEnoughSavings) {
    isEligible = true
    reason = coarse.status === 'candidate' ? coarse.reason : 'compact_profile_target'
  }
  else {
    isEligible = coarse.status === 'candidate' && hasEnoughSavings
    reason = isEligible
      ? coarse.reason
      : (coarse.status === 'candidate' ? 'insufficient_savings' : coarse.reason)
  }

  return {
    effectiveProfile,
    tierKey: coarse.tierKey,
    avgMbps: coarse.avgMbps,
    estTargetBytes,
    estSavedBytes,
    status: isEligible ? 'pending' : 'skipped',
    reason,
  }
}

/**
 * 导入批量压制脚本产出的 JSONL 结果到账本
 */
export function importBatchResults(ledger, jsonlPath) {
  if (!fs.existsSync(jsonlPath))
    throw new Error(`找不到结果文件: ${jsonlPath}`)

  const lines = fs.readFileSync(jsonlPath, 'utf8').split(/\r?\n/)
  const stats = { imported: 0, replaced: 0, skipped: 0, failed: 0 }
  const nowIso = new Date().toISOString()

  for (const raw of lines) {
    const line = raw.trim()
    if (!line)
      continue
    const row = JSON.parse(line)
    const fid = String(row.fid ?? '')
    if (!fid)
      continue

    const prev = ledger.entries[fid] ?? {}
    const origBytes = Number.isFinite(Number(row.origMB))
      ? Math.round(Number(row.origMB) * 1024 * 1024)
      : (prev.size ?? 0)
    const compBytes = Number.isFinite(Number(row.compMB)) && row.compMB !== null
      ? Math.round(Number(row.compMB) * 1024 * 1024)
      : null
    const savedBytes = Number.isFinite(Number(row.savedMB)) && row.savedMB !== null
      ? Math.round(Number(row.savedMB) * 1024 * 1024)
      : (compBytes !== null ? Math.max(0, origBytes - compBytes) : null)

    const status = row.status === 'replaced'
      ? 'replaced'
      : row.status === 'skipped'
        ? 'skipped'
        : 'failed'

    const newFid = row.newFid ? String(row.newFid) : prev.newFid ?? null
    const tierKey = typeof row.tier === 'string' ? row.tier.split(' ')[0] : (prev.tierKey ?? 'fhd1080p')

    ledger.entries[fid] = {
      ...prev,
      fid,
      cid: String(row.parentCid ?? prev.cid ?? ''),
      name: String(row.name ?? prev.name ?? ''),
      size: origBytes,
      tierKey,
      status,
      reason: row.reason ? String(row.reason) : (prev.reason ?? ''),
      newFid,
      compBytes,
      actualSavedBytes: savedBytes,
      updatedAt: nowIso,
    }

    if (status === 'replaced') {
      stats.replaced += 1
      if (newFid)
        ledger.replacedNewFids[newFid] = fid
    }
    else if (status === 'skipped') {
      stats.skipped += 1
    }
    else {
      stats.failed += 1
    }
    stats.imported += 1
  }

  return stats
}

/**
 * 将扫描到的视频列表合并进账本（增量/全量通用）
 */
export function mergeScannedVideos(
  ledger,
  videos,
  { presets, presetName = 'hevc-nvenc-balanced', mode = 'incremental', totalRemoteCount } = {},
) {
  const platform = presets?.presets?.[presetName]?.platform ?? 'nvidia-nvenc'
  const nowIso = new Date().toISOString()
  const stats = {
    processed: 0,
    addedPending: 0,
    updatedPending: 0,
    skipped: 0,
    alreadyDone: 0,
    newMaxUtime: ledger.lastSeenUtime || 0,
  }

  for (const video of videos) {
    const fid = String(video.fid ?? '')
    if (!fid)
      continue
    stats.processed += 1

    const utime = Number(video.utime ?? 0) || 0
    if (utime > stats.newMaxUtime)
      stats.newMaxUtime = utime

    if (ledger.replacedNewFids?.[fid]) {
      stats.alreadyDone += 1
      continue
    }

    const prev = ledger.entries[fid]
    const mergedLabels = Array.from(
      new Set([
        ...(Array.isArray(video.labels) ? video.labels.map(String).filter(Boolean) : []),
        ...(Array.isArray(prev?.labels) ? prev.labels.map(String).filter(Boolean) : []),
      ]),
    )
    const mergedHasMarkers = Boolean(
      video.hasMarkers
      || Number(video.markerCount ?? 0) > 0
      || (Array.isArray(video.markers) && video.markers.length > 0)
      || prev?.hasMarkers,
    )

    if (prev && (prev.status === 'replaced' || prev.status === 'skipped')) {
      ledger.entries[fid] = {
        ...prev,
        pickCode: video.pickCode || prev.pickCode,
        cid: video.cid || prev.cid,
        name: video.name || prev.name,
        starred: video.starred ?? prev.starred ?? false,
        labels: mergedLabels,
        hasMarkers: mergedHasMarkers,
        utime: utime || prev.utime || 0,
        sha1: video.sha1 || prev.sha1,
      }
      stats.alreadyDone += 1
      continue
    }

    const name = String(video.name ?? '')
    const lower = name.toLowerCase()
    if (lower.endsWith('.iso') || name.includes('.__hevc_')) {
      ledger.entries[fid] = {
        fid,
        pickCode: String(video.pickCode ?? ''),
        cid: String(video.cid ?? ''),
        name,
        size: Number(video.size ?? 0),
        duration: Number(video.duration ?? 0),
        vdi: video.vdi,
        utime,
        sha1: video.sha1,
        starred: Boolean(video.starred),
        labels: mergedLabels,
        hasMarkers: mergedHasMarkers,
        tierKey: 'sd',
        effectiveProfile: 'balanced',
        status: 'skipped',
        reason: lower.endsWith('.iso') ? 'iso_disc_image' : 'temp_hevc_artifact',
        estTargetBytes: 0,
        estSavedBytes: 0,
        updatedAt: nowIso,
      }
      stats.skipped += 1
      continue
    }

    const candidateVideo = {
      ...video,
      starred: Boolean(video.starred ?? prev?.starred),
      labels: mergedLabels,
      hasMarkers: mergedHasMarkers,
      profile: prev?.profile,
    }
    const evaluated = evaluateEntryMetrics(candidateVideo, { ledger, presets, platform })

    ledger.entries[fid] = {
      fid,
      pickCode: String(video.pickCode ?? ''),
      cid: String(video.cid ?? ''),
      name,
      size: Number(video.size ?? 0),
      duration: Number(video.duration ?? 0),
      vdi: video.vdi,
      utime,
      sha1: video.sha1,
      starred: candidateVideo.starred,
      labels: mergedLabels,
      hasMarkers: mergedHasMarkers,
      profile: prev?.profile,
      effectiveProfile: evaluated.effectiveProfile,
      tierKey: evaluated.tierKey,
      avgMbps: evaluated.avgMbps,
      status: evaluated.status,
      reason: evaluated.reason,
      estTargetBytes: evaluated.estTargetBytes,
      estSavedBytes: evaluated.estSavedBytes,
      updatedAt: nowIso,
    }

    if (evaluated.status === 'pending') {
      if (prev?.status === 'pending')
        stats.updatedPending += 1
      else
        stats.addedPending += 1
    }
    else {
      stats.skipped += 1
    }
  }

  ledger.lastSeenUtime = stats.newMaxUtime
  if (mode === 'full') {
    ledger.lastFullSyncAt = nowIso
    if (Number.isFinite(Number(totalRemoteCount)) && Number(totalRemoteCount) > 0)
      ledger.totalRemoteVideos = Number(totalRemoteCount)
    else
      ledger.totalRemoteVideos = Math.max(ledger.totalRemoteVideos || 0, videos.length)
  }
  else {
    ledger.lastIncrementalSyncAt = nowIso
  }

  return stats
}

/**
 * 按目录 (cid) 或单文件 (fid) 设置一级/二级压缩规则并重算预估收益
 */
export function setProfileRule(
  ledger,
  { cid, fid, profile, presets, platform = 'nvidia-nvenc' } = {},
) {
  if (!VALID_PROFILES.has(profile))
    throw new Error(`无效的压缩级别: ${profile}（仅支持 balanced 或 compact）`)
  if (!cid && !fid)
    throw new Error('必须提供 --cid 或 --fid')

  if (cid) {
    ledger.cidProfiles = ledger.cidProfiles ?? {}
    ledger.cidProfiles[String(cid)] = profile
  }
  if (fid && ledger.entries[String(fid)]) {
    ledger.entries[String(fid)].profile = profile
  }

  const nowIso = new Date().toISOString()
  let updatedCount = 0
  let newlyPending = 0
  let newlySkipped = 0

  for (const entry of Object.values(ledger.entries ?? {})) {
    const matchesFid = fid && String(entry.fid) === String(fid)
    const matchesCid = cid && String(entry.cid) === String(cid)
    if (!matchesFid && !matchesCid)
      continue
    if (entry.status === 'replaced')
      continue
    if (entry.reason === 'iso_disc_image' || entry.reason === 'temp_hevc_artifact')
      continue

    const prevStatus = entry.status
    const evaluated = evaluateEntryMetrics(entry, { ledger, presets, platform })
    entry.effectiveProfile = evaluated.effectiveProfile
    entry.tierKey = evaluated.tierKey
    entry.avgMbps = evaluated.avgMbps
    entry.estTargetBytes = evaluated.estTargetBytes
    entry.estSavedBytes = evaluated.estSavedBytes
    entry.status = evaluated.status
    entry.reason = evaluated.reason
    entry.updatedAt = nowIso

    updatedCount += 1
    if (prevStatus !== 'pending' && evaluated.status === 'pending')
      newlyPending += 1
    else if (prevStatus === 'pending' && evaluated.status !== 'pending')
      newlySkipped += 1
  }

  return { updatedCount, newlyPending, newlySkipped }
}

/**
 * 从 115master MCP 同步的 library-index.json 匹配打点视频并标记 hasMarkers
 */
export function syncMarkersFromLibraryIndex(ledger, indexPath = DEFAULT_LIBRARY_INDEX_PATH) {
  if (!indexPath || !fs.existsSync(indexPath))
    return { matched: 0 }

  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(indexPath, 'utf8'))
  }
  catch {
    return { matched: 0 }
  }

  const works = Array.isArray(parsed?.works)
    ? parsed.works
    : Array.isArray(parsed?.entries)
      ? parsed.entries
      : Array.isArray(parsed)
        ? parsed
        : []

  const markedFids = new Set()
  const markedPickCodes = new Set()
  for (const w of works) {
    if (!w)
      continue
    const hasMark = Boolean(w.hasMarkers) || Number(w.markerCount ?? 0) > 0 || (Array.isArray(w.markers) && w.markers.length > 0)
    if (!hasMark)
      continue
    if (w.fid)
      markedFids.add(String(w.fid))
    if (w.pickCode || w.pc)
      markedPickCodes.add(String(w.pickCode ?? w.pc))
    if (Array.isArray(w.files)) {
      for (const f of w.files) {
        if (f?.fid)
          markedFids.add(String(f.fid))
        if (f?.pickCode || f?.pc)
          markedPickCodes.add(String(f.pickCode ?? f.pc))
      }
    }
  }

  let matched = 0
  for (const entry of Object.values(ledger.entries ?? {})) {
    const hit = (entry.fid && markedFids.has(String(entry.fid)))
      || (entry.pickCode && markedPickCodes.has(String(entry.pickCode)))
    if (hit) {
      if (!entry.hasMarkers)
        matched += 1
      entry.hasMarkers = true
    }
  }

  return { matched }
}

/**
 * 离线统计账本摘要与高收益待压 Top N 候选
 */
export function getLedgerSummary(ledger, { topN = 15, onlyUnder5GB = false, profileFilter = null } = {}) {
  const entries = Object.values(ledger.entries ?? {})
  const counts = {
    totalTracked: entries.length,
    pending: 0,
    replaced: 0,
    skipped: 0,
    failed: 0,
    under5GBPending: 0,
    over5GBPending: 0,
  }
  const byTier = Object.fromEntries(
    TIER_KEYS.map(k => [k, { pending: 0, origBytes: 0, estTargetBytes: 0, estSavedBytes: 0 }]),
  )
  const byProfile = {
    balanced: { pending: 0, origBytes: 0, estTargetBytes: 0, estSavedBytes: 0 },
    compact: { pending: 0, origBytes: 0, estTargetBytes: 0, estSavedBytes: 0 },
  }

  let totalPendingOrigBytes = 0
  let totalPendingTargetBytes = 0
  let totalPendingSavedBytes = 0
  let totalActualSavedBytes = 0
  const pendingList = []

  for (const e of entries) {
    if (e.status === 'replaced') {
      counts.replaced += 1
      totalActualSavedBytes += Number(e.actualSavedBytes ?? 0)
    }
    else if (e.status === 'skipped') {
      counts.skipped += 1
    }
    else if (e.status === 'failed') {
      counts.failed += 1
    }
    else if (e.status === 'pending') {
      const effectiveProfile = e.effectiveProfile || resolveEntryProfile(ledger, e)
      if (profileFilter && effectiveProfile !== profileFilter)
        continue

      counts.pending += 1
      const size = Number(e.size ?? 0)
      const estTarget = Number(e.estTargetBytes ?? 0)
      const estSaved = Number(e.estSavedBytes ?? 0)
      const isUnder5GB = estTarget < DIRECT_UPLOAD_LIMIT_BYTES
      if (isUnder5GB)
        counts.under5GBPending += 1
      else
        counts.over5GBPending += 1

      totalPendingOrigBytes += size
      totalPendingTargetBytes += estTarget
      totalPendingSavedBytes += estSaved

      const tierBucket = byTier[e.tierKey] ?? byTier.fhd1080p
      tierBucket.pending += 1
      tierBucket.origBytes += size
      tierBucket.estTargetBytes += estTarget
      tierBucket.estSavedBytes += estSaved

      const profileBucket = byProfile[effectiveProfile] ?? byProfile.balanced
      profileBucket.pending += 1
      profileBucket.origBytes += size
      profileBucket.estTargetBytes += estTarget
      profileBucket.estSavedBytes += estSaved

      if (!onlyUnder5GB || isUnder5GB)
        pendingList.push({ ...e, effectiveProfile })
    }
  }

  pendingList.sort((a, b) => (Number(b.estSavedBytes ?? 0) - Number(a.estSavedBytes ?? 0)))

  return {
    lastSeenUtime: ledger.lastSeenUtime || 0,
    lastFullSyncAt: ledger.lastFullSyncAt ?? null,
    lastIncrementalSyncAt: ledger.lastIncrementalSyncAt ?? null,
    totalRemoteVideos: ledger.totalRemoteVideos || 0,
    counts,
    totalPendingOrigBytes,
    totalPendingTargetBytes,
    totalPendingSavedBytes,
    totalActualSavedBytes,
    byTier,
    byProfile,
    topCandidates: pendingList.slice(0, topN),
  }
}
