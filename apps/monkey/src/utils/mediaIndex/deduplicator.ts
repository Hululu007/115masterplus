import type { DuplicateFileCandidate, DuplicateGroup, DuplicateKind } from './duplicateScoring'
import type { ManualMultiPartMap } from './multiPartStore'
import type { IndexedVideo, LibraryEntry } from './types'
import type { MarkerDoc } from '@/utils/markers/types'
import { normalizeAvNumber } from '@/utils/jav/avNumber'
import { isEpisodicSeriesFilename, parseCinemaTitle } from './cinemaTitleParser'
import {
  compareCandidates,
  countDocMarkers,
  hasUniformSha1,
  isExplicitAdDuplicateGroup,
  isSameFolderEpisodeGroup,
  isSuspectedMultiPartGroup,
  normalizeStem,
  resolveEditionWorkKey,
  resolveFallbackMediaKey,
  scoreFileForKeep,
} from './duplicateScoring'
import { isExactConfirmedMultiPartFiles } from './multiPartStore'

export {
  applyDedupeKeepStrategy,
  type DedupeKeepOptions,
  type DuplicateFileCandidate,
  type DuplicateGroup,
  type DuplicateKind,
  hasUniformSha1,
  isExplicitAdDuplicateGroup,
  isSameFolderEpisodeGroup,
  isSuspectedMultiPartGroup,
  pruneDuplicateGroupsByFids,
  resolveEditionWorkKey,
  scoreEntryFilesForDedupe,
  scoreFileForKeep,
  selectSmartRedundantFids,
} from './duplicateScoring'

export {
  dedupeEntryDisplayTags,
  detectEntryUncensoredKind,
  detectFileUncensoredKind,
  getUncensoredBadgeMeta,
  isLadaFileName,
  isLtxFileName,
  normalizeDisplayTagKey,
  type UncensoredBadgeMeta,
} from './uncensoredDetector'

const SIMILAR_MIN_SIZE_BYTES = 50 * 1024 * 1024
const SIMILAR_MIN_DURATION_SEC = 60

function buildGroup(
  id: string,
  kind: DuplicateKind,
  title: string,
  key: string,
  items: IndexedVideo[],
  fidToMediaKey: Map<string, string>,
  markerDocs?: Record<string, MarkerDoc>,
  mediaKey?: string,
  forceNotMultiPart = false,
): DuplicateGroup {
  const scored = items
    .map((video): DuplicateFileCandidate => {
      const markerCount = countDocMarkers(markerDocs?.[video.pickCode])
      const result = scoreFileForKeep(video, markerCount)
      return {
        ...video,
        mediaKey: fidToMediaKey.get(video.fid) ?? resolveFallbackMediaKey(video),
        keepScore: result.score,
        keepReasons: result.reasons,
        recommendedKeep: false,
        markerCount,
      }
    })
    .sort(compareCandidates)

  const allAdJunk = isExplicitAdDuplicateGroup({ kind, files: scored })
  const files = scored.map((item, idx) => ({
    ...item,
    recommendedKeep: allAdJunk ? false : idx === 0,
  }))

  const totalSize = files.reduce((sum, f) => sum + f.size, 0)
  const keptSize = allAdJunk ? 0 : (files[0]?.size ?? 0)

  return {
    id,
    kind,
    title,
    key,
    ...(mediaKey ? { mediaKey } : {}),
    files,
    totalSize,
    reclaimableSize: Math.max(0, totalSize - keptSize),
    suspectedMultiPart: forceNotMultiPart || kind === 'sha1' || hasUniformSha1(files)
      ? false
      : isSuspectedMultiPartGroup(files.map(f => f.name)),
    ...(allAdJunk ? { allAdJunk: true } : {}),
  }
}

function signatureOf(items: IndexedVideo[]): string {
  return items.map(v => v.fid).sort().join('|')
}

function groupByKey(videos: IndexedVideo[], keyOf: (video: IndexedVideo) => string | null): Map<string, IndexedVideo[]> {
  const map = new Map<string, IndexedVideo[]>()
  for (const video of videos) {
    const key = keyOf(video)
    if (!key)
      continue
    const list = map.get(key)
    if (list)
      list.push(video)
    else
      map.set(key, [video])
  }
  return map
}

