import type { FolderLabelsMap, FolderMetaRule, FolderRulesMap } from './folderMeta'
import type {
  CollectionCustomMeta,
  IndexedVideo,
  IndexedVideoLabel,
  LibraryEntry,
  LibraryFileItem,
  ManualCollection,
  MediaActor,
  MediaCoverCandidate,
  UnifiedMediaMeta,
} from './types'
import type { MarkerDoc } from '@/utils/markers/types'
import { getAvNumber } from '@/utils/getNumber'
import { normalizeAvNumber } from '@/utils/jav/avNumber'
import { isEpisodicSeriesFilename, parseCinemaTitle } from './cinemaTitleParser'
import { resolveEffectiveFolderRule, resolveInheritedFolderLabels } from './folderMeta'
import { normalizeManualAvNumber } from './manualMatchStore'
import { PROTECTED_FOLDER_NAMES } from './protectedFolders'
import { detectEntryUncensoredKind, isLtxFileName } from './uncensoredDetector'

export interface FolderPathLookupEntry {
  name: string
  fullPath?: string
  ancestorCids?: string[]
}

export interface AggregateLibraryOptions {
  /** 用户配置的扫描根目录 CID，避免将整颗扫描根文件夹聚合为单一合集 */
  excludedRootCids?: ReadonlySet<string>
  /** 用户手动拆分为独立视频的目录 CID */
  ungroupedCids?: ReadonlySet<string>
  /** 用户自定义的合集元数据（按 cid 索引） */
  customCollections?: Readonly<Record<string, CollectionCustomMeta>>
  /** 用户手动指定的番号绑定映射（mediaKey -> avNumber） */
  manualAvBindings?: Readonly<Record<string, string>>
  /** 用户手动多选合并的合集列表 */
  manualCollections?: readonly ManualCollection[]
  /** 目录名称反查函数（优先从本地目录路径缓存读取） */
  folderNameLookup?: (cid: string) => string | undefined
  /** 目录完整路径与祖先 CID 反查函数（用于跳过嵌套的通用「视频」子目录向上归拢合集） */
  folderPathLookup?: (cid: string) => FolderPathLookupEntry | undefined
  /** 115 文件夹标签映射（cid -> 标签列表），用于子视频向下继承 */
  folderLabels?: Readonly<FolderLabelsMap>
  /** 115 文件夹规则映射（cid -> 目录规则） */
  folderRules?: Readonly<FolderRulesMap>
}

const GENERIC_NUMBERED_PREFIX_RE = /^(?:video|movie|film|clip|sample|vid|mov|part|ep|episode|track|file|cam|rec|dsc|img|pxl|mvi|mts|vts|正片|视频|电影|预告|片段|合集|未命名|新建文件夹)$/i
const GENERIC_MEDIA_SUBFOLDER_NAMES = new Set([
  '视频',
  'video',
  'videos',
  '正片',
  '影片',
  '录像',
  '短片',
  '小视频',
  'mp4',
  'mov',
  'clips',
  'media',
])
const CJK_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu

/**
 * 解析目录所属的合集锚点目录。
 * 当视频位于如 `《合集名》 / 视频 / 视频` 这类嵌套通用子目录下时，
 * 跳过连续的通用媒体子目录并安全向上归拢到外层合集宿主目录。
 */
function resolveCollectionAnchor(
  cid: string,
  options?: AggregateLibraryOptions,
): { cid: string, name: string } {
  const pathInfo = options?.folderPathLookup?.(cid)
  const fallbackName = pathInfo?.name?.trim() || options?.folderNameLookup?.(cid)?.trim() || ''
  const ancestorCids = pathInfo?.ancestorCids
  const fullPath = pathInfo?.fullPath
  if (!ancestorCids?.length || !fullPath)
    return { cid, name: fallbackName }

  const segments = fullPath.split(' / ').map(item => item.trim())
  if (segments.length !== ancestorCids.length)
    return { cid, name: fallbackName }

  let idx = segments.length - 1
  while (idx > 0) {
    const currentName = segments[idx]?.toLowerCase() ?? ''
    if (!GENERIC_MEDIA_SUBFOLDER_NAMES.has(currentName))
      break

    const parentCid = ancestorCids[idx - 1]?.trim() ?? ''
    const parentName = segments[idx - 1]?.trim() ?? ''
    const parentLower = parentName.toLowerCase()
    if (
      !parentCid
      || parentCid === '0'
      || options?.excludedRootCids?.has(parentCid)
      || (PROTECTED_FOLDER_NAMES.has(parentLower) && !GENERIC_MEDIA_SUBFOLDER_NAMES.has(parentLower))
    ) {
      break
    }

    idx -= 1
  }

  return {
    cid: ancestorCids[idx]?.trim() || cid,
    name: segments[idx]?.trim() || fallbackName,
  }
}

