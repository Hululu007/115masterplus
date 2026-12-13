import type { ActorReverseMatch, IndexedVideo, SuperSearchMatchReason, SuperSearchResult } from './types'
import type { FolderPathInfo } from '@/utils/driveFolderPath'
import type { JavInfo } from '@/utils/jav/jav'
import type { MediaIdentity, MediaPlatform } from '@/utils/mediaIdentity'
import type { UnifiedMediaMeta } from '@/utils/mediaIndex/types'
import { canAssignDistinctActors, splitKeywordTokens } from '@/utils/actorCollab'
import { normalizeActressName } from '@/utils/actressNameMatcher'
import { getAvNumber } from '@/utils/getNumber'
import { isFd2PpvAvNumber } from '@/utils/jav/fd2Ppv'
import { normalizeAvNumber } from '@/utils/jav/jav'
import { parseMediaIdentity } from '@/utils/mediaIdentity'
import { parseCinemaTitle } from '@/utils/mediaIndex/cinemaTitleParser'

export type PlatformFilter = 'all' | MediaPlatform

export interface PreparedSuperSearchEntry {
  video: IndexedVideo
  folder: FolderPathInfo | undefined
  identity: MediaIdentity
  videoAvKey: string
  javInfo: JavInfo | null
  cinemaMeta: UnifiedMediaMeta | null
  lowerName: string
  folderName: string
  folderFullPath: string
  creatorHandle: string
  creatorName: string
  creatorNormalizedName: string
  creatorLabel: string
  normalizedLabels: Array<{ raw: string, normalized: string }>
  javActors: Array<{ name: string, normalized: string }>
  javGenres: Array<{ name: string, normalized: string }>
  javDirectors: Array<{ name: string, normalized: string }>
  javTitleNormalized: string
  javYear: string
  cinemaActors: Array<{ name: string, normalized: string }>
  cinemaGenres: Array<{ name: string, normalized: string }>
  cinemaDirectors: Array<{ name: string, normalized: string }>
  cinemaTitleNormalized: string
  cinemaOriginalTitleNormalized: string
  cinemaYear: string
  platformWords: string
  creatorWords: string
}

export interface PreparedSuperSearchIndex {
  entries: PreparedSuperSearchEntry[]
  knownHandles: Set<string>
}

export interface SearchIndexedVideosOptions {
  /** 通道 A：在线演员作品反查匹配集合 */
  actorReverse?: ActorReverseMatch | null
  /** 已缓存的网盘目录路径映射（cid -> FolderPathInfo） */
  folderMap?: ReadonlyMap<string, FolderPathInfo>
  /** 已缓存的院线影视元数据映射（mediaKey -> UnifiedMediaMeta） */
  cinemaMetaMap?: ReadonlyMap<string, UnifiedMediaMeta>
  /** 平台筛选（默认 'all'） */
  platformFilter?: PlatformFilter
  /** 预构建检索索引（避免每次按键重复解析正则与 NFKC 归一化） */
  preparedIndex?: PreparedSuperSearchIndex
}

interface ParsedSearchQuery {
  effectiveQuery: string
  prefixPlatform: MediaPlatform | null
  dirOnly: boolean
  handleQuery: string | null
}

const PLATFORM_LABELS: Record<MediaPlatform, string> = {
  jav: '正规 AV',
  fc2: 'FC2',
  onlyfans: 'OnlyFans',
  myfans: 'MyFans',
  unknown: '其他',
}

const PLATFORM_KEYWORDS: Record<Exclude<MediaPlatform, 'jav' | 'unknown'>, string[]> = {
  onlyfans: ['onlyfans', 'only fans'],
  myfans: ['myfans', 'マイファンズ', 'マイファンス'],
  fc2: ['fc2', 'fc2ppv', 'fc2-ppv'],
}

/** 规范化检索关键词 */
function normalizeQuery(text: string): string {
  return text.normalize('NFKC').trim().toLowerCase()
}

