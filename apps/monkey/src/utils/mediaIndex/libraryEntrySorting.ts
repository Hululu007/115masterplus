import type { AdVideoDetectOptions } from './junkScanner'
import type { LibraryEntry, LibraryFilterState, UncensoredKind } from './types'
import { canAssignDistinctActors, splitKeywordTokens } from '@/utils/actorCollab'
import { normalizeActressName } from '@/utils/actressNameMatcher'

export interface LibraryQueryOptions {
  includeKeys?: ReadonlySet<string>
  playlistOrderMap?: ReadonlyMap<string, number>
  historyOrderMap?: ReadonlyMap<string, number>
  excludeKeys?: ReadonlySet<string>
  hideAdVideos?: boolean
  adFilterOptions?: AdVideoDetectOptions
  mediaNotes?: Readonly<Record<string, string>>
  actorNotes?: Readonly<Record<string, string>>
}

const UNCENSORED_SEARCH_TERMS: Record<UncensoredKind, readonly string[]> = {
  ltx: ['ltx', '无码', '無碼', '去码', '去碼', '高级去码', 'uncensored', 'demosaic'],
  lada: ['lada', 'restored', '无码', '無碼', '去码', '去碼', 'uncensored', 'demosaic'],
  native: ['无码', '無碼', '原生无码', '原生無碼', '步兵', 'uncensored'],
  cracked: ['破解', '无码', '無碼', '去码', '去碼', '破坏版', '破壞版', '流出', '无码流出', '無碼流出', 'leaked', 'demosaic', 'uncensored'],
}

export function getUncensoredSearchTerms(kind: UncensoredKind): readonly string[] {
  return UNCENSORED_SEARCH_TERMS[kind]
}

export function matchesActorText(rawName: string, keyword: string, normalizedKeyword: string): boolean {
  if (rawName.toLowerCase().includes(keyword))
    return true
  return Boolean(normalizedKeyword) && normalizeActressName(rawName).includes(normalizedKeyword)
}

export function matchesKeywordExceptActors(
  entry: LibraryEntry,
  keyword: string,
  options?: LibraryQueryOptions,
  fallbackTitle?: string,
): boolean {
  if (entry.externalId?.toLowerCase().includes(keyword))
    return true
  if (entry.meta?.title.toLowerCase().includes(keyword))
    return true
  if (fallbackTitle?.toLowerCase().includes(keyword))
    return true
  if (options?.mediaNotes?.[entry.mediaKey]?.toLowerCase().includes(keyword))
    return true
  if (entry.files.some(file => file.name.toLowerCase().includes(keyword)))
    return true
  if (entry.meta?.genres.some(genre => genre.toLowerCase().includes(keyword)))
    return true
  if (entry.meta?.directors.some(director => director.toLowerCase().includes(keyword)))
    return true
  if (entry.meta?.publisher?.toLowerCase().includes(keyword))
    return true
  if (entry.meta?.studio?.toLowerCase().includes(keyword))
    return true
  if (entry.driveLabels.some(label => label.name.toLowerCase().includes(keyword)))
    return true
  if (entry.uncensoredKind && getUncensoredSearchTerms(entry.uncensoredKind).some(term => term.includes(keyword)))
    return true
  return false
}

function collectEntryActorNames(entry: LibraryEntry, extraActorNames?: Set<string>): string[] {
  const names = new Set<string>()
  entry.meta?.actors.forEach(actor => names.add(actor.name))
  extraActorNames?.forEach(name => names.add(name))
  return Array.from(names)
}

export function matchesKeyword(
  entry: LibraryEntry,
  keyword: string,
  normalizedKeyword: string,
  extraActorNames?: Set<string>,
  options?: LibraryQueryOptions,
  fallbackTitle?: string,
): boolean {
  if (matchesKeywordExceptActors(entry, keyword, options, fallbackTitle))
    return true
  return matchesActorsOnly(entry, keyword, normalizedKeyword, extraActorNames, options)
}

function matchesActorsOnly(
  entry: LibraryEntry,
  keyword: string,
  normalizedKeyword: string,
  extraActorNames?: Set<string>,
  options?: LibraryQueryOptions,
): boolean {
  if (entry.meta?.actors.some((actor) => {
    if (matchesActorText(actor.name, keyword, normalizedKeyword))
      return true
    const actorKey = normalizeActressName(actor.name)
    return Boolean(actorKey && options?.actorNotes?.[actorKey]?.toLowerCase().includes(keyword))
  })) {
    return true
  }
  if (extraActorNames && Array.from(extraActorNames).some(name => matchesActorText(name, keyword, normalizedKeyword)))
    return true
  if (extraActorNames && Array.from(extraActorNames).some(name => matchesActorText(name, keyword, normalizedKeyword)))
    return true
  return false
}

/**
 * 构造关键词匹配器。
 * - 单个词：与原有行为一致。
 * - 多个以空格分隔的词：整串短语命中即通过；否则每个词都必须命中（AND），
 *   且仅能通过「演员」命中的词必须对应互不相同的演员（用于多演员合作筛选，演员名支持模糊匹配）。
 */