function countDocMarkers(doc?: MarkerDoc): number {
  if (!doc?.markers?.length)
    return 0
  return doc.markers.filter(marker => !marker.deleted).length
}

interface SeriesCollectionInfo {
  scopedKey: string
  title: string
  season: number
  episode: number
}

function resolveSeriesCollectionInfo(
  video: IndexedVideo,
  options?: AggregateLibraryOptions,
): SeriesCollectionInfo | null {
  if (video.libraryCategory === 'cinema' || video.customScrapeMode === 'cinema' || video.customScrapeMode === 'none')
    return null
  if (!isEpisodicSeriesFilename(video.name))
    return null

  const folderName = video.cid && video.cid !== '0' ? options?.folderNameLookup?.(video.cid) : undefined
  const parsed = parseCinemaTitle(video.name, folderName)
  if (parsed.mediaType !== 'tv' || !parsed.normalizedKey)
    return null

  const sectionPrefix = video.sectionId ? `sec:${video.sectionId}:` : ''
  return {
    scopedKey: `${sectionPrefix}collection:series:${parsed.normalizedKey}`,
    title: parsed.title,
    season: parsed.season ?? 0,
    episode: parsed.episode ?? 0,
  }
}

interface NumberedSeriesCandidate {
  prefix: string
  normPrefix: string
  episode: number
  year?: number
}

function extractNumberedSeriesCandidate(filename: string): NumberedSeriesCandidate | null {
  const parsed = parseCinemaTitle(filename)
  const match = parsed.title.match(/^(.+?)(\d{1,3})$/)
  if (!match)
    return null

  const episode = Number(match[2])
  if (!Number.isFinite(episode) || episode < 1 || episode > 999)
    return null

  const prefix = (match[1] ?? '').trim().replace(/[\s._-]+$/g, '')
  const normPrefix = prefix
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s._\-:：/\\|·・'’"“”!?！？,，。()（）[\]【】《》]+/g, '')

  if (!normPrefix || GENERIC_NUMBERED_PREFIX_RE.test(normPrefix))
    return null

  const cjkCount = (normPrefix.match(CJK_CHAR_RE) ?? []).length
  const asciiCount = (normPrefix.match(/[a-z0-9]/gi) ?? []).length
  if (cjkCount < 2 && asciiCount < 3)
    return null

  return {
    prefix,
    normPrefix,
    episode,
    year: parsed.year,
  }
}

