import type { FolderDedupePolicy } from './folderMeta'
import type { IndexedVideo, LibraryFileItem } from './types'
import type { MarkerDoc } from '@/utils/markers/types'
import { normalizeAvNumber } from '@/utils/jav/avNumber'
import { hasAdVideoKeyword } from './adVideoDetect'
import { isLadaFileName, isLtxFileName, UNCENSORED_SUFFIX_RE } from './uncensoredDetector'

export type DuplicateKind = 'sha1' | 'avNumber' | 'edition' | 'similar'

export interface DuplicateFileCandidate extends IndexedVideo {
  mediaKey: string
  keepScore: number
  keepReasons: string[]
  recommendedKeep: boolean
  markerCount: number
}

export interface DuplicateGroup {
  id: string
  kind: DuplicateKind
  title: string
  key: string
  mediaKey?: string
  files: DuplicateFileCandidate[]
  totalSize: number
  reclaimableSize: number
  suspectedMultiPart: boolean
  /** SHA1 完全重复且命中明确垃圾/广告关键词（无星标、非 .iso），智能勾选将全选删除 */
  allAdJunk?: boolean
}

const DISC_IMAGE_EXT_RE = /\.iso$/i

/** 判断是否为「SHA1 完全重复且命中明确垃圾/广告关键词」的可全删重复组（排除星标、.iso 镜像与非垃圾白名单） */
export function isExplicitAdDuplicateGroup(
  group: Pick<DuplicateGroup, 'kind'> & {
    files: ReadonlyArray<Pick<IndexedVideo, 'name' | 'starred'> & Partial<Pick<IndexedVideo, 'fid' | 'cid'>>>
  },
  options?: Pick<DedupeKeepOptions, 'excludedFids' | 'excludedCids' | 'protectedFids' | 'folderDedupePolicyByCid'>,
): boolean {
  if (group.kind !== 'sha1' || group.files.length === 0)
    return false
  if (group.files.some(file =>
    file.starred
    || DISC_IMAGE_EXT_RE.test(file.name.trim())
    || Boolean(file.fid && options?.excludedFids?.has(file.fid))
    || Boolean(file.cid && options?.excludedCids?.has(file.cid))
    || Boolean(file.fid && options?.protectedFids?.has(file.fid))
    || Boolean(file.cid && options?.folderDedupePolicyByCid?.get(file.cid) === 'protect'),
  )) {
    return false
  }
  return group.files.some(file => hasAdVideoKeyword(file.name))
}

const BYTES_PER_GB = 1024 * 1024 * 1024
const MTIME_SCORE_EPOCH_SEC = 1_577_836_800
const SECONDS_PER_MONTH = 30 * 86400

/** 智能保留的理想体积区间：1GB ≤ size ≤ 8GB 优先保留，过小或过大优先删除 */
export const KEEP_SIZE_MIN_BYTES = 1 * BYTES_PER_GB
export const KEEP_SIZE_MAX_BYTES = 8 * BYTES_PER_GB

/** 体积偏离理想区间的程度：区间内为 0，区间外按对数距离递增（越小越接近区间） */
export function sizeBandDistance(size: number): number {
  const safe = Math.max(size, 1)
  if (safe < KEEP_SIZE_MIN_BYTES)
    return Math.log(KEEP_SIZE_MIN_BYTES / safe)
  if (safe > KEEP_SIZE_MAX_BYTES)
    return Math.log(safe / KEEP_SIZE_MAX_BYTES)
  return 0
}

/** 体积区间比较器：区间内优先，区间外越接近区间越靠前 */
function compareSizeBand(a: { size: number }, b: { size: number }): number {
  return sizeBandDistance(a.size) - sizeBandDistance(b.size)
}

const BD_EDITION_PREFIX_MAP: Record<string, string> = {
  LAFBD: 'LAF',
  CWPBD: 'CWP',
  MKBD: 'MKD',
  SMBD: 'SMD',
  KIBD: 'KID',
  MCBD: 'MCD',
  S2MBD: 'S2M',
}