const GENERIC_SIMILAR_STEMS = new Set([
  'video',
  'movie',
  'film',
  'clip',
  'sample',
  '正片',
  '视频',
  '电影',
  '预告',
])

const GENERIC_NUMBERED_STEM_RE = /^(?:video|movie|film|clip|sample|vid|mov|part|ep|episode|track|file|cam|rec|dsc|img|pxl|mvi|mts|vts|正片|视频|电影|预告|片段|合集)\d*$/i

function isGenericSimilarStem(stem: string): boolean {
  return GENERIC_SIMILAR_STEMS.has(stem) || GENERIC_NUMBERED_STEM_RE.test(stem)
}

function isDurationCompatibleForSimilar(a: IndexedVideo, b: IndexedVideo): boolean {
  if (a.duration <= 0 || b.duration <= 0)
    return a.size === b.size
  const diff = Math.abs(a.duration - b.duration)
  const tolerance = Math.max(15, Math.min(a.duration, b.duration) * 0.05)
  return diff <= tolerance
}

function isStemMatchCompatible(a: IndexedVideo, b: IndexedVideo): boolean {
  // 不同父级目录且文件大小不一致的同名/类似名视频不视为重复
  if (a.cid !== b.cid && a.size !== b.size)
    return false
  return isDurationCompatibleForSimilar(a, b)
}

/** 识别同番号/同键桶是否为站点前缀碰撞导致的误判组（>=4 个不同时长与不同标题的视频） */
function isLikelyFalsePositiveAvGroup(items: IndexedVideo[]): boolean {
  if (items.length < 4)
    return false
  if (isSuspectedMultiPartGroup(items.map(v => v.name)))
    return false

  const durations = items
    .map(v => v.duration)
    .filter(d => d >= 300)
    .sort((a, b) => a - b)

  if (durations.length < 4)
    return false

  let clusterCount = 1
  let clusterAnchor = durations[0]
  for (let i = 1; i < durations.length; i += 1) {
    const dur = durations[i]
    if (dur - clusterAnchor > Math.max(180, clusterAnchor * 0.12)) {
      clusterCount += 1
      clusterAnchor = dur
    }
  }

  if (clusterCount < 4)
    return false

  const distinctStems = new Set(
    items
      .map(v => normalizeStem(v.name))
      .filter(stem => stem.length > 0),
  )

  return distinctStems.size >= 4
}

function collectSimilarBuckets(unnumbered: IndexedVideo[]): IndexedVideo[][] {
  if (unnumbered.length < 2)
    return []

  const parent = unnumbered.map((_, idx) => idx)
  const find = (x: number): number => {
    let root = x
    while (parent[root] !== root)
      root = parent[root]
    let cur = x
    while (cur !== root) {
      const next = parent[cur]
      parent[cur] = root
      cur = next
    }
    return root
  }
  const union = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb)
      parent[rb] = ra
  }

  const byStem = new Map<string, number[]>()
  const bySizeDur = new Map<string, number>()

  unnumbered.forEach((video, idx) => {
    const stem = normalizeStem(video.name)
    if (stem.length >= 4 && !isGenericSimilarStem(stem)) {
      const prevList = byStem.get(stem)
      if (prevList) {
        for (const prev of prevList) {
          if (isStemMatchCompatible(unnumbered[prev], video))
            union(prev, idx)
        }
        prevList.push(idx)
      }
      else {
        byStem.set(stem, [idx])
      }
    }

    if (video.size >= SIMILAR_MIN_SIZE_BYTES && video.duration >= SIMILAR_MIN_DURATION_SEC) {
      const sdKey = `${video.size}:${Math.round(video.duration)}`
      const prev = bySizeDur.get(sdKey)
      if (prev !== undefined)
        union(prev, idx)
      else
        bySizeDur.set(sdKey, idx)
    }
  })

  const buckets = new Map<number, IndexedVideo[]>()
  unnumbered.forEach((video, idx) => {
    const root = find(idx)
    const list = buckets.get(root)
    if (list)
      list.push(video)
    else
      buckets.set(root, [video])
  })

  return Array.from(buckets.values()).filter(list => list.length >= 2)
}