function resolveSameFolderNumberedSeries(
  videos: IndexedVideo[],
  options: AggregateLibraryOptions | undefined,
  fidToManualCollection: ReadonlyMap<string, ManualCollection>,
): Map<string, SeriesCollectionInfo> {
  interface Bucket {
    isCinema: boolean
    sectionPrefix: string
    normPrefix: string
    title: string
    distinctEpisodes: Set<number>
    distinctYears: Set<number>
    items: Array<{ fid: string, episode: number }>
  }

  const buckets = new Map<string, Bucket>()

  for (const video of videos) {
    if (video.customScrapeMode === 'none' || video.customScrapeMode === 'folder_collection')
      continue
    if (fidToManualCollection.has(video.fid))
      continue

    const cid = video.cid?.trim()
    if (!cid || cid === '0' || options?.excludedRootCids?.has(cid) || options?.ungroupedCids?.has(cid))
      continue
    if (isEpisodicSeriesFilename(video.name))
      continue

    const isCinemaVideo = video.libraryCategory === 'cinema' || video.customScrapeMode === 'cinema'
    if (!isCinemaVideo) {
      const folderName = options?.folderNameLookup?.(cid)
      const resolvedAv = resolveVideoAvNumber(video, folderName)
      if (resolvedAv && normalizeAvNumber(resolvedAv))
        continue
    }

    const candidate = extractNumberedSeriesCandidate(video.name)
    if (!candidate)
      continue

    const sectionPrefix = video.sectionId ? `sec:${video.sectionId}:` : ''
    const scopeKey = `${sectionPrefix}${isCinemaVideo ? 'cinema' : 'default'}`
    const bucketKey = `${scopeKey}|${cid}|${candidate.normPrefix}`

    let bucket = buckets.get(bucketKey)
    if (!bucket) {
      bucket = {
        isCinema: isCinemaVideo,
        sectionPrefix,
        normPrefix: candidate.normPrefix,
        title: candidate.prefix,
        distinctEpisodes: new Set<number>(),
        distinctYears: new Set<number>(),
        items: [],
      }
      buckets.set(bucketKey, bucket)
    }
    bucket.distinctEpisodes.add(candidate.episode)
    if (candidate.year !== undefined)
      bucket.distinctYears.add(candidate.year)
    bucket.items.push({ fid: video.fid, episode: candidate.episode })
  }

  const result = new Map<string, SeriesCollectionInfo>()
  for (const bucket of buckets.values()) {
    if (bucket.distinctEpisodes.size < 2 || bucket.distinctYears.size > 1)
      continue

    const scopedKey = bucket.isCinema
      ? `${bucket.sectionPrefix}tv:${bucket.normPrefix}`
      : `${bucket.sectionPrefix}collection:series:${bucket.normPrefix}`

    for (const item of bucket.items) {
      result.set(item.fid, {
        scopedKey,
        title: bucket.title,
        season: 0,
        episode: item.episode,
      })
    }
  }

  return result
}

function resolveVideoAvNumber(video: IndexedVideo, folderName?: string): string | null {
  if (
    video.libraryCategory === 'cinema'
    || video.customScrapeMode === 'cinema'
    || video.customScrapeMode === 'none'
    || video.customScrapeMode === 'folder_collection'
  ) {
    return null
  }
  if (isEpisodicSeriesFilename(video.name))
    return null
  const existing = video.avNumber?.trim()
  if (existing)
    return existing
  const fromName = getAvNumber(video.name)
  if (fromName)
    return fromName
  const trimmedFolder = folderName?.trim()
  if (trimmedFolder && !PROTECTED_FOLDER_NAMES.has(trimmedFolder.toLowerCase()))
    return getAvNumber(trimmedFolder)
  return null
}

interface AutoCollectionResolution {
  collectionCids: Set<string>
  anchorByVideoCid: Map<string, { cid: string, name: string }>
  anchorNames: Map<string, string>
}

function resolveAutoCollectionCids(
  videos: IndexedVideo[],
  options?: AggregateLibraryOptions,
): AutoCollectionResolution {
  const stats = new Map<string, { total: number, hasAvNumber: boolean, hasFolderCollectionSection: boolean }>()
  const anchorByVideoCid = new Map<string, { cid: string, name: string }>()
  const anchorNames = new Map<string, string>()

  for (const video of videos) {
    if (video.libraryCategory === 'cinema' || video.customScrapeMode === 'none')
      continue
    if (video.sectionId && video.customScrapeMode !== 'folder_collection')
      continue
    const cid = video.cid?.trim()
    if (!cid || cid === '0')
      continue

    let anchor = anchorByVideoCid.get(cid)
    if (!anchor) {
      anchor = resolveCollectionAnchor(cid, options)
      anchorByVideoCid.set(cid, anchor)
      if (anchor.name)
        anchorNames.set(anchor.cid, anchor.name)
    }

    if (
      options?.excludedRootCids?.has(cid)
      || options?.ungroupedCids?.has(cid)
      || options?.excludedRootCids?.has(anchor.cid)
      || options?.ungroupedCids?.has(anchor.cid)
    ) {
      continue
    }

    const folderName = options?.folderNameLookup?.(cid)
    const resolvedAv = resolveVideoAvNumber(video, folderName)
    const hasAv = Boolean(resolvedAv && normalizeAvNumber(resolvedAv))
    const isSectionFolderCollection = video.customScrapeMode === 'folder_collection'
    const current = stats.get(anchor.cid)
    if (current) {
      current.total += 1
      if (hasAv && !isSectionFolderCollection)
        current.hasAvNumber = true
      if (isSectionFolderCollection)
        current.hasFolderCollectionSection = true
    }
    else {
      stats.set(anchor.cid, {
        total: 1,
        hasAvNumber: isSectionFolderCollection ? false : hasAv,
        hasFolderCollectionSection: isSectionFolderCollection,
      })
    }
  }

  const collectionCids = new Set<string>()
  stats.forEach((stat, anchorCid) => {
    if (stat.total < 2 || stat.hasAvNumber)
      return
    if (!stat.hasFolderCollectionSection) {
      const folderName = (anchorNames.get(anchorCid) ?? options?.folderNameLookup?.(anchorCid))?.trim().toLowerCase()
      if (folderName && PROTECTED_FOLDER_NAMES.has(folderName))
        return
    }
    collectionCids.add(anchorCid)
  })
  return { collectionCids, anchorByVideoCid, anchorNames }
}