const BD_EDITION_ENTRIES = Object.entries(BD_EDITION_PREFIX_MAP)

/** 识别同作蓝光版与普通版映射键，仅限明确白名单系列 */
export function resolveEditionWorkKey(
  avNumber?: string | null,
): { workKey: string, isBluRay: boolean } | null {
  const normalized = normalizeAvNumber(avNumber)
  if (!normalized)
    return null

  for (const [bdPrefix, basePrefix] of BD_EDITION_ENTRIES) {
    if (normalized.startsWith(bdPrefix)) {
      const rest = normalized.slice(bdPrefix.length)
      if (/^S?\d+$/.test(rest))
        return { workKey: `${basePrefix}${rest}`, isBluRay: true }
    }
    if (normalized.startsWith(basePrefix)) {
      const rest = normalized.slice(basePrefix.length)
      if (/^S?\d+$/.test(rest))
        return { workKey: `${basePrefix}${rest}`, isBluRay: false }
    }
  }

  return null
}

interface PartMarker {
  family: 'ep' | 'part' | 'zh' | 'paren' | 'letter' | 'num'
  key: string
}

function extractPartMarker(name: string): PartMarker | null {
  const sxeMatch = name.match(/(?<![a-z0-9])(s\d{1,2}e\d{1,3})(?![a-z0-9])/i)
  if (sxeMatch)
    return { family: 'ep', key: sxeMatch[1].toLowerCase() }

  const epMatch = name.match(/(?<![a-z0-9])(?:ep|e)[\s._-]*(\d{1,3})(?![a-z0-9])/i)
  if (epMatch)
    return { family: 'ep', key: String(Number(epMatch[1])) }

  const zhEpMatch = name.match(/第\s*(\d{1,3})\s*[集话話期回]/)
  if (zhEpMatch)
    return { family: 'ep', key: String(Number(zhEpMatch[1])) }

  const partMatch = name.match(/(cd|part|disc)[\s._-]*(\d+)/i)
  if (partMatch)
    return { family: 'part', key: `${partMatch[1].toLowerCase()}${Number(partMatch[2])}` }

  const letterMatch = name.match(/[-_\s]([A-D])(?=\.[^.]+$)/)
  if (letterMatch)
    return { family: 'letter', key: letterMatch[1].toUpperCase() }

  const zhMatch = name.match(/(上集|下集)/)
  if (zhMatch)
    return { family: 'zh', key: zhMatch[1] }

  const stem = name.replace(/\.[^.]+$/, '')
  const parenMatch = stem.match(/\((\d+)\)\s*$/)
  if (parenMatch)
    return { family: 'paren', key: String(Number(parenMatch[1])) }

  return null
}

function extractSameFolderEpisodeMarker(name: string): PartMarker | null {
  const stem = name.replace(/\.[^.]+$/, '').trim()
  if (!stem)
    return null

  const pureLetterMatch = stem.match(/^[-_\s]*([A-F])$/i)
  if (pureLetterMatch)
    return { family: 'letter', key: pureLetterMatch[1].toUpperCase() }

  const trailingLetterMatch = stem.match(/[-\s._\d]([A-F])$/i)
  if (trailingLetterMatch)
    return { family: 'letter', key: trailingLetterMatch[1].toUpperCase() }

  const pureNumberMatch = stem.match(/^[-_\s]*0*(\d{1,3})$/)
  if (pureNumberMatch && Number(pureNumberMatch[1]) > 0)
    return { family: 'num', key: String(Number(pureNumberMatch[1])) }

  const trailingNumberMatch = stem.match(/[\-_\s.\u4E00-\u9FFF]0*(\d{1,3})$/)
  if (trailingNumberMatch && Number(trailingNumberMatch[1]) > 0)
    return { family: 'num', key: String(Number(trailingNumberMatch[1])) }

  return null
}

/**
 * 检测一组文件名是否包含 >=2 个不同的分集/分段标记（如 cd1/cd2、上集/下集）
 */