async function collectSimilarBucketsAsync(
  unnumbered: IndexedVideo[],
  chunkSize: number,
  signal?: AbortSignal,
): Promise<IndexedVideo[][]> {
  if (unnumbered.length < 2)
    return []

  const parent = unnumbered.map((_, idx) => idx)
  const find = (x: number): number => {
    let root = x
    while (parent[root] !== root)
      root = parent[root]
    let cur = x
    while (cur !== root) {
      const next = parent[cur]
      parent[cur] = root
      cur = next
    }
    return root
  }
  const union = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb)
      parent[rb] = ra
  }

  const byStem = new Map<string, number[]>()
  const bySizeDur = new Map<string, number>()

  for (let idx = 0; idx < unnumbered.length; idx += 1) {
    const video = unnumbered[idx]
    const stem = normalizeStem(video.name)
    if (stem.length >= 4 && !isGenericSimilarStem(stem)) {
      const prevList = byStem.get(stem)
      if (prevList) {
        for (const prev of prevList) {
          if (isStemMatchCompatible(unnumbered[prev], video))
            union(prev, idx)
        }
        prevList.push(idx)
      }
      else {
        byStem.set(stem, [idx])
      }
    }

    if (video.size >= SIMILAR_MIN_SIZE_BYTES && video.duration >= SIMILAR_MIN_DURATION_SEC) {
      const sdKey = `${video.size}:${Math.round(video.duration)}`
      const prev = bySizeDur.get(sdKey)
      if (prev !== undefined)
        union(prev, idx)
      else
        bySizeDur.set(sdKey, idx)
    }

    if ((idx + 1) % chunkSize === 0) {
      await yieldMainThread()
      throwIfAborted(signal)
    }
  }

  const buckets = new Map<number, IndexedVideo[]>()
  for (let idx = 0; idx < unnumbered.length; idx += 1) {
    const video = unnumbered[idx]
    const root = find(idx)
    const list = buckets.get(root)
    if (list)
      list.push(video)
    else
      buckets.set(root, [video])

    if ((idx + 1) % chunkSize === 0) {
      await yieldMainThread()
      throwIfAborted(signal)
    }
  }

  return Array.from(buckets.values()).filter(list => list.length >= 2)
}

function stripSectionPrefix(mediaKey: string): string {
  return mediaKey.startsWith('sec:')
    ? mediaKey.slice(mediaKey.indexOf(':', 4) + 1)
    : mediaKey
}

function resolveAvDuplicateKey(
  video: IndexedVideo,
  fidToMediaKey: ReadonlyMap<string, string>,
  manualNotMultiPartSet?: ReadonlySet<string>,
): string | null {
  const entryKey = fidToMediaKey.get(video.fid)
  if (entryKey && manualNotMultiPartSet?.has(entryKey))
    return entryKey
  if (isEpisodicSeriesFilename(video.name))
    return null
  if (entryKey) {
    const unprefixed = stripSectionPrefix(entryKey)
    if (
      unprefixed.startsWith('file:')
      || unprefixed.startsWith('collection:')
      || unprefixed.startsWith('tv:')
      || unprefixed.startsWith('movie:')
    ) {
      return null
    }
    return entryKey
  }
  if (video.avNumber) {
    const normalized = normalizeAvNumber(video.avNumber)
    return normalized ? `jav:${normalized}` : `jav:${video.avNumber.trim().toUpperCase()}`
  }
  return null
}

function resolveTvEpisodeDuplicateInfo(video: IndexedVideo): { key: string, title: string } | null {
  if (!isEpisodicSeriesFilename(video.name))
    return null
  const parsed = parseCinemaTitle(video.name)
  if (!parsed.normalizedKey || parsed.episode === undefined)
    return null
  const season = parsed.season ?? 0
  const episode = parsed.episode
  const epTag = `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`
  return {
    key: `tv-ep:${parsed.normalizedKey}:${epTag}`,
    title: `${parsed.title} ${epTag}`,
  }
}

/**
 * 分析网盘视频索引中的重复组：
 * 1. sha1 完全相同
 * 2. 同番号 / 同 mediaKey（与 sha1 组完全重合的跳过，排除剧集分集文件）
 * 3. 同剧集同季同集重复 / 无番号视频的相似文件名或同体积同长视频
 */