/** 解析轻量查询前缀（of: / mf: / fc2: / jav: / dir: / @handle） */
function parseSearchQuery(rawQuery: string): ParsedSearchQuery {
  const normalized = normalizeQuery(rawQuery)
  if (!normalized) {
    return {
      effectiveQuery: '',
      prefixPlatform: null,
      dirOnly: false,
      handleQuery: null,
    }
  }

  const prefixMatch = normalized.match(/^(of|onlyfans|mf|myfans|fc2|jav|av|dir|folder):(.*)$/i)
  if (prefixMatch) {
    const prefix = prefixMatch[1]!.toLowerCase()
    const rest = prefixMatch[2]!.trim()
    if (prefix === 'dir' || prefix === 'folder') {
      return {
        effectiveQuery: rest,
        prefixPlatform: null,
        dirOnly: true,
        handleQuery: null,
      }
    }
    const platformMap: Record<string, MediaPlatform> = {
      of: 'onlyfans',
      onlyfans: 'onlyfans',
      mf: 'myfans',
      myfans: 'myfans',
      fc2: 'fc2',
      jav: 'jav',
      av: 'jav',
    }
    const handleQuery = rest.startsWith('@') && rest.length > 1 ? rest.slice(1) : null
    return {
      effectiveQuery: handleQuery ?? rest,
      prefixPlatform: platformMap[prefix] ?? null,
      dirOnly: false,
      handleQuery,
    }
  }

  if (normalized.startsWith('@') && normalized.length > 1) {
    const handle = normalized.slice(1)
    return {
      effectiveQuery: handle,
      prefixPlatform: null,
      dirOnly: false,
      handleQuery: handle,
    }
  }

  return {
    effectiveQuery: normalized,
    prefixPlatform: null,
    dirOnly: false,
    handleQuery: null,
  }
}

/** 结合父目录缓存实时解析单条视频的平台、番号与创作者身份 */
export function resolveVideoIdentity(
  video: IndexedVideo,
  folder?: FolderPathInfo | null,
): MediaIdentity {
  if (!folder || folder.cid === '0') {
    const fallbackPlatform: MediaPlatform = video.platform
      ?? (video.avNumber ? (isFd2PpvAvNumber(video.avNumber) ? 'fc2' : 'jav') : 'unknown')
    return {
      platform: fallbackPlatform,
      avNumber: video.avNumber,
      ...(video.creator ? { creator: video.creator } : {}),
    }
  }

  if (video.platform === 'myfans' || video.platform === 'onlyfans') {
    if (video.creator) {
      return {
        platform: video.platform,
        avNumber: null,
        creator: video.creator,
      }
    }
    const folderIdentity = parseMediaIdentity(video.name, folder)
    return {
      platform: video.platform,
      avNumber: null,
      ...(folderIdentity.creator ? { creator: folderIdentity.creator } : {}),
    }
  }

  return parseMediaIdentity(video.name, folder)
}

function getFolderSearchPaths(folder?: FolderPathInfo | null): {
  folderName: string
  folderFullPath: string
} {
  if (!folder || folder.cid === '0')
    return { folderName: '', folderFullPath: '' }
  const folderName = normalizeQuery(folder.name)
  const strippedFullPath = folder.fullPath.replace(/^根目录\s*\/\s*/, '')
  return {
    folderName,
    folderFullPath: normalizeQuery(strippedFullPath),
  }
}

function formatCreatorLabel(identity: MediaIdentity): string {
  const creator = identity.creator
  if (!creator)
    return ''
  if (creator.name && creator.handle && creator.name.toLowerCase() !== creator.handle.toLowerCase())
    return `${creator.name} (@${creator.handle})`
  if (creator.name)
    return creator.name
  return creator.handle ? `@${creator.handle}` : ''
}

function matchPlatformByQuery(
  query: string,
  tokens: string[],
  platform: MediaPlatform,
): boolean {
  if (platform !== 'onlyfans' && platform !== 'myfans' && platform !== 'fc2')
    return false
  const keywords = PLATFORM_KEYWORDS[platform]
  return keywords.some(kw => query === kw || tokens.includes(kw))
}