export function isSuspectedMultiPartGroup(names: string[]): boolean {
  const markers = new Set(
    names
      .map(extractPartMarker)
      .filter((marker): marker is PartMarker => marker !== null)
      .map(marker => `${marker.family}:${marker.key}`),
  )
  return markers.size >= 2
}

/**
 * 判断同一目录下的多个视频文件是否为连续分集/分段（如 `-1`/`-2`、`3`、`A`/`B`、`cd1`/`cd2` 等），
 * 这类文件属于同一作品的不同集数，不应视为重复版本（SHA1 完全一致除外）。
 */
export function isSameFolderEpisodeGroup(
  files: ReadonlyArray<Pick<IndexedVideo, 'cid' | 'name' | 'sha1'>>,
): boolean {
  if (files.length < 2)
    return false
  if (hasUniformSha1(files))
    return false

  const firstCid = files[0]?.cid?.trim()
  if (!firstCid || !files.every(file => file.cid?.trim() === firstCid))
    return false

  let family: PartMarker['family'] | null = null
  const keys = new Set<string>()
  for (const file of files) {
    const marker = extractSameFolderEpisodeMarker(file.name)
    if (!marker)
      return false
    if (family === null)
      family = marker.family
    else if (family !== marker.family)
      return false
    keys.add(marker.key)
  }

  return keys.size === files.length
}

/**
 * 判断一组视频文件是否拥有完全一致的非空 SHA1（内容完全相同，不属于分段视频）
 */
export function hasUniformSha1(files: ReadonlyArray<Pick<IndexedVideo, 'sha1'>>): boolean {
  if (files.length < 2)
    return false
  const first = files[0]?.sha1?.trim().toLowerCase()
  if (!first)
    return false
  return files.every(file => file.sha1?.trim().toLowerCase() === first)
}

/**
 * 为单个视频文件计算保留优先级评分与原因
 */