export function createKeywordMatcher(
  rawKeyword: string,
): (
  entry: LibraryEntry,
  extraActorNames?: Set<string>,
  options?: LibraryQueryOptions,
  fallbackTitle?: string,
) => boolean {
  const keyword = rawKeyword.trim().toLowerCase()
  const normalizedKeyword = normalizeActressName(rawKeyword)
  const tokens = Array.from(new Set(splitKeywordTokens(keyword)))
    .map(token => ({ token, normalized: normalizeActressName(token) }))

  return (entry, extraActorNames, options, fallbackTitle) => {
    if (!keyword)
      return true
    if (matchesKeyword(entry, keyword, normalizedKeyword, extraActorNames, options, fallbackTitle))
      return true
    if (tokens.length < 2)
      return false

    const actorNames = collectEntryActorNames(entry, extraActorNames)
    const actorOnlyCandidates: number[][] = []
    for (const { token, normalized } of tokens) {
      const actorHits: number[] = []
      actorNames.forEach((name, idx) => {
        if (matchesActorText(name, token, normalized))
          actorHits.push(idx)
      })
      const otherHit = matchesKeywordExceptActors(entry, token, options, fallbackTitle)
      if (actorHits.length === 0 && !otherHit && !matchesActorsOnly(entry, token, normalized, extraActorNames, options))
        return false
      if (!otherHit && actorHits.length > 0)
        actorOnlyCandidates.push(actorHits)
    }
    return canAssignDistinctActors(actorOnlyCandidates)
  }
}

export function getEntryDurationSeconds(entry: LibraryEntry): number {
  if (entry.maxDuration > 0)
    return entry.maxDuration
  return (entry.meta?.duration ?? 0) * 60
}

export function getEntrySortKey(entry: LibraryEntry): string {
  if (entry.kind === 'movie' || entry.kind === 'tv' || entry.kind === 'collection')
    return entry.meta?.title || entry.files[0]?.name || ''
  return entry.externalId || entry.meta?.title || entry.files[0]?.name || ''
}

export function compareEntries(
  a: LibraryEntry,
  b: LibraryEntry,
  filter: LibraryFilterState,
  playlistOrderMap?: ReadonlyMap<string, number>,
  historyOrderMap?: ReadonlyMap<string, number>,
): number {
  if (filter.sortBy === 'watchedAt' && historyOrderMap) {
    const oa = historyOrderMap.get(a.mediaKey) ?? Number.MAX_SAFE_INTEGER
    const ob = historyOrderMap.get(b.mediaKey) ?? Number.MAX_SAFE_INTEGER
    if (oa !== ob)
      return filter.sortAsc ? ob - oa : oa - ob
  }

  if (filter.sortBy === 'playlistOrder' && playlistOrderMap) {
    const oa = playlistOrderMap.get(a.mediaKey) ?? Number.MAX_SAFE_INTEGER
    const ob = playlistOrderMap.get(b.mediaKey) ?? Number.MAX_SAFE_INTEGER
    if (oa !== ob)
      return filter.sortAsc ? ob - oa : oa - ob
  }

  const factor = filter.sortAsc ? 1 : -1

  if (filter.sortBy === 'releaseDate') {
    const da = a.meta?.releaseDate ?? ''
    const db = b.meta?.releaseDate ?? ''
    if (!da && !db)
      return (a.latestMtime - b.latestMtime) * factor
    if (!da)
      return 1
    if (!db)
      return -1
    if (da !== db)
      return da.localeCompare(db) * factor
  }

  if (filter.sortBy === 'rating') {
    const ra = a.meta?.rating && a.meta.rating > 0 ? a.meta.rating : 0
    const rb = b.meta?.rating && b.meta.rating > 0 ? b.meta.rating : 0
    if (ra === 0 && rb === 0)
      return (a.latestMtime - b.latestMtime) * factor
    if (ra === 0)
      return 1
    if (rb === 0)
      return -1
    if (ra !== rb)
      return (ra - rb) * factor
    const ca = a.meta?.ratingCount ?? 0
    const cb = b.meta?.ratingCount ?? 0
    if (ca !== cb)
      return (ca - cb) * factor
  }

  if (filter.sortBy === 'duration') {
    const diff = getEntryDurationSeconds(a) - getEntryDurationSeconds(b)
    if (diff !== 0)
      return diff * factor
  }

  if (filter.sortBy === 'size') {
    const diff = a.totalSize - b.totalSize
    if (diff !== 0)
      return diff * factor
  }

  if (filter.sortBy === 'title') {
    const diff = getEntrySortKey(a).localeCompare(getEntrySortKey(b), 'zh-CN', {
      numeric: true,
      sensitivity: 'base',
    })
    if (diff !== 0)
      return diff * factor
  }

  const mtimeDiff = a.latestMtime - b.latestMtime
  if (mtimeDiff !== 0)
    return mtimeDiff * factor

  return a.mediaKey.localeCompare(b.mediaKey)
}

export function pickActorDisplayName(
  key: string,
  preferredNames: Map<string, string>,
  nameCounts: Map<string, number> | undefined,
): string {
  const preferred = preferredNames.get(key)
  if (preferred)
    return preferred

  if (!nameCounts || nameCounts.size === 0)
    return key

  return Array.from(nameCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))[0]?.[0] ?? key
}