function resolveMediaKey(
  video: IndexedVideo,
  collectionResolution: AutoCollectionResolution,
  seriesCounts: ReadonlyMap<string, number>,
  options?: AggregateLibraryOptions,
  fidToManualCollection?: ReadonlyMap<string, ManualCollection>,
  numberedSeriesByFid?: ReadonlyMap<string, SeriesCollectionInfo>,
  forcedCollectionCidByFid?: ReadonlyMap<string, string>,
): string {
  const { collectionCids, anchorByVideoCid } = collectionResolution
  const manualCollection = fidToManualCollection?.get(video.fid)
  if (manualCollection) {
    const mcSectionPrefix = manualCollection.sectionId
      ? `sec:${manualCollection.sectionId}:`
      : (video.sectionId ? `sec:${video.sectionId}:` : '')
    return `${mcSectionPrefix}collection:manual:${manualCollection.id}`
  }

  const sectionPrefix = video.sectionId ? `sec:${video.sectionId}:` : ''
  const forcedCid = forcedCollectionCidByFid?.get(video.fid)
  if (forcedCid)
    return `${sectionPrefix}collection:${forcedCid}`

  const folderName = video.cid && video.cid !== '0' ? options?.folderNameLookup?.(video.cid) : undefined
  const isEpisodic = isEpisodicSeriesFilename(video.name)
  const seriesInfo = isEpisodic ? resolveSeriesCollectionInfo(video, options) : null
  const numberedSeries = numberedSeriesByFid?.get(video.fid) ?? null
  const anchorCid = video.cid ? (anchorByVideoCid.get(video.cid)?.cid ?? video.cid) : ''

  if (video.sectionId) {
    if (video.customScrapeMode === 'folder_collection') {
      if (seriesInfo && (seriesCounts.get(seriesInfo.scopedKey) ?? 0) >= 2)
        return seriesInfo.scopedKey
      if (numberedSeries)
        return numberedSeries.scopedKey
      if (anchorCid && collectionCids.has(anchorCid))
        return `collection:${anchorCid}`
      return `${sectionPrefix}file:${video.fid}`
    }
    if (video.customScrapeMode === 'none')
      return `${sectionPrefix}file:${video.fid}`
    if (video.customScrapeMode === 'cinema') {
      if (numberedSeries)
        return numberedSeries.scopedKey
      const parsed = parseCinemaTitle(video.name, folderName)
      return parsed.mediaType === 'movie' && parsed.year
        ? `${sectionPrefix}movie:${parsed.normalizedKey}:${parsed.year}`
        : `${sectionPrefix}${parsed.mediaType}:${parsed.normalizedKey}`
    }
    if (seriesInfo && (seriesCounts.get(seriesInfo.scopedKey) ?? 0) >= 2)
      return seriesInfo.scopedKey
    if (numberedSeries)
      return numberedSeries.scopedKey
    const resolvedSectionAv = resolveVideoAvNumber(video, folderName)
    if (resolvedSectionAv) {
      const normalized = normalizeAvNumber(resolvedSectionAv)
      if (normalized)
        return `${sectionPrefix}jav:${normalized}`
    }
    return `${sectionPrefix}file:${video.fid}`
  }

  if (video.libraryCategory === 'cinema') {
    if (numberedSeries)
      return numberedSeries.scopedKey
    const parsed = parseCinemaTitle(video.name, folderName)
    return parsed.mediaType === 'movie' && parsed.year
      ? `movie:${parsed.normalizedKey}:${parsed.year}`
      : `${parsed.mediaType}:${parsed.normalizedKey}`
  }
  if (seriesInfo && (seriesCounts.get(seriesInfo.scopedKey) ?? 0) >= 2)
    return seriesInfo.scopedKey
  if (numberedSeries)
    return numberedSeries.scopedKey
  const resolvedAv = resolveVideoAvNumber(video, folderName)
  if (resolvedAv) {
    const normalized = normalizeAvNumber(resolvedAv)
    if (normalized)
      return `jav:${normalized}`
  }
  if (anchorCid && collectionCids.has(anchorCid))
    return `collection:${anchorCid}`
  return `file:${video.fid}`
}