function findCinemaMetaForVideo(
  video: IndexedVideo,
  folder: FolderPathInfo | undefined,
  cinemaMetaMap?: ReadonlyMap<string, UnifiedMediaMeta>,
): UnifiedMediaMeta | null {
  if (!cinemaMetaMap || cinemaMetaMap.size === 0)
    return null
  const parsed = parseCinemaTitle(video.name, folder?.name)
  if (!parsed.normalizedKey)
    return null
  const candidates = [
    parsed.year ? `${parsed.mediaType}:${parsed.normalizedKey}:${parsed.year}` : '',
    `${parsed.mediaType}:${parsed.normalizedKey}`,
    parsed.year ? `movie:${parsed.normalizedKey}:${parsed.year}` : '',
    `movie:${parsed.normalizedKey}`,
    parsed.year ? `tv:${parsed.normalizedKey}:${parsed.year}` : '',
    `tv:${parsed.normalizedKey}`,
  ].filter(Boolean)
  for (const key of candidates) {
    const matched = cinemaMetaMap.get(key)
    if (matched)
      return matched
  }
  return null
}

/**
 * 预构建超级搜索轻量索引：在视频列表/目录缓存变动时一次性完成身份解析与文本归一化，
 * 避免每次键盘输入重复遍历全库执行正则和 NFKC 归一化。
 */
export function prepareSuperSearchIndex(
  videos: IndexedVideo[],
  javMap: Map<string, JavInfo>,
  folderMap?: ReadonlyMap<string, FolderPathInfo>,
  cinemaMetaMap?: ReadonlyMap<string, UnifiedMediaMeta>,
): PreparedSuperSearchIndex {
  const knownHandles = new Set<string>()
  const entries: PreparedSuperSearchEntry[] = videos.map((video) => {
    const folder = video.cid && video.cid !== '0' ? folderMap?.get(video.cid) : undefined
    const identity = resolveVideoIdentity(video, folder)
    const videoAvKey = identity.avNumber ? normalizeAvNumber(identity.avNumber) : ''
    const javInfo = videoAvKey
      ? (javMap.get(videoAvKey) ?? (identity.avNumber ? javMap.get(identity.avNumber) : undefined) ?? null)
      : null
    const cinemaMeta = (!javInfo || video.libraryCategory === 'cinema')
      ? findCinemaMetaForVideo(video, folder, cinemaMetaMap)
      : null
    const { folderName, folderFullPath } = getFolderSearchPaths(folder)
    const creatorHandle = identity.creator?.handle?.toLowerCase() ?? ''
    if (creatorHandle)
      knownHandles.add(creatorHandle)
    const creatorName = identity.creator?.name ? normalizeQuery(identity.creator.name) : ''
    const creatorNormalizedName = identity.creator?.name ? normalizeActressName(identity.creator.name) : ''
    const creatorLabel = formatCreatorLabel(identity)
    const normalizedLabels = (video.labels ?? []).map(label => ({
      raw: label.name,
      normalized: normalizeQuery(label.name),
    }))
    const javActors = (javInfo?.actors ?? [])
      .map(actor => ({ name: actor.name, normalized: normalizeActressName(actor.name) }))
      .filter(actor => Boolean(actor.normalized))
    const javGenres = (javInfo?.category ?? []).map(cat => ({
      name: cat.name,
      normalized: normalizeQuery(cat.name),
    }))
    const javDirectors = (javInfo?.director ?? []).map(dir => ({
      name: dir.name,
      normalized: normalizeQuery(dir.name),
    }))
    const javTitleNormalized = javInfo?.title ? normalizeQuery(javInfo.title) : ''
    const javYear = javInfo?.date ? String(new Date(javInfo.date).getFullYear()) : ''
    const cinemaActors = (cinemaMeta?.actors ?? [])
      .map(actor => ({ name: actor.name, normalized: normalizeActressName(actor.name) }))
      .filter(actor => Boolean(actor.normalized))
    const cinemaGenres = (cinemaMeta?.genres ?? []).map(cat => ({
      name: cat,
      normalized: normalizeQuery(cat),
    }))
    const cinemaDirectors = (cinemaMeta?.directors ?? []).map(dir => ({
      name: dir,
      normalized: normalizeQuery(dir),
    }))
    const cinemaTitleNormalized = cinemaMeta?.title ? normalizeQuery(cinemaMeta.title) : ''
    const cinemaOriginalTitleNormalized = cinemaMeta?.originalTitle ? normalizeQuery(cinemaMeta.originalTitle) : ''
    const cinemaYear = cinemaMeta?.year ? String(cinemaMeta.year) : (cinemaMeta?.releaseDate?.slice(0, 4) ?? '')
    const platformWords = identity.platform !== 'unknown'
      ? (identity.platform === 'jav' ? 'jav av' : PLATFORM_KEYWORDS[identity.platform].join(' '))
      : ''
    const creatorWords = [identity.creator?.name ?? '', identity.creator?.handle ?? ''].join(' ').toLowerCase()

    return {
      video,
      folder,
      identity,
      videoAvKey,
      javInfo,
      cinemaMeta,
      lowerName: normalizeQuery(video.name),
      folderName,
      folderFullPath,
      creatorHandle,
      creatorName,
      creatorNormalizedName,
      creatorLabel,
      normalizedLabels,
      javActors,
      javGenres,
      javDirectors,
      javTitleNormalized,
      javYear,
      cinemaActors,
      cinemaGenres,
      cinemaDirectors,
      cinemaTitleNormalized,
      cinemaOriginalTitleNormalized,
      cinemaYear,
      platformWords,
      creatorWords,
    }
  })

  return { entries, knownHandles }
}

