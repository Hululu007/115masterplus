import type { CustomActorMergeGroup } from './actorMergeStore'
import type { LibraryQueryOptions } from './libraryEntrySorting'
import type {
  ActorFacetStat,
  AutoTagFacetCount,
  AutoTagId,
  DriveLabelFacetCount,
  FacetCount,
  LibraryEntry,
  LibraryFilterState,
  UncensoredKind,
} from './types'
import type { ActorWorksCacheEntry } from '@/utils/superSearch'
import { CANONICAL_ACTOR_ALIAS_GROUPS } from '@/utils/actorAliases'
import { cleanActorName, extractActorNameVariants, normalizeActressName } from '@/utils/actressNameMatcher'
import { normalizeAvNumber } from '@/utils/jav/avNumber'
import { isAdLibraryEntry } from './adVideoDetect'
import { AUTO_TAG_DEFINITIONS, detectEntryAutoTags } from './autoTags'
import { compareEntries, createKeywordMatcher, pickActorDisplayName } from './libraryEntrySorting'

export { aggregateLibraryEntries } from './entryAggregator'
export type { AggregateLibraryOptions } from './entryAggregator'
export type { LibraryQueryOptions } from './libraryEntrySorting'

export interface YearFacetCount {
  year: number
  count: number
}

export interface LibraryIndex {
  entries: LibraryEntry[]
  entryMap: Map<string, LibraryEntry>
  byActor: Map<string, Set<string>>
  byGenre: Map<string, Set<string>>
  byYear: Map<number, Set<string>>
  byDirector: Map<string, Set<string>>
  byPublisher: Map<string, Set<string>>
  byUncensored: Map<UncensoredKind, Set<string>>
  byDriveLabel: Map<string, Set<string>>
  byAutoTag: Map<AutoTagId, Set<string>>
  actors: FacetCount[]
  actorStats: ActorFacetStat[]
  genres: FacetCount[]
  years: YearFacetCount[]
  directors: FacetCount[]
  publishers: FacetCount[]
  driveLabels: DriveLabelFacetCount[]
  autoTags: AutoTagFacetCount[]
  /** 演员反查列表页提供的轻量标题映射（mediaKey -> title，用于未刮削影片先行展示作品名） */
  workTitleByMediaKey: Map<string, string>
  query: (filter: LibraryFilterState, options?: LibraryQueryOptions) => LibraryEntry[]
  patchEntry: (nextEntry: LibraryEntry) => boolean
}

function addToIndex<K>(map: Map<K, Set<string>>, key: K, mediaKey: string) {
  const existing = map.get(key)
  if (existing) {
    existing.add(mediaKey)
    return
  }
  map.set(key, new Set([mediaKey]))
}

function addSetValue<K, V>(map: Map<K, Set<V>>, key: K, value: V) {
  const existing = map.get(key)
  if (existing) {
    existing.add(value)
    return
  }
  map.set(key, new Set([value]))
}

function normalizeNameKey(name: string): string {
  return normalizeActressName(name) || name.trim().toLowerCase()
}