export function scoreFileForKeep(
  file: Pick<IndexedVideo, 'name' | 'size' | 'duration' | 'mtime' | 'starred' | 'labels'>,
  markerCount = 0,
): { score: number, reasons: string[] } {
  const reasons: string[] = []
  const parts: number[] = []

  if (file.starred) {
    parts.push(1000)
    reasons.push('已星标')
  }

  if (markerCount > 0) {
    parts.push(500 + Math.min(markerCount, 10) * 20)
    reasons.push(`有 ${markerCount} 个打点`)
  }

  if (file.labels && file.labels.length > 0) {
    parts.push(200)
    reasons.push('有网盘标签')
  }

  if (/-C(?=\.[^.]+$|$)|[-_\s[\](](?:中字|中文|CHS|CHT|SUB)/i.test(file.name)) {
    parts.push(150)
    reasons.push('含中文字幕标记')
  }

  if (isLtxFileName(file.name)) {
    parts.push(180)
    reasons.push('LTX 高级去码')
  }
  else if (isLadaFileName(file.name)) {
    parts.push(150)
    reasons.push('LADA 去码')
  }

  if (/(?:^|[^A-Z0-9])(?:LAFBD|CWPBD|MKBD|SMBD|KIBD|MCBD|S2MBD)[-_\s]?S?\d+|BLU-?RAY|BDMV|BDRIP/i.test(file.name)) {
    parts.push(120)
    reasons.push('蓝光版')
  }

  if (UNCENSORED_SUFFIX_RE.test(file.name) || /无码|無碼|破解|流出|去码|去碼|破坏版|破壞版|无修正|無修正/.test(file.name)) {
    parts.push(100)
    reasons.push('无码/破解版')
  }

  if (/4K|2160P|UHD/i.test(file.name)) {
    parts.push(80)
    reasons.push('4K 分辨率标记')
  }
  else if (/1080P|FHD/i.test(file.name)) {
    parts.push(50)
    reasons.push('1080P 分辨率标记')
  }

  if (file.size > 0) {
    const distance = sizeBandDistance(file.size)
    const sizeBandScore = Math.max(0, Math.round(400 - distance * 200))
    if (sizeBandScore > 0)
      parts.push(sizeBandScore)
    if (distance === 0)
      reasons.push('体积适中（1–8GB）')
  }

  if (file.duration > 0)
    parts.push(Math.round(Math.min(file.duration / 60, 240) * 0.5))

  if (file.mtime > 0) {
    const mtimeSec = file.mtime > 1e12 ? file.mtime / 1000 : file.mtime
    const monthsSinceEpoch = Math.max(0, (mtimeSec - MTIME_SCORE_EPOCH_SEC) / SECONDS_PER_MONTH)
    parts.push(Math.round(Math.min(monthsSinceEpoch, 120)))
  }

  return {
    score: parts.reduce((sum, n) => sum + n, 0),
    reasons,
  }
}

export function countDocMarkers(doc?: MarkerDoc): number {
  if (!doc?.markers?.length)
    return 0
  return doc.markers.filter(marker => !marker.deleted).length
}

export function resolveFallbackMediaKey(video: IndexedVideo): string {
  if (video.avNumber) {
    const normalized = normalizeAvNumber(video.avNumber)
    if (normalized)
      return `jav:${normalized}`
  }
  return `file:${video.fid}`
}

export interface DedupeKeepOptions {
  /** 兼容保留项：当前默认已按「1–8GB 体积区间 → 入库时间更新优先 → 综合评分」保留 */
  preferNewest?: boolean
  /** 手动标记为非垃圾的视频 fid 白名单 */
  excludedFids?: ReadonlySet<string>
  /** 手动标记为非垃圾的目录 cid 白名单 */
  excludedCids?: ReadonlySet<string>
  /** 视频备注 `keep=1` 铁保 fid 集合（永不自动勾选删除） */
  protectedFids?: ReadonlySet<string>
  /** 文件夹备注 `dedupe` 策略映射（key 为 cid） */
  folderDedupePolicyByCid?: ReadonlyMap<string, FolderDedupePolicy>
}

interface FileDedupePolicyState {
  rank: 0 | 1 | 2 | 3
  protected: boolean
  reason?: string
}

function resolveFileDedupeStatus(
  file: { fid?: string, cid?: string },
  options?: DedupeKeepOptions,
): FileDedupePolicyState {
  if (file.fid && options?.protectedFids?.has(file.fid))
    return { rank: 3, protected: true, reason: '去重铁保' }
  const folderPolicy = file.cid ? options?.folderDedupePolicyByCid?.get(file.cid) : undefined
  if (folderPolicy === 'protect')
    return { rank: 3, protected: true, reason: '目录保护区' }
  if (folderPolicy === 'prefer')
    return { rank: 2, protected: false, reason: '目录优先保留' }
  if (folderPolicy === 'temp')
    return { rank: 0, protected: false, reason: '临时目录' }
  return { rank: 1, protected: false }
}

export function compareCandidates(a: DuplicateFileCandidate, b: DuplicateFileCandidate): number {
  return (
    compareSizeBand(a, b)
    || b.mtime - a.mtime
    || b.keepScore - a.keepScore
    || b.size - a.size
    || a.fid.localeCompare(b.fid)
  )
}

function compareCandidatesWithOptions(
  a: DuplicateFileCandidate,
  b: DuplicateFileCandidate,
  options?: DedupeKeepOptions,
): number {
  const rankDiff = resolveFileDedupeStatus(b, options).rank - resolveFileDedupeStatus(a, options).rank
  if (rankDiff !== 0)
    return rankDiff
  return compareCandidates(a, b)
}

function hasDedupePolicyOverrides(options?: DedupeKeepOptions): boolean {
  return Boolean(
    (options?.protectedFids?.size ?? 0) > 0
    || (options?.folderDedupePolicyByCid?.size ?? 0) > 0,
  )
}

/** 根据保留策略（如「优先保留最新」、非垃圾白名单、去重铁保与目录策略）重排重复组内的推荐保留项与可释放空间 */
export function applyDedupeKeepStrategy(
  groups: readonly DuplicateGroup[],
  options?: DedupeKeepOptions,
): DuplicateGroup[] {
  const hasExclusions = Boolean((options?.excludedFids?.size ?? 0) > 0 || (options?.excludedCids?.size ?? 0) > 0)
  const hasPolicyOverrides = hasDedupePolicyOverrides(options)
  if (!options?.preferNewest && !hasExclusions && !hasPolicyOverrides)
    return [...groups]

  return groups.map((group) => {
    const wasAdJunk = Boolean(group.allAdJunk || isExplicitAdDuplicateGroup(group))
    const stillAdJunk = wasAdJunk && isExplicitAdDuplicateGroup(group, options)
    if (stillAdJunk)
      return group
    if (!options?.preferNewest && !wasAdJunk && !hasPolicyOverrides)
      return group

    const sorted = [...group.files].sort((a, b) => compareCandidatesWithOptions(a, b, options))
    const files = sorted.map((file, idx) => {
      const recommendedKeep = idx === 0
      const policyReason = resolveFileDedupeStatus(file, options).reason
      let keepReasons = file.keepReasons
      if (policyReason && !keepReasons.includes(policyReason))
        keepReasons = [policyReason, ...keepReasons]
      if (options?.preferNewest && recommendedKeep && file.mtime > 0 && !keepReasons.includes('最新入库'))
        keepReasons = ['最新入库', ...keepReasons]
      return {
        ...file,
        recommendedKeep,
        keepReasons,
      }
    })
    const keptSize = files[0]?.size ?? 0
    return {
      ...group,
      allAdJunk: undefined,
      files,
      reclaimableSize: Math.max(0, group.totalSize - keptSize),
    }
  })
}

export function normalizeStem(name: string): string {
  return name
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[[(【（](?:1080p|720p|2160p|4k|x264|x265|h\.?264|h\.?265|hevc|aac|hd|fhd|uhd)[\])】）]/gi, '')
    .replace(/1080p|720p|2160p|4k|x264|x265|h\.?264|h\.?265|hevc/gi, '')
    .replace(/[\s._\-()[\]【】（）]+/g, '')
    .trim()
}