function isConfirmedManualMultiPartGroup(
  list: ReadonlyArray<Pick<IndexedVideo, 'fid' | 'sha1'>>,
  mediaKey: string | undefined,
  manualMultiPartMap?: ManualMultiPartMap,
): boolean {
  if (!manualMultiPartMap)
    return false
  if (mediaKey && isExactConfirmedMultiPartFiles(list, manualMultiPartMap[mediaKey]))
    return true
  return Object.values(manualMultiPartMap).some(fids => isExactConfirmedMultiPartFiles(list, fids))
}

function isConfirmedManualMultiPartByFidMap(
  list: ReadonlyArray<Pick<IndexedVideo, 'fid' | 'sha1'>>,
  fidToMediaKey: ReadonlyMap<string, string>,
  manualMultiPartMap?: ManualMultiPartMap,
): boolean {
  if (!manualMultiPartMap || list.length < 2)
    return false
  const mediaKey = fidToMediaKey.get(list[0]!.fid)
  if (mediaKey && list.every(item => fidToMediaKey.get(item.fid) === mediaKey)) {
    if (isExactConfirmedMultiPartFiles(list, manualMultiPartMap[mediaKey]))
      return true
  }
  return Object.values(manualMultiPartMap).some(fids => isExactConfirmedMultiPartFiles(list, fids))
}

function isGroupForcedNotMultiPart(
  list: ReadonlyArray<Pick<IndexedVideo, 'fid'>>,
  fidToMediaKey: ReadonlyMap<string, string>,
  manualNotMultiPartSet: ReadonlySet<string>,
): boolean {
  if (manualNotMultiPartSet.size === 0)
    return false
  return list.some((item) => {
    const key = fidToMediaKey.get(item.fid)
    return Boolean(key && manualNotMultiPartSet.has(key))
  })
}