function toFacetCounts(map: Map<string, Set<string>>): FacetCount[] {
  return Array.from(map.entries())
    .map(([name, keys]) => ({ name, count: keys.size }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
}

function intersectSets(sets: Array<ReadonlySet<string> | undefined>): Set<string> | null {
  if (sets.length === 0)
    return null
  if (sets.some(set => !set || set.size === 0))
    return new Set()

  const valid = sets.filter((set): set is ReadonlySet<string> => Boolean(set))
  valid.sort((a, b) => a.size - b.size)

  const [first, ...rest] = valid
  const result = new Set<string>()
  first.forEach((key) => {
    if (rest.every(set => set.has(key)))
      result.add(key)
  })
  return result
}

interface StaticActorSeed {
  aliasToCanonical: Map<string, string>
  preferredNames: Map<string, string>
  knownAliases: Map<string, Set<string>>
}

let staticActorSeed: StaticActorSeed | null = null

function getStaticActorSeed(): StaticActorSeed {
  if (staticActorSeed)
    return staticActorSeed

  const aliasToCanonical = new Map<string, string>()
  const preferredNames = new Map<string, string>()
  const knownAliases = new Map<string, Set<string>>()

  CANONICAL_ACTOR_ALIAS_GROUPS.forEach((group) => {
    const canonicalKey = normalizeNameKey(group.canonical)
    if (!canonicalKey)
      return
    preferredNames.set(canonicalKey, group.canonical)
    aliasToCanonical.set(canonicalKey, canonicalKey)
    const allNames = [group.canonical, ...group.aliases]
    allNames.forEach((name) => {
      addSetValue(knownAliases, canonicalKey, name)
      const norm = normalizeNameKey(name)
      if (norm && !aliasToCanonical.has(norm))
        aliasToCanonical.set(norm, canonicalKey)
    })
  })

  staticActorSeed = { aliasToCanonical, preferredNames, knownAliases }
  return staticActorSeed
}

/** 构建内存倒排索引与毫秒级查询接口（支持演员繁简/别名归一化并复用超级搜索演员反查缓存） */
export function buildLibraryIndex(
  entries: LibraryEntry[],
  actorWorks: ActorWorksCacheEntry[] = [],
  customActorMerges: readonly CustomActorMergeGroup[] = [],
): LibraryIndex {
  const entryMap = new Map<string, LibraryEntry>()
  const entryIndexMap = new Map<string, number>()
  const entryByAvKey = new Map<string, string>()
  const seed = getStaticActorSeed()
  const aliasToCanonical = new Map(seed.aliasToCanonical)
  const preferredNames = new Map(seed.preferredNames)
  const knownAliases = new Map<string, Set<string>>()
  seed.knownAliases.forEach((aliases, key) => {
    knownAliases.set(key, new Set(aliases))
  })

  const cleanedNameCache = new Map<string, string>()
  const variantsCache = new Map<string, string[]>()
  const resolvedKeyCache = new Map<string, string>()

  function cachedCleanActorName(name: string): string {
    const cached = cleanedNameCache.get(name)
    if (cached !== undefined)
      return cached
    const cleaned = cleanActorName(name)
    cleanedNameCache.set(name, cleaned)
    return cleaned
  }

  function cachedExtractActorNameVariants(name: string): string[] {
    const cached = variantsCache.get(name)
    if (cached)
      return cached
    const variants = extractActorNameVariants(name)
    variantsCache.set(name, variants)
    return variants
  }

  function resolveActorKey(name: string): string {
    const cached = resolvedKeyCache.get(name)
    if (cached !== undefined)
      return cached
    const norm = normalizeNameKey(name)
    if (!norm) {
      resolvedKeyCache.set(name, '')
      return ''
    }
    const resolved = aliasToCanonical.get(norm) ?? norm
    resolvedKeyCache.set(name, resolved)
    return resolved
  }

  actorWorks.forEach((item) => {
    const cleanedKeyInput = cachedCleanActorName(item.actorKey || item.name)
    const canonicalKey = normalizeNameKey(cleanedKeyInput)
    if (!canonicalKey)
      return

    const cleanedItemName = cachedCleanActorName(item.name)
    if (cleanedItemName && !preferredNames.has(canonicalKey))
      preferredNames.set(canonicalKey, cleanedItemName)

    aliasToCanonical.set(canonicalKey, canonicalKey)
    const names = [cleanedItemName, ...item.aliases.map(alias => cachedCleanActorName(alias))].filter(Boolean)
    names.forEach((name) => {
      addSetValue(knownAliases, canonicalKey, name)
      const norm = normalizeNameKey(name)
      if (norm && !aliasToCanonical.has(norm))
        aliasToCanonical.set(norm, canonicalKey)
    })
  })

  for (const group of customActorMerges) {
    const cleanedCanonical = cachedCleanActorName(group.canonical)
    const canonicalKey = normalizeNameKey(cleanedCanonical)
    if (!cleanedCanonical || !canonicalKey)
      continue

    const groupNames = [
      cleanedCanonical,
      ...group.aliases.map(alias => cachedCleanActorName(alias)),
    ].filter(Boolean)

    const absorbedKeys = new Set<string>()
    for (const name of groupNames) {
      const norm = normalizeNameKey(name)
      const existingCanonical = norm ? aliasToCanonical.get(norm) : undefined
      if (existingCanonical && existingCanonical !== canonicalKey)
        absorbedKeys.add(existingCanonical)
    }

    if (absorbedKeys.size > 0) {
      aliasToCanonical.forEach((targetKey, normKey) => {
        if (absorbedKeys.has(targetKey))
          aliasToCanonical.set(normKey, canonicalKey)
      })
      for (const oldKey of absorbedKeys) {
        preferredNames.delete(oldKey)
        knownAliases.get(oldKey)?.forEach(alias => addSetValue(knownAliases, canonicalKey, alias))
        knownAliases.delete(oldKey)
      }
    }

    preferredNames.set(canonicalKey, cleanedCanonical)
    aliasToCanonical.set(canonicalKey, canonicalKey)
    for (const name of groupNames) {
      addSetValue(knownAliases, canonicalKey, name)
      const norm = normalizeNameKey(name)
      if (norm)
        aliasToCanonical.set(norm, canonicalKey)
    }
  }

  const byActorKey = new Map<string, Set<string>>()
  const byCinemaActor = new Map<string, Set<string>>()
  const nameCountsByKey = new Map<string, Map<string, number>>()
  const rawAliasesByKey = new Map<string, Set<string>>()
  const avatarByKey = new Map<string, string>()
  const sexVotesByKey = new Map<string, { female: number, male: number }>()
  const actorKeysByMedia = new Map<string, Set<string>>()

  const byGenre = new Map<string, Set<string>>()
  const byYear = new Map<number, Set<string>>()
  const byDirector = new Map<string, Set<string>>()
  const byPublisher = new Map<string, Set<string>>()
  const byUncensored = new Map<UncensoredKind, Set<string>>()
  const byDriveLabel = new Map<string, Set<string>>()
  const byAutoTag = new Map<AutoTagId, Set<string>>()
  const driveLabelMeta = new Map<string, { id: string, name: string, color?: string }>()
  const workTitleByMediaKey = new Map<string, string>()

  entries.forEach((entry, index) => {
    entryMap.set(entry.mediaKey, entry)
    entryIndexMap.set(entry.mediaKey, index)
    if (entry.mediaKey.startsWith('jav:'))
      entryByAvKey.set(entry.mediaKey.slice(4), entry.mediaKey)
    if (entry.externalId) {
      const normalizedAv = normalizeAvNumber(entry.externalId)
      if (normalizedAv)
        entryByAvKey.set(normalizedAv, entry.mediaKey)
    }

    entry.driveLabels.forEach((label) => {
      const key = label.id || label.name
      if (!key)
        return
      addToIndex(byDriveLabel, key, entry.mediaKey)
      if (!driveLabelMeta.has(key)) {
        driveLabelMeta.set(key, {
          id: key,
          name: label.name || key,
          ...(label.color ? { color: label.color } : {}),
        })
      }
    })

    if (entry.uncensoredKind)
      addToIndex(byUncensored, entry.uncensoredKind, entry.mediaKey)

    detectEntryAutoTags(entry).forEach(tagId => addToIndex(byAutoTag, tagId, entry.mediaKey))

    if (!entry.meta)
      return

    if (entry.kind === 'movie' || entry.kind === 'tv') {
      entry.meta.actors.forEach((actor) => {
        const rawName = cachedCleanActorName(actor.name)
        if (!rawName)
          return
        const key = normalizeNameKey(rawName)
        if (key)
          addToIndex(byCinemaActor, key, entry.mediaKey)
      })
    }
    else {
      entry.meta.actors.forEach((actor) => {
        const rawName = cachedCleanActorName(actor.name)
        if (!rawName)
          return
        const key = resolveActorKey(rawName)
        if (!key)
          return

        addToIndex(byActorKey, key, entry.mediaKey)
        addSetValue(actorKeysByMedia, entry.mediaKey, key)
        addSetValue(rawAliasesByKey, key, rawName)
        cachedExtractActorNameVariants(actor.name).forEach((variant) => {
          addSetValue(rawAliasesByKey, key, variant)
        })

        const counts = nameCountsByKey.get(key) ?? new Map<string, number>()
        counts.set(rawName, (counts.get(rawName) ?? 0) + 1)
        nameCountsByKey.set(key, counts)

        if (actor.avatarUrl && !avatarByKey.has(key))
          avatarByKey.set(key, actor.avatarUrl)

        if (actor.sex === 1 || actor.sex === 0) {
          const votes = sexVotesByKey.get(key) ?? { female: 0, male: 0 }
          if (actor.sex === 1)
            votes.female += 1
          else
            votes.male += 1
          sexVotesByKey.set(key, votes)
        }
      })
    }

    entry.meta.genres.forEach(genre => addToIndex(byGenre, genre, entry.mediaKey))
    entry.meta.directors.forEach(director => addToIndex(byDirector, director, entry.mediaKey))
    const publisherName = (entry.meta.publisher || entry.meta.studio)?.trim()
    if (publisherName)
      addToIndex(byPublisher, publisherName, entry.mediaKey)
    if (entry.meta.year)
      addToIndex(byYear, entry.meta.year, entry.mediaKey)
  })

  actorWorks.forEach((item) => {
    const canonicalKey = resolveActorKey(cachedCleanActorName(item.actorKey || item.name))
    if (!canonicalKey)
      return

    const actorNames = [cachedCleanActorName(item.name), ...item.aliases.map(name => cachedCleanActorName(name))].filter(Boolean)
    item.avNumbers.forEach((av) => {
      const avKey = normalizeAvNumber(av)
      const mediaKey = avKey ? entryByAvKey.get(avKey) : undefined
      if (!mediaKey)
        return

      addToIndex(byActorKey, canonicalKey, mediaKey)
      addSetValue(actorKeysByMedia, mediaKey, canonicalKey)
      actorNames.forEach((name) => {
        addSetValue(rawAliasesByKey, canonicalKey, name)
      })
      const workTitle = item.workTitles?.[avKey] || item.workTitles?.[av]
      const trimmedTitle = workTitle?.trim()
      if (trimmedTitle && !workTitleByMediaKey.has(mediaKey))
        workTitleByMediaKey.set(mediaKey, trimmedTitle)
    })
  })

  const byActor = new Map<string, Set<string>>()
  const allNamesByKey = new Map<string, string[]>()
  const actorStats: ActorFacetStat[] = Array.from(byActorKey.entries()).map(([key, keys]) => {
    const displayName = pickActorDisplayName(key, preferredNames, nameCountsByKey.get(key))
    byActor.set(displayName, keys)

    const aliasSet = new Set<string>()
    rawAliasesByKey.get(key)?.forEach((alias) => {
      if (alias !== displayName)
        aliasSet.add(alias)
    })
    knownAliases.get(key)?.forEach((alias) => {
      if (alias !== displayName)
        aliasSet.add(alias)
    })
    const aliases = Array.from(aliasSet)
    allNamesByKey.set(key, [displayName, ...aliases])

    let scrapedCount = 0
    let markedCount = 0
    let totalSize = 0
    let latestMtime = 0
    keys.forEach((mediaKey) => {
      const item = entryMap.get(mediaKey)
      if (!item)
        return
      if (item.meta !== null)
        scrapedCount += 1
      if (item.markerCount > 0)
        markedCount += 1
      totalSize += item.totalSize
      if (item.latestMtime > latestMtime)
        latestMtime = item.latestMtime
    })

    const votes = sexVotesByKey.get(key)
    const resolvedSex: 0 | 1 | undefined = votes
      ? (votes.female >= votes.male ? 1 : 0)
      : undefined

    return {
      key,
      name: displayName,
      count: keys.size,
      aliases,
      scrapedCount,
      markedCount,
      totalSize,
      latestMtime,
      ...(avatarByKey.get(key) ? { avatarUrl: avatarByKey.get(key) } : {}),
      ...(resolvedSex !== undefined ? { sex: resolvedSex } : {}),
    }
  }).sort((a, b) => b.count - a.count || b.latestMtime - a.latestMtime || a.name.localeCompare(b.name, 'zh-CN'))

  function getMediaActorSearchNames(mediaKey: string): Set<string> | undefined {
    const keys = actorKeysByMedia.get(mediaKey)
    if (!keys || keys.size === 0)
      return undefined
    const names = new Set<string>()
    keys.forEach((key) => {
      allNamesByKey.get(key)?.forEach(name => names.add(name))
    })
    return names
  }

  const actors: FacetCount[] = actorStats.map(stat => ({ name: stat.name, count: stat.count }))
  const genres = toFacetCounts(byGenre)
  const directors = toFacetCounts(byDirector)
  const publishers = toFacetCounts(byPublisher)
  const years = Array.from(byYear.entries())
    .map(([year, keys]) => ({ year, count: keys.size }))
    .sort((a, b) => b.year - a.year)
  const driveLabels: DriveLabelFacetCount[] = Array.from(byDriveLabel.entries())
    .map(([key, keys]) => {
      const meta = driveLabelMeta.get(key)
      return {
        id: key,
        name: meta?.name ?? key,
        ...(meta?.color ? { color: meta.color } : {}),
        count: keys.size,
      }
    })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))

  const autoTags: AutoTagFacetCount[] = AUTO_TAG_DEFINITIONS.reduce<AutoTagFacetCount[]>((acc, def) => {
    const count = byAutoTag.get(def.id)?.size ?? 0
    if (count > 0)
      acc.push({ ...def, count })
    return acc
  }, [])

  const QUERY_CACHE_LIMIT = 32
  const queryCache = new Map<string, LibraryEntry[]>()
  const excludeKeyIds = new WeakMap<ReadonlySet<string>, number>()
  const orderMapIds = new WeakMap<ReadonlyMap<string, number>, number>()
  let nextExcludeKeyId = 1
  let nextOrderMapId = 1

  function getExcludeKeysCacheToken(set?: ReadonlySet<string>): string {
    if (!set || set.size === 0)
      return '0'
    let id = excludeKeyIds.get(set)
    if (id === undefined) {
      id = nextExcludeKeyId++
      excludeKeyIds.set(set, id)
    }
    return `${id}:${set.size}`
  }

  function getOrderMapCacheToken(map?: ReadonlyMap<string, number>): string {
    if (!map || map.size === 0)
      return '0'
    let id = orderMapIds.get(map)
    if (id === undefined) {
      id = nextOrderMapId++
      orderMapIds.set(map, id)
    }
    return `${id}:${map.size}`
  }

  function buildQueryCacheKey(filter: LibraryFilterState, options?: LibraryQueryOptions): string | null {
    if (filter.keyword.trim())
      return null
    const adOpts = options?.adFilterOptions
    return JSON.stringify([
      filter.view,
      filter.actor ?? '',
      filter.genre ?? '',
      filter.director ?? '',
      filter.publisher ?? '',
      filter.year ?? '',
      filter.driveLabel ?? '',
      filter.autoTag ?? '',
      filter.scrapeStatus,
      filter.recentDays ?? '',
      filter.onlyStarred,
      filter.onlyMarked,
      Boolean(filter.onlyLtx),
      Boolean(filter.onlyUncensored),
      filter.uncensoredKind ?? '',
      filter.sortBy,
      filter.sortAsc,
      options?.includeKeys ? getExcludeKeysCacheToken(options.includeKeys) : 'all',
      getOrderMapCacheToken(options?.playlistOrderMap),
      getOrderMapCacheToken(options?.historyOrderMap),
      getExcludeKeysCacheToken(options?.excludeKeys),
      Boolean(options?.hideAdVideos),
      adOpts?.maxDurationSec ?? '',
      adOpts?.maxSizeMB ?? '',
      adOpts?.matchMode ?? '',
    ])
  }

  function query(filter: LibraryFilterState, options?: LibraryQueryOptions): LibraryEntry[] {
    const cacheKey = buildQueryCacheKey(filter, options)
    if (cacheKey) {
      const cached = queryCache.get(cacheKey)
      if (cached) {
        queryCache.delete(cacheKey)
        queryCache.set(cacheKey, cached)
        return cached
      }
    }

    const facetSets: Array<ReadonlySet<string> | undefined> = []
    if (options?.includeKeys)
      facetSets.push(options.includeKeys)
    if (filter.actor) {
      if (filter.view === 'cinema') {
        const cinemaKey = normalizeNameKey(cachedCleanActorName(filter.actor))
        facetSets.push(cinemaKey ? byCinemaActor.get(cinemaKey) : undefined)
      }
      else if (filter.view.startsWith('playlist:') || filter.view === 'starred' || filter.view === 'marked' || filter.view === 'history') {
        const merged = new Set<string>()
        const avSet = byActor.get(filter.actor) ?? byActorKey.get(resolveActorKey(filter.actor))
        avSet?.forEach(key => merged.add(key))
        const cinemaKey = normalizeNameKey(cachedCleanActorName(filter.actor))
        const cinemaSet = cinemaKey ? byCinemaActor.get(cinemaKey) : undefined
        cinemaSet?.forEach(key => merged.add(key))
        facetSets.push(merged)
      }
      else {
        facetSets.push(byActor.get(filter.actor) ?? byActorKey.get(resolveActorKey(filter.actor)))
      }
    }
    if (filter.genre)
      facetSets.push(byGenre.get(filter.genre))
    if (filter.director)
      facetSets.push(byDirector.get(filter.director))
    if (filter.publisher)
      facetSets.push(byPublisher.get(filter.publisher))
    if (filter.year !== undefined)
      facetSets.push(byYear.get(filter.year))
    if (filter.driveLabel)
      facetSets.push(byDriveLabel.get(filter.driveLabel))
    if (filter.autoTag)
      facetSets.push(byAutoTag.get(filter.autoTag))
    if (filter.uncensoredKind)
      facetSets.push(byUncensored.get(filter.uncensoredKind))
    if (filter.onlyLtx)
      facetSets.push(byUncensored.get('ltx'))

    const candidateKeys = intersectSets(facetSets)
    const candidates = candidateKeys
      ? Array.from(candidateKeys).map(key => entryMap.get(key)).filter((item): item is LibraryEntry => Boolean(item))
      : entries

    const keyword = filter.keyword.trim().toLowerCase()
    const keywordMatcher = createKeywordMatcher(filter.keyword)
    const recentCutoffSec = filter.recentDays
      ? Math.floor(Date.now() / 1000) - filter.recentDays * 86400
      : 0
    const filtered = candidates.filter((entry) => {
      if (options?.excludeKeys?.has(entry.mediaKey))
        return false
      if (options?.hideAdVideos && isAdLibraryEntry(entry, options.adFilterOptions))
        return false
      if (filter.view.startsWith('playlist:') || filter.view === 'history') {
        if (!options?.includeKeys?.has(entry.mediaKey))
          return false
      }
      else {
        if (filter.view === 'all' && (entry.kind === 'movie' || entry.kind === 'tv' || entry.collectionScope === 'cinema' || Boolean(entry.sectionId)))
          return false
        if (filter.view === 'cinema' && (Boolean(entry.sectionId) || (entry.kind !== 'movie' && entry.kind !== 'tv' && entry.collectionScope !== 'cinema')))
          return false
        if (filter.view.startsWith('section:')) {
          const targetSectionId = filter.view.slice('section:'.length)
          if (entry.sectionId !== targetSectionId)
            return false
        }
      }
      if ((filter.view === 'starred' || filter.onlyStarred) && !entry.starred)
        return false
      if ((filter.view === 'marked' || filter.onlyMarked) && entry.markerCount <= 0)
        return false
      if (filter.onlyLtx && !entry.isLtx)
        return false
      if (filter.onlyUncensored && !entry.uncensoredKind)
        return false
      if (filter.scrapeStatus === 'scraped' && entry.meta === null)
        return false
      if (filter.scrapeStatus === 'unscraped' && entry.meta !== null)
        return false
      if (recentCutoffSec > 0) {
        const mtimeSec = entry.latestMtime > 1e12
          ? Math.floor(entry.latestMtime / 1000)
          : entry.latestMtime
        if (mtimeSec < recentCutoffSec)
          return false
      }
      if (keyword && !keywordMatcher(entry, getMediaActorSearchNames(entry.mediaKey), options, workTitleByMediaKey.get(entry.mediaKey)))
        return false
      return true
    })

    const sorted = filtered.sort((a, b) => compareEntries(a, b, filter, options?.playlistOrderMap, options?.historyOrderMap))
    if (cacheKey) {
      queryCache.set(cacheKey, sorted)
      while (queryCache.size > QUERY_CACHE_LIMIT) {
        const oldestKey = queryCache.keys().next().value
        if (oldestKey === undefined)
          break
        queryCache.delete(oldestKey)
      }
    }
    return sorted
  }

  function patchEntry(nextEntry: LibraryEntry): boolean {
    const index = entryIndexMap.get(nextEntry.mediaKey)
    if (index === undefined)
      return false
    entries[index] = nextEntry
    entryMap.set(nextEntry.mediaKey, nextEntry)
    queryCache.clear()
    return true
  }

  return {
    entries,
    entryMap,
    byActor,
    byGenre,
    byYear,
    byDirector,
    byPublisher,
    byUncensored,
    byDriveLabel,
    byAutoTag,
    actors,
    actorStats,
    genres,
    years,
    directors,
    publishers,
    driveLabels,
    autoTags,
    workTitleByMediaKey,
    query,
    patchEntry,
  }
}