/**
 * 为媒体库单条目的文件列表计算去重保留评分与推荐保留标记
 */
export function scoreEntryFilesForDedupe(
  files: LibraryFileItem[],
  markerCountByPickCode?: Map<string, number>,
  options?: DedupeKeepOptions,
): Array<{ file: LibraryFileItem, keepScore: number, keepReasons: string[], recommendedKeep: boolean }> {
  const maxMtime = files.reduce((max, file) => Math.max(max, file.mtime), 0)
  const scored = files
    .map((file) => {
      const markerCount = markerCountByPickCode?.get(file.pickCode) ?? 0
      const result = scoreFileForKeep(file, markerCount)
      const policy = resolveFileDedupeStatus(file, options)
      const reasons = policy.reason && !result.reasons.includes(policy.reason)
        ? [policy.reason, ...result.reasons]
        : result.reasons
      return {
        file,
        markerCount,
        keepScore: result.score,
        keepReasons: reasons,
        policyRank: policy.rank,
      }
    })
    .sort((a, b) => (
      b.policyRank - a.policyRank
      || compareSizeBand(a.file, b.file)
      || b.file.mtime - a.file.mtime
      || b.keepScore - a.keepScore
      || b.file.size - a.file.size
      || a.file.fid.localeCompare(b.file.fid)
    ))

  return scored.map((item, idx) => {
    const recommendedKeep = idx === 0
    const keepReasons = recommendedKeep && item.file.mtime > 0 && item.file.mtime === maxMtime && !item.keepReasons.includes('最新入库')
      ? ['最新入库', ...item.keepReasons]
      : item.keepReasons
    return {
      file: item.file,
      keepScore: item.keepScore,
      keepReasons,
      recommendedKeep,
    }
  })
}