function toLibraryFile(video: IndexedVideo): LibraryFileItem {
  return {
    fid: video.fid,
    cid: video.cid,
    pickCode: video.pickCode,
    ...(video.sha1 ? { sha1: video.sha1 } : {}),
    name: video.name,
    size: video.size,
    duration: video.duration,
    mtime: video.mtime,
    ...(video.starred ? { starred: true } : {}),
    ...(video.labels?.length ? { labels: video.labels } : {}),
  }
}

function collectDriveLabels(
  files: LibraryFileItem[],
  options?: AggregateLibraryOptions,
): IndexedVideoLabel[] {
  const labels: IndexedVideoLabel[] = []
  const seen = new Set<string>()
  const pushLabel = (label: IndexedVideoLabel) => {
    const key = label.id || label.name
    if (!key || seen.has(key))
      return
    seen.add(key)
    labels.push(label)
  }

  files.forEach((file) => {
    file.labels?.forEach(pushLabel)
    if (options?.folderLabels && file.cid && file.cid !== '0') {
      resolveInheritedFolderLabels(file.cid, options.folderLabels, options.folderPathLookup)
        .forEach(pushLabel)
    }
  })
  return labels
}

function buildCollectionMeta(
  collectionId: string,
  latestMtime: number,
  options?: AggregateLibraryOptions,
  fallbackTitle?: string,
): UnifiedMediaMeta {
  const custom = options?.customCollections?.[collectionId]
  const folderRule = !collectionId.startsWith('series:') ? options?.folderRules?.[collectionId] : undefined
  const folderName = !collectionId.startsWith('series:') ? options?.folderNameLookup?.(collectionId)?.trim() : undefined
  const title = custom?.title?.trim() || folderRule?.title?.trim() || fallbackTitle?.trim() || folderName || `合集 #${collectionId}`
  const overview = custom?.overview?.trim() || folderRule?.overview?.trim() || undefined
  const genres = custom?.genres ?? []
  const rawActors = custom?.actors?.length
    ? custom.actors
    : (folderRule?.actor ? [folderRule.actor] : [])
  const actors = rawActors.map(name => ({ name }))

  return {
    mediaKey: `collection:${collectionId}`,
    kind: 'collection',
    externalId: collectionId,
    title,
    ...(overview ? { overview } : {}),
    directors: [],
    actors,
    genres,
    source: 'collection',
    updatedAt: custom?.updatedAt ?? folderRule?.updatedAt ?? latestMtime,
  }
}

function resolveVideoOriginalMeta(
  video: IndexedVideo,
  metaMap: Map<string, UnifiedMediaMeta>,
  options?: AggregateLibraryOptions,
): UnifiedMediaMeta | null {
  const folderName = video.cid && video.cid !== '0' ? options?.folderNameLookup?.(video.cid) : undefined
  if (video.libraryCategory === 'cinema' || video.customScrapeMode === 'cinema') {
    const parsed = parseCinemaTitle(video.name, folderName)
    const cinemaKey = parsed.mediaType === 'movie' && parsed.year
      ? `movie:${parsed.normalizedKey}:${parsed.year}`
      : `${parsed.mediaType}:${parsed.normalizedKey}`
    const sectionPrefix = video.sectionId ? `sec:${video.sectionId}:` : ''
    return metaMap.get(`${sectionPrefix}${cinemaKey}`) ?? metaMap.get(cinemaKey) ?? null
  }
  const resolvedAv = resolveVideoAvNumber(video, folderName)
  if (resolvedAv) {
    const normalized = normalizeAvNumber(resolvedAv)
    if (normalized)
      return metaMap.get(`jav:${normalized}`) ?? null
  }
  return metaMap.get(`file:${video.fid}`) ?? null
}