export function analyzeDuplicateGroups(
  videos: IndexedVideo[],
  entries: LibraryEntry[],
  markerDocs?: Record<string, MarkerDoc>,
  options?: { manualMultiPartMap?: ManualMultiPartMap, manualNotMultiPartKeys?: ReadonlyArray<string> },
): DuplicateGroup[] {
  const manualNotMultiPartSet = new Set(options?.manualNotMultiPartKeys ?? [])
  const fidToMediaKey = new Map<string, string>()
  const mediaKeyToTitle = new Map<string, string>()

  for (const entry of entries) {
    if (entry.meta?.title)
      mediaKeyToTitle.set(entry.mediaKey, entry.meta.title)
    else if (entry.externalId)
      mediaKeyToTitle.set(entry.mediaKey, entry.externalId)

    for (const file of entry.files)
      fidToMediaKey.set(file.fid, entry.mediaKey)
  }

  const sha1Buckets = groupByKey(videos, (video) => {
    const sha1 = video.sha1?.trim().toLowerCase()
    return sha1 || null
  })

  const sha1Groups = Array.from(sha1Buckets.entries())
    .filter(([, list]) => list.length >= 2)
    .map(([sha1, list]) => {
      const mediaKey = fidToMediaKey.get(list[0].fid) ?? resolveFallbackMediaKey(list[0])
      const title = mediaKeyToTitle.get(mediaKey) ?? list[0].avNumber ?? list[0].name
      return buildGroup(`sha1:${sha1}`, 'sha1', title, sha1, list, fidToMediaKey, markerDocs, mediaKey)
    })

  const sha1Signatures = new Set(sha1Groups.map(g => signatureOf(g.files)))

  const avBuckets = groupByKey(videos, video => resolveAvDuplicateKey(video, fidToMediaKey, manualNotMultiPartSet))

  const avGroups = Array.from(avBuckets.entries())
    .filter(([mediaKey, list]) => {
      const forcedNotMultiPart = manualNotMultiPartSet.has(mediaKey)
      return (
        list.length >= 2
        && !sha1Signatures.has(signatureOf(list))
        && (forcedNotMultiPart || !isLikelyFalsePositiveAvGroup(list))
        && (forcedNotMultiPart || !isSameFolderEpisodeGroup(list))
        && !isConfirmedManualMultiPartGroup(list, mediaKey, options?.manualMultiPartMap)
      )
    })
    .map(([mediaKey, list]) => {
      const title = mediaKeyToTitle.get(mediaKey) ?? list[0].avNumber ?? list[0].name
      return buildGroup(
        `av:${mediaKey}`,
        'avNumber',
        title,
        mediaKey,
        list,
        fidToMediaKey,
        markerDocs,
        mediaKey,
        manualNotMultiPartSet.has(mediaKey),
      )
    })

  const editionBuckets = groupByKey(videos, (video) => {
    if (isEpisodicSeriesFilename(video.name))
      return null
    const resolved = resolveEditionWorkKey(video.avNumber)
    return resolved?.workKey ?? null
  })

  const editionGroups = Array.from(editionBuckets.entries())
    .filter(([, list]) => {
      const forcedNotMultiPart = isGroupForcedNotMultiPart(list, fidToMediaKey, manualNotMultiPartSet)
      if (
        list.length < 2
        || sha1Signatures.has(signatureOf(list))
        || (!forcedNotMultiPart && isSameFolderEpisodeGroup(list))
        || isConfirmedManualMultiPartByFidMap(list, fidToMediaKey, options?.manualMultiPartMap)
      ) {
        return false
      }
      const distinctMediaKeys = new Set(
        list.map(v => fidToMediaKey.get(v.fid) ?? resolveFallbackMediaKey(v)),
      )
      return distinctMediaKeys.size >= 2
    })
    .map(([workKey, list]) => {
      const group = buildGroup(`edition:${workKey}`, 'edition', workKey, workKey, list, fidToMediaKey, markerDocs)
      const primaryMediaKey = group.files[0]?.mediaKey
      const title = (primaryMediaKey ? mediaKeyToTitle.get(primaryMediaKey) : undefined)
        ?? group.files[0]?.avNumber
        ?? workKey
      return {
        ...group,
        ...(primaryMediaKey ? { mediaKey: primaryMediaKey } : {}),
        title,
      }
    })

  const tvEpisodeBuckets = new Map<string, { title: string, items: IndexedVideo[] }>()
  for (const video of videos) {
    const tvInfo = resolveTvEpisodeDuplicateInfo(video)
    if (!tvInfo)
      continue
    const bucket = tvEpisodeBuckets.get(tvInfo.key)
    if (bucket)
      bucket.items.push(video)
    else
      tvEpisodeBuckets.set(tvInfo.key, { title: tvInfo.title, items: [video] })
  }

  const tvEpisodeGroups = Array.from(tvEpisodeBuckets.entries())
    .filter(([, bucket]) => bucket.items.length >= 2 && !sha1Signatures.has(signatureOf(bucket.items)))
    .map(([key, bucket]) => ({
      ...buildGroup(`tv-ep:${key}`, 'similar', bucket.title, key, bucket.items, fidToMediaKey, markerDocs),
      suspectedMultiPart: false,
    }))

  const unnumbered = videos.filter((video) => {
    if (isEpisodicSeriesFilename(video.name))
      return false
    if (video.avNumber)
      return false
    const entryKey = fidToMediaKey.get(video.fid)
    return !entryKey || stripSectionPrefix(entryKey).startsWith('file:')
  })

  const similarGroups = collectSimilarBuckets(unnumbered)
    .filter((list) => {
      const forcedNotMultiPart = isGroupForcedNotMultiPart(list, fidToMediaKey, manualNotMultiPartSet)
      return (
        !sha1Signatures.has(signatureOf(list))
        && (forcedNotMultiPart || !isSameFolderEpisodeGroup(list))
        && !isConfirmedManualMultiPartByFidMap(list, fidToMediaKey, options?.manualMultiPartMap)
      )
    })
    .map((list) => {
      const stem = normalizeStem(list[0].name)
      const key = stem.length >= 2 ? stem : `${list[0].size}:${Math.round(list[0].duration)}`
      return buildGroup(
        `similar:${list[0].fid}`,
        'similar',
        list[0].name,
        key,
        list,
        fidToMediaKey,
        markerDocs,
        undefined,
        isGroupForcedNotMultiPart(list, fidToMediaKey, manualNotMultiPartSet),
      )
    })

  return [...sha1Groups, ...avGroups, ...editionGroups, ...tvEpisodeGroups, ...similarGroups].sort(
    (a, b) => b.reclaimableSize - a.reclaimableSize || b.totalSize - a.totalSize || a.id.localeCompare(b.id),
  )
}