/**
 * 智能勾选当前重复组中的冗余文件：
 * - SHA1 完全重复且命中明确垃圾/广告关键词：全选该组所有文件
 * - 其他非疑似分段组（含其余 SHA1 一致重复组）：保留推荐项，勾选其余冗余文件
 * - 疑似分段组：若组内存在 SHA1 完全一致的重复文件，同 SHA1 仅保留评分最高的一份并勾选其余冗余
 */
export function selectSmartRedundantFids(
  groups: readonly DuplicateGroup[],
  options?: DedupeKeepOptions,
): { fids: Set<string>, skippedMultiPart: number, adJunkGroupCount: number } {
  const hasExclusions = Boolean((options?.excludedFids?.size ?? 0) > 0 || (options?.excludedCids?.size ?? 0) > 0)
  const resolvedGroups = (options?.preferNewest || hasExclusions || hasDedupePolicyOverrides(options))
    ? applyDedupeKeepStrategy(groups, options)
    : groups
  const fids = new Set<string>()
  let skippedMultiPart = 0
  let adJunkGroupCount = 0

  for (const group of resolvedGroups) {
    if (group.allAdJunk || isExplicitAdDuplicateGroup(group, options)) {
      for (const file of group.files) {
        if (!resolveFileDedupeStatus(file, options).protected)
          fids.add(file.fid)
      }
      adJunkGroupCount += 1
      continue
    }

    if (!group.suspectedMultiPart || group.kind === 'sha1' || hasUniformSha1(group.files)) {
      for (const file of group.files) {
        if (!file.recommendedKeep && !resolveFileDedupeStatus(file, options).protected)
          fids.add(file.fid)
      }
      continue
    }

    const seenSha1 = new Set<string>()
    let selectedInGroup = false
    for (const file of group.files) {
      const sha1 = file.sha1?.trim().toLowerCase()
      if (!sha1)
        continue
      if (seenSha1.has(sha1)) {
        if (!resolveFileDedupeStatus(file, options).protected) {
          fids.add(file.fid)
          selectedInGroup = true
        }
      }
      else {
        seenSha1.add(sha1)
      }
    }

    if (!selectedInGroup)
      skippedMultiPart += 1
  }

  return { fids, skippedMultiPart, adJunkGroupCount }
}

/**
 * 从现有重复组中移除已删除的 fid，保留仍剩余 >= 2 个文件的重复组并重算统计信息
 */
export function pruneDuplicateGroupsByFids(
  groups: readonly DuplicateGroup[],
  fidSet: ReadonlySet<string>,
): DuplicateGroup[] {
  if (groups.length === 0 || fidSet.size === 0)
    return [...groups]

  const nextGroups: DuplicateGroup[] = []
  for (const group of groups) {
    const remaining = group.files.filter(file => !fidSet.has(file.fid))
    if (remaining.length < 2)
      continue
    if (remaining.length === group.files.length) {
      nextGroups.push(group)
      continue
    }

    const allAdJunk = isExplicitAdDuplicateGroup({ kind: group.kind, files: remaining })
    const files = remaining.map((file, idx) => ({
      ...file,
      recommendedKeep: allAdJunk ? false : idx === 0,
    }))
    const totalSize = files.reduce((sum, f) => sum + f.size, 0)
    const keptSize = allAdJunk ? 0 : (files[0]?.size ?? 0)
    const nextMediaKey = group.kind === 'edition' ? (files[0]?.mediaKey ?? group.mediaKey) : group.mediaKey

    nextGroups.push({
      ...group,
      ...(nextMediaKey ? { mediaKey: nextMediaKey } : {}),
      files,
      totalSize,
      reclaimableSize: Math.max(0, totalSize - keptSize),
      suspectedMultiPart: group.kind === 'sha1' || group.id.startsWith('tv-ep:') || hasUniformSha1(files)
        ? false
        : isSuspectedMultiPartGroup(files.map(f => f.name)),
      allAdJunk: allAdJunk || undefined,
    })
  }
  return nextGroups
}