function buildManualCollectionMeta(
  mc: ManualCollection,
  videos: IndexedVideo[],
  metaMap: Map<string, UnifiedMediaMeta>,
  latestMtime: number,
  options?: AggregateLibraryOptions,
): UnifiedMediaMeta {
  const memberMetas = videos
    .map(video => resolveVideoOriginalMeta(video, metaMap, options))
    .filter((meta): meta is UnifiedMediaMeta => Boolean(meta))

  const coverUrl = mc.coverUrl?.trim()
    || memberMetas.find(meta => Boolean(meta.coverUrl?.trim()))?.coverUrl?.trim()
    || undefined
  const coverReferer = mc.coverReferer?.trim()
    || memberMetas.find(meta => meta.coverUrl?.trim() === coverUrl)?.coverReferer
    || undefined

  const coverFallbacks: MediaCoverCandidate[] = []
  const seenCoverUrls = new Set<string>(coverUrl ? [coverUrl] : [])
  for (const meta of memberMetas) {
    if (meta.coverUrl && !seenCoverUrls.has(meta.coverUrl)) {
      seenCoverUrls.add(meta.coverUrl)
      coverFallbacks.push({
        url: meta.coverUrl,
        ...(meta.coverReferer ? { referer: meta.coverReferer } : {}),
      })
    }
  }

  let genres: string[] = []
  if (mc.genres && mc.genres.length > 0) {
    genres = [...mc.genres]
  }
  else {
    const seenGenres = new Set<string>()
    for (const meta of memberMetas) {
      for (const genre of meta.genres) {
        if (!genre || seenGenres.has(genre))
          continue
        seenGenres.add(genre)
        genres.push(genre)
      }
    }
  }

  let actors: MediaActor[] = []
  if (mc.actors && mc.actors.length > 0) {
    actors = mc.actors.map(name => ({ name }))
  }
  else {
    const seenActors = new Set<string>()
    for (const meta of memberMetas) {
      for (const actor of meta.actors) {
        const key = actor.name.trim()
        if (!key || seenActors.has(key))
          continue
        seenActors.add(key)
        actors.push(actor)
      }
    }
  }

  const latestMemberYear = memberMetas.reduce<number | undefined>(
    (max, meta) => (meta.year && (!max || meta.year > max) ? meta.year : max),
    undefined,
  )

  return {
    mediaKey: mc.sectionId ? `sec:${mc.sectionId}:collection:manual:${mc.id}` : `collection:manual:${mc.id}`,
    kind: 'collection',
    externalId: `manual:${mc.id}`,
    title: mc.title,
    ...(mc.overview?.trim() ? { overview: mc.overview.trim() } : {}),
    ...(coverUrl ? { coverUrl } : {}),
    ...(coverReferer ? { coverReferer } : {}),
    ...(coverFallbacks.length > 0 ? { coverFallbacks } : {}),
    ...(latestMemberYear ? { year: latestMemberYear } : {}),
    directors: [],
    actors,
    genres,
    source: 'collection',
    updatedAt: mc.updatedAt ?? latestMtime,
  }
}