function yieldMainThread(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0))
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted)
    throw signal.reason ?? new DOMException('重复检测已取消', 'AbortError')
}

/**
 * 分片异步分析重复视频组：每处理 chunkSize 条记录主动让出主线程，避免万级库卡顿 UI
 */
export async function analyzeDuplicateGroupsAsync(
  videos: IndexedVideo[],
  entries: LibraryEntry[],
  markerDocs?: Record<string, MarkerDoc>,
  options: { chunkSize?: number, signal?: AbortSignal, manualMultiPartMap?: ManualMultiPartMap, manualNotMultiPartKeys?: ReadonlyArray<string> } = {},
): Promise<DuplicateGroup[]> {
  const chunkSize = Math.max(50, options.chunkSize ?? 400)
  const signal = options.signal
  const manualNotMultiPartSet = new Set(options.manualNotMultiPartKeys ?? [])
  throwIfAborted(signal)

  const fidToMediaKey = new Map<string, string>()
  const mediaKeyToTitle = new Map<string, string>()

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]
    if (entry.meta?.title)
      mediaKeyToTitle.set(entry.mediaKey, entry.meta.title)
    else if (entry.externalId)
      mediaKeyToTitle.set(entry.mediaKey, entry.externalId)

    for (const file of entry.files)
      fidToMediaKey.set(file.fid, entry.mediaKey)

    if ((i + 1) % chunkSize === 0) {
      await yieldMainThread()
      throwIfAborted(signal)
    }
  }

  const sha1Buckets = new Map<string, IndexedVideo[]>()
  const avBuckets = new Map<string, IndexedVideo[]>()
  const editionBuckets = new Map<string, IndexedVideo[]>()
  const tvEpisodeBuckets = new Map<string, { title: string, items: IndexedVideo[] }>()
  const unnumbered: IndexedVideo[] = []

  for (let i = 0; i < videos.length; i += 1) {
    const video = videos[i]
    const sha1 = video.sha1?.trim().toLowerCase()
    if (sha1) {
      const list = sha1Buckets.get(sha1)
      if (list)
        list.push(video)
      else
        sha1Buckets.set(sha1, [video])
    }

    const tvInfo = resolveTvEpisodeDuplicateInfo(video)
    if (tvInfo) {
      const bucket = tvEpisodeBuckets.get(tvInfo.key)
      if (bucket)
        bucket.items.push(video)
      else
        tvEpisodeBuckets.set(tvInfo.key, { title: tvInfo.title, items: [video] })
    }

    const avKey = resolveAvDuplicateKey(video, fidToMediaKey, manualNotMultiPartSet)
    if (avKey) {
      const list = avBuckets.get(avKey)
      if (list)
        list.push(video)
      else
        avBuckets.set(avKey, [video])

      const editionResolved = resolveEditionWorkKey(video.avNumber)
      if (editionResolved) {
        const edList = editionBuckets.get(editionResolved.workKey)
        if (edList)
          edList.push(video)
        else
          editionBuckets.set(editionResolved.workKey, [video])
      }
    }
    else if (!isEpisodicSeriesFilename(video.name) && !video.avNumber) {
      unnumbered.push(video)
    }

    if ((i + 1) % chunkSize === 0) {
      await yieldMainThread()
      throwIfAborted(signal)
    }
  }

  const groups: DuplicateGroup[] = []
  const sha1Signatures = new Set<string>()
  let builtCount = 0

  for (const [sha1, list] of sha1Buckets.entries()) {
    if (list.length < 2)
      continue
    sha1Signatures.add(signatureOf(list))
    const mediaKey = fidToMediaKey.get(list[0].fid) ?? resolveFallbackMediaKey(list[0])
    const title = mediaKeyToTitle.get(mediaKey) ?? list[0].avNumber ?? list[0].name
    groups.push(buildGroup(`sha1:${sha1}`, 'sha1', title, sha1, list, fidToMediaKey, markerDocs, mediaKey))
    builtCount += 1
    if (builtCount % chunkSize === 0) {
      await yieldMainThread()
      throwIfAborted(signal)
    }
  }

  for (const [mediaKey, list] of avBuckets.entries()) {
    const forcedNotMultiPart = manualNotMultiPartSet.has(mediaKey)
    if (
      list.length < 2
      || sha1Signatures.has(signatureOf(list))
      || (!forcedNotMultiPart && isLikelyFalsePositiveAvGroup(list))
      || (!forcedNotMultiPart && isSameFolderEpisodeGroup(list))
      || isConfirmedManualMultiPartGroup(list, mediaKey, options?.manualMultiPartMap)
    ) {
      continue
    }
    const title = mediaKeyToTitle.get(mediaKey) ?? list[0].avNumber ?? list[0].name
    groups.push(buildGroup(
      `av:${mediaKey}`,
      'avNumber',
      title,
      mediaKey,
      list,
      fidToMediaKey,
      markerDocs,
      mediaKey,
      forcedNotMultiPart,
    ))
    builtCount += 1
    if (builtCount % chunkSize === 0) {
      await yieldMainThread()
      throwIfAborted(signal)
    }
  }

  for (const [workKey, list] of editionBuckets.entries()) {
    const forcedNotMultiPart = isGroupForcedNotMultiPart(list, fidToMediaKey, manualNotMultiPartSet)
    if (
      list.length < 2
      || sha1Signatures.has(signatureOf(list))
      || (!forcedNotMultiPart && isSameFolderEpisodeGroup(list))
      || isConfirmedManualMultiPartByFidMap(list, fidToMediaKey, options?.manualMultiPartMap)
    ) {
      continue
    }
    const distinctMediaKeys = new Set(
      list.map(v => fidToMediaKey.get(v.fid) ?? resolveFallbackMediaKey(v)),
    )
    if (distinctMediaKeys.size < 2)
      continue
    const group = buildGroup(`edition:${workKey}`, 'edition', workKey, workKey, list, fidToMediaKey, markerDocs)
    const primaryMediaKey = group.files[0]?.mediaKey
    const title = (primaryMediaKey ? mediaKeyToTitle.get(primaryMediaKey) : undefined)
      ?? group.files[0]?.avNumber
      ?? workKey
    groups.push({
      ...group,
      ...(primaryMediaKey ? { mediaKey: primaryMediaKey } : {}),
      title,
    })
    builtCount += 1
    if (builtCount % chunkSize === 0) {
      await yieldMainThread()
      throwIfAborted(signal)
    }
  }

  for (const [key, bucket] of tvEpisodeBuckets.entries()) {
    if (bucket.items.length < 2 || sha1Signatures.has(signatureOf(bucket.items)))
      continue
    groups.push({
      ...buildGroup(`tv-ep:${key}`, 'similar', bucket.title, key, bucket.items, fidToMediaKey, markerDocs),
      suspectedMultiPart: false,
    })
    builtCount += 1
    if (builtCount % chunkSize === 0) {
      await yieldMainThread()
      throwIfAborted(signal)
    }
  }

  const similarBuckets = await collectSimilarBucketsAsync(unnumbered, chunkSize, signal)
  for (const list of similarBuckets) {
    const forcedNotMultiPart = isGroupForcedNotMultiPart(list, fidToMediaKey, manualNotMultiPartSet)
    if (
      sha1Signatures.has(signatureOf(list))
      || (!forcedNotMultiPart && isSameFolderEpisodeGroup(list))
      || isConfirmedManualMultiPartByFidMap(list, fidToMediaKey, options?.manualMultiPartMap)
    ) {
      continue
    }
    const stem = normalizeStem(list[0].name)
    const key = stem.length >= 2 ? stem : `${list[0].size}:${Math.round(list[0].duration)}`
    groups.push(buildGroup(
      `similar:${list[0].fid}`,
      'similar',
      list[0].name,
      key,
      list,
      fidToMediaKey,
      markerDocs,
      undefined,
      forcedNotMultiPart,
    ))
    builtCount += 1
    if (builtCount % chunkSize === 0) {
      await yieldMainThread()
      throwIfAborted(signal)
    }
  }

  return groups.sort(
    (a, b) => b.reclaimableSize - a.reclaimableSize || b.totalSize - a.totalSize || a.id.localeCompare(b.id),
  )
}