/**
 * 本地与演员反查多路检索
 * - 通道 A：在线演员反查作品番号集合求交集
 * - 通道 1：番号精确 / 前缀匹配（受跨平台冲突抑制保护）
 * - 通道 2：本地 javCache 元数据反查（演员、分类、导演、标题、年份）
 * - 通道 3：创作者账号 / 名称匹配（MyFans / OnlyFans）
 * - 通道 4：父目录名称与祖先路径匹配
 * - 通道 5：网盘标签、平台关键词、跨字段联合与文件名多词模糊匹配
 */
export function searchIndexedVideos(
  rawQuery: string,
  videos: IndexedVideo[],
  javMap: Map<string, JavInfo>,
  options?: SearchIndexedVideosOptions,
): SuperSearchResult[] {
  const parsed = parseSearchQuery(rawQuery)
  const optionPlatform = options?.platformFilter && options.platformFilter !== 'all'
    ? options.platformFilter
    : null
  const activePlatform = parsed.prefixPlatform ?? optionPlatform

  if (!parsed.effectiveQuery && !activePlatform)
    return []

  const query = parsed.effectiveQuery
  const folderMap = options?.folderMap
  const actorQuery = query ? normalizeActressName(query) : ''
  const actorReverse = options?.actorReverse ?? null
  const actorAliasKeys = new Set(
    (actorReverse?.aliases ?? [])
      .map(alias => normalizeActressName(alias))
      .filter(Boolean),
  )
  const tokens = query ? query.split(/\s+/).filter(Boolean) : []
  const collabTokens = tokens.length >= 2 && !parsed.handleQuery
    ? splitKeywordTokens(query).map(raw => ({ raw, lower: raw.toLowerCase(), normalized: normalizeActressName(raw) })).filter(token => token.normalized)
    : []
  const extractedAv = query && !parsed.handleQuery && !parsed.dirOnly ? getAvNumber(query) : null
  const normalizedQueryAv = query ? normalizeAvNumber(extractedAv ?? query) : ''

  const { entries: resolvedEntries, knownHandles } = options?.preparedIndex
    ?? prepareSuperSearchIndex(videos, javMap, folderMap, options?.cinemaMetaMap)

  const cleanHandleQuery = (parsed.handleQuery ?? query).replace(/^@/, '')
  const isPlatformKeywordQuery = /^(?:only\s*fans|myfans|マイファン[ズス])$/i.test(query)
  const suppressFuzzyAv = Boolean(
    parsed.handleQuery
    || parsed.prefixPlatform === 'onlyfans'
    || parsed.prefixPlatform === 'myfans'
    || parsed.dirOnly
    || isPlatformKeywordQuery
    || (cleanHandleQuery && knownHandles.has(cleanHandleQuery)),
  )

  const results: SuperSearchResult[] = []

  for (const entry of resolvedEntries) {
    const { video, folder, identity, videoAvKey, javInfo, cinemaMeta } = entry
    if (activePlatform && identity.platform !== activePlatform)
      continue

    // 空关键词浏览筛选平台
    if (!query) {
      results.push({
        video,
        javInfo: null,
        cinemaMeta: null,
        reasons: [{ kind: 'platform', label: `平台 · ${PLATFORM_LABELS[identity.platform]}` }],
        score: 60,
        platform: identity.platform,
        creator: identity.creator,
        avNumber: identity.avNumber,
      })
      continue
    }

    const reasons: SuperSearchMatchReason[] = []
    let score = 0

    // 通道 A：在线演员反查作品集合求交集
    if (!parsed.dirOnly && actorReverse && videoAvKey && actorReverse.avNumbers.has(videoAvKey)) {
      score += 95
      reasons.push({ kind: 'actorReverse', label: `演员反查 · ${actorReverse.actorName}` })
    }

    // 通道 1：番号匹配（创作者/平台/目录查询时抑制模糊子串误命中）
    if (!parsed.dirOnly && identity.avNumber && videoAvKey && normalizedQueryAv.length >= 2) {
      if (videoAvKey === normalizedQueryAv) {
        score += 100
        reasons.push({ kind: 'avNumber', label: `番号 ${identity.avNumber}` })
      }
      else if (!suppressFuzzyAv && videoAvKey.includes(normalizedQueryAv)) {
        score += 70
        reasons.push({ kind: 'avNumber', label: `番号 ${identity.avNumber}` })
      }
    }

    // 通道 3：创作者匹配（MyFans / OnlyFans）
    if (!parsed.dirOnly && identity.creator) {
      const { creatorHandle: handle, creatorName: name, creatorNormalizedName: normalizedCreatorName, creatorLabel } = entry
      const exactMatch = (handle && cleanHandleQuery === handle)
        || (name && query === name)
        || (normalizedCreatorName && actorQuery && normalizedCreatorName === actorQuery)
      const partialMatch = (handle && cleanHandleQuery.length >= 2 && handle.includes(cleanHandleQuery))
        || (name && query.length >= 2 && name.includes(query))
        || (normalizedCreatorName && actorQuery.length >= 2 && normalizedCreatorName.includes(actorQuery))

      if (exactMatch) {
        score += 95
        reasons.push({ kind: 'creator', label: `创作者 · ${creatorLabel}` })
      }
      else if (partialMatch) {
        score += 85
        reasons.push({ kind: 'creator', label: `创作者 · ${creatorLabel}` })
      }
    }

    /** 115 网盘文字标签匹配 */
    if (!parsed.dirOnly) {
      const matchedDriveLabel = entry.normalizedLabels.find(label => label.normalized.includes(query))
      if (matchedDriveLabel) {
        score += 75
        reasons.push({ kind: 'driveLabel', label: `网盘标签 · ${matchedDriveLabel.raw}` })
      }
    }

    /** 通道 2：本地 javCache 元数据反查 */
    if (!parsed.dirOnly && javInfo) {
      const matchedActor = entry.javActors.find((actor) => {
        if (actorQuery && actor.normalized.includes(actorQuery))
          return true
        return actorAliasKeys.has(actor.normalized)
      })
      if (matchedActor) {
        score += 90
        reasons.push({ kind: 'actor', label: `演员 · ${matchedActor.name}` })
      }

      const matchedGenre = entry.javGenres.find(cat => cat.normalized.includes(query))
      if (matchedGenre) {
        score += 65
        reasons.push({ kind: 'genre', label: `分类 · ${matchedGenre.name}` })
      }

      const matchedDirector = entry.javDirectors.find(dir => dir.normalized.includes(query))
      if (matchedDirector) {
        score += 60
        reasons.push({ kind: 'director', label: `导演 · ${matchedDirector.name}` })
      }

      if (entry.javTitleNormalized && entry.javTitleNormalized.includes(query)) {
        score += 55
        reasons.push({ kind: 'title', label: '作品标题' })
      }

      if (entry.javYear && /^\d{4}$/.test(query) && entry.javYear === query) {
        score += 50
        reasons.push({ kind: 'year', label: `年份 · ${entry.javYear}` })
      }
    }

    /** 通道 2c：多演员合作（空格分隔的多个词各自命中互不相同的演员） */
    if (!parsed.dirOnly && collabTokens.length >= 2) {
      const actorPool = [...entry.javActors, ...entry.cinemaActors]
      if (actorPool.length >= collabTokens.length) {
        const candidates = collabTokens.map(token =>
          actorPool.flatMap((actor, idx) => (actor.normalized.includes(token.normalized) || actor.name.toLowerCase().includes(token.lower) ? [idx] : [])),
        )
        if (candidates.every(list => list.length > 0) && canAssignDistinctActors(candidates)) {
          score += 130
          reasons.push({ kind: 'actor', label: `合作演员 · ${collabTokens.map(token => token.raw).join(' × ')}` })
        }
      }
    }

    /** 通道 2b：本地院线影视元数据（cinema_meta_v1）反查 */
    if (!parsed.dirOnly && cinemaMeta) {
      const matchedActor = entry.cinemaActors.find(actor =>
        (actorQuery && actor.normalized.includes(actorQuery))
        || actor.name.toLowerCase().includes(query),
      )
      if (matchedActor) {
        score += 90
        reasons.push({ kind: 'actor', label: `演员 · ${matchedActor.name}` })
      }

      const matchedGenre = entry.cinemaGenres.find(cat => cat.normalized.includes(query))
      if (matchedGenre) {
        score += 65
        reasons.push({ kind: 'genre', label: `类型 · ${matchedGenre.name}` })
      }

      const matchedDirector = entry.cinemaDirectors.find(dir => dir.normalized.includes(query))
      if (matchedDirector) {
        score += 60
        reasons.push({ kind: 'director', label: `导演 · ${matchedDirector.name}` })
      }

      if (
        (entry.cinemaTitleNormalized && entry.cinemaTitleNormalized.includes(query))
        || (entry.cinemaOriginalTitleNormalized && entry.cinemaOriginalTitleNormalized.includes(query))
      ) {
        score += 65
        reasons.push({ kind: 'title', label: '院线片名' })
      }

      if (entry.cinemaYear && /^\d{4}$/.test(query) && entry.cinemaYear === query) {
        score += 50
        reasons.push({ kind: 'year', label: `年份 · ${entry.cinemaYear}` })
      }
    }

    // 平台关键词通道
    if (!parsed.dirOnly && matchPlatformByQuery(query, tokens, identity.platform)) {
      score += 60
      reasons.push({ kind: 'platform', label: `平台 · ${PLATFORM_LABELS[identity.platform]}` })
    }

    /** 通道 4：父目录名称与祖先路径匹配 */
    const { folderName, folderFullPath } = entry
    let folderMatched = false
    if (folder && folderFullPath) {
      if (folderName && tokens.length > 0 && tokens.every(token => folderName.includes(token))) {
        score += 65
        folderMatched = true
        reasons.push({ kind: 'folderPath', label: `目录 · ${folder.displayLabel}` })
      }
      else if (tokens.length > 0 && tokens.every(token => folderFullPath.includes(token))) {
        score += 50
        folderMatched = true
        reasons.push({ kind: 'folderPath', label: `目录 · ${folder.displayLabel}` })
      }
    }

    /** 通道 5：文件名多词 AND 匹配 & 跨字段联合匹配（显式 @handle 查询时不误匹配 JAV/FC2 文件名） */
    const allowFilenameFallback = !parsed.dirOnly
      && !(parsed.handleQuery && (identity.platform === 'jav' || identity.platform === 'fc2'))
    if (allowFilenameFallback) {
      const { lowerName } = entry
      const filenameMatched = tokens.length > 0 && tokens.every(token => lowerName.includes(token))
      if (filenameMatched) {
        score += 40
        if (!reasons.some(r => r.kind === 'avNumber'))
          reasons.push({ kind: 'filename', label: '文件名' })
      }
      else if (tokens.length >= 2 && !folderMatched) {
        const combined = `${lowerName} ${folderFullPath} ${entry.creatorWords} ${entry.platformWords}`
        if (tokens.every(token => combined.includes(token))) {
          score += 45
          reasons.push({
            kind: 'folderPath',
            label: folder && folder.cid !== '0' ? `目录联合 · ${folder.displayLabel}` : '组合匹配',
          })
        }
      }
    }

    if (score > 0) {
      results.push({
        video,
        javInfo,
        cinemaMeta,
        reasons,
        score,
        platform: identity.platform,
        creator: identity.creator,
        avNumber: identity.avNumber,
      })
    }
  }

  return results.sort((a, b) => {
    if (b.score !== a.score)
      return b.score - a.score
    return b.video.mtime - a.video.mtime
  })
}