/** 聚合网盘视频文件、统一元数据与本地打点计数 */
export function aggregateLibraryEntries(
  videos: IndexedVideo[],
  metaMap: Map<string, UnifiedMediaMeta>,
  markerDocs: Record<string, MarkerDoc>,
  options?: AggregateLibraryOptions,
): LibraryEntry[] {
  const manualCollectionById = new Map<string, ManualCollection>()
  const fidToManualCollection = new Map<string, ManualCollection>()
  const manualOrderByFid = new Map<string, number>()

  for (const mc of options?.manualCollections ?? []) {
    if (!mc?.id || !mc.title || !Array.isArray(mc.fids) || mc.fids.length === 0)
      continue
    manualCollectionById.set(mc.id, mc)
    mc.fids.forEach((fid, index) => {
      if (!fidToManualCollection.has(fid)) {
        fidToManualCollection.set(fid, mc)
        manualOrderByFid.set(fid, index)
      }
    })
  }

  const forcedCollectionCidByFid = new Map<string, string>()
  const effectiveRuleByFid = new Map<string, FolderMetaRule>()
  const activeVideos: IndexedVideo[] = []

  for (const video of videos) {
    if (options?.folderRules && video.cid && video.cid !== '0') {
      const effective = resolveEffectiveFolderRule(video.cid, options.folderRules, options.folderPathLookup)
      if (effective.ignored)
        continue
      if (effective.collectionAnchorCid)
        forcedCollectionCidByFid.set(video.fid, effective.collectionAnchorCid)
      if (effective.rule)
        effectiveRuleByFid.set(video.fid, effective.rule)
      if (effective.rule?.mode === 'cinema' && video.libraryCategory !== 'cinema') {
        activeVideos.push({ ...video, libraryCategory: 'cinema' })
        continue
      }
      if (effective.rule?.mode === 'av' && video.libraryCategory === 'cinema') {
        const { libraryCategory: _removed, ...rest } = video
        activeVideos.push(rest)
        continue
      }
    }
    activeVideos.push(video)
  }

  const collectionResolution = resolveAutoCollectionCids(activeVideos, options)
  const numberedSeriesByFid = resolveSameFolderNumberedSeries(activeVideos, options, fidToManualCollection)
  const seriesCounts = new Map<string, number>()
  const seriesTitleMap = new Map<string, string>()
  const seriesEpisodeMap = new Map<string, { season: number, episode: number }>()

  for (const video of activeVideos) {
    const info = resolveSeriesCollectionInfo(video, options)
    if (!info)
      continue
    seriesCounts.set(info.scopedKey, (seriesCounts.get(info.scopedKey) ?? 0) + 1)
    if (!seriesTitleMap.has(info.scopedKey))
      seriesTitleMap.set(info.scopedKey, info.title)
    seriesEpisodeMap.set(video.fid, { season: info.season, episode: info.episode })
  }

  for (const [fid, info] of numberedSeriesByFid.entries()) {
    if (!seriesTitleMap.has(info.scopedKey))
      seriesTitleMap.set(info.scopedKey, info.title)
    if (!seriesEpisodeMap.has(fid))
      seriesEpisodeMap.set(fid, { season: info.season, episode: info.episode })
  }

  const groups = new Map<string, {
    videos: IndexedVideo[]
    externalId?: string
    sectionId?: string
    customScrapeMode?: IndexedVideo['customScrapeMode']
  }>()

  activeVideos.forEach((video) => {
    const mediaKey = resolveMediaKey(
      video,
      collectionResolution,
      seriesCounts,
      options,
      fidToManualCollection,
      numberedSeriesByFid,
      forcedCollectionCidByFid,
    )
    const folderName = video.cid && video.cid !== '0' ? options?.folderNameLookup?.(video.cid) : undefined
    const avId = resolveVideoAvNumber(video, folderName) ?? undefined
    const group = groups.get(mediaKey)
    if (group) {
      group.videos.push(video)
      if (!group.externalId && avId)
        group.externalId = avId
      if (!group.sectionId && video.sectionId) {
        group.sectionId = video.sectionId
        group.customScrapeMode = video.customScrapeMode
      }
      return
    }
    groups.set(mediaKey, {
      videos: [video],
      externalId: avId,
      ...(video.sectionId ? { sectionId: video.sectionId, customScrapeMode: video.customScrapeMode } : {}),
    })
  })

  return Array.from(groups.entries()).map(([mediaKey, group]) => {
    const unprefixedKey = mediaKey.startsWith('sec:')
      ? mediaKey.slice(mediaKey.indexOf(':', 4) + 1)
      : mediaKey
    const isCollection = unprefixedKey.startsWith('collection:')
    const isSeriesCollection = unprefixedKey.startsWith('collection:series:')
    const isManualCollection = unprefixedKey.startsWith('collection:manual:')
    const manualCollection = isManualCollection
      ? manualCollectionById.get(unprefixedKey.slice('collection:manual:'.length))
      : undefined
    const sortedVideos = [...group.videos].sort((a, b) => {
      if (isManualCollection) {
        const ia = manualOrderByFid.get(a.fid) ?? Number.MAX_SAFE_INTEGER
        const ib = manualOrderByFid.get(b.fid) ?? Number.MAX_SAFE_INTEGER
        if (ia !== ib)
          return ia - ib
      }
      if (isSeriesCollection || unprefixedKey.startsWith('tv:')) {
        const ea = seriesEpisodeMap.get(a.fid)
        const eb = seriesEpisodeMap.get(b.fid)
        if (ea && eb) {
          if (ea.season !== eb.season)
            return ea.season - eb.season
          if (ea.episode !== eb.episode)
            return ea.episode - eb.episode
        }
        return a.name.localeCompare(b.name, 'zh-CN')
      }
      return b.mtime - a.mtime || b.size - a.size
    })
    const files = sortedVideos.map(toLibraryFile)
    const latestMtime = files.reduce((max, file) => Math.max(max, file.mtime), 0)
    const isCinemaEntry = unprefixedKey.startsWith('movie:') || unprefixedKey.startsWith('tv:')
    const rawManualAv = !isCollection && !isCinemaEntry
      ? options?.manualAvBindings?.[mediaKey]
      : undefined
    const manualAv = rawManualAv ? normalizeManualAvNumber(rawManualAv) || undefined : undefined
    const manualAvKey = manualAv ? normalizeAvNumber(manualAv) : ''
    const rawMeta = manualCollection
      ? buildManualCollectionMeta(manualCollection, sortedVideos, metaMap, latestMtime, options)
      : isCollection
        ? buildCollectionMeta(
            unprefixedKey.slice('collection:'.length),
            latestMtime,
            options,
            seriesTitleMap.get(mediaKey) ?? collectionResolution.anchorNames.get(unprefixedKey.slice('collection:'.length)),
          )
        : manualAv
          ? (manualAvKey ? (metaMap.get(`jav:${manualAvKey}`) ?? null) : null)
          : (metaMap.get(mediaKey) ?? metaMap.get(unprefixedKey) ?? null)
    let meta = !isCollection && manualAv && rawMeta && rawMeta.mediaKey !== mediaKey
      ? { ...rawMeta, mediaKey }
      : rawMeta
    const ruleActor = sortedVideos
      .map(v => effectiveRuleByFid.get(v.fid)?.actor?.trim())
      .find((name): name is string => Boolean(name))
    if (meta && ruleActor && !meta.actors.some(a => a.name.toLowerCase() === ruleActor.toLowerCase())) {
      meta = {
        ...meta,
        actors: [...meta.actors, { name: ruleActor }],
      }
    }
    const externalId = isCollection
      ? undefined
      : manualAv
        ? (meta?.externalId ?? manualAv)
        : (meta?.externalId ?? group.externalId)
    const kind = isCollection
      ? 'collection'
      : unprefixedKey.startsWith('movie:')
        ? 'movie'
        : unprefixedKey.startsWith('tv:')
          ? 'tv'
          : (meta?.kind ?? (externalId ? 'jav' : 'unknown'))
    const totalSize = files.reduce((sum, file) => sum + file.size, 0)
    const maxDuration = files.reduce((max, file) => Math.max(max, file.duration), 0)
    const markerCount = files.reduce((sum, file) => sum + countDocMarkers(markerDocs[file.pickCode]), 0)
    const starred = files.some(file => Boolean(file.starred))
    const driveLabels = collectDriveLabels(files, options)
    const uncensoredKind = detectEntryUncensoredKind({
      kind,
      externalId,
      files,
      meta,
      driveLabels,
    })
    const isLtx = uncensoredKind === 'ltx' || files.some(file => isLtxFileName(file.name))

    return {
      mediaKey,
      kind,
      externalId,
      ...(group.sectionId ? { sectionId: group.sectionId } : {}),
      ...(manualCollection ? { collectionScope: manualCollection.scope } : {}),
      ...(group.customScrapeMode ? { customScrapeMode: group.customScrapeMode } : {}),
      meta,
      files,
      latestMtime,
      markerCount,
      totalSize,
      maxDuration,
      starred,
      ...(isLtx ? { isLtx } : {}),
      ...(uncensoredKind ? { uncensoredKind } : {}),
      driveLabels,
    }
  })
}
