import type { ScrapeResult } from './scraperRegistry'
import type { MediaActor, UnifiedMediaMeta } from './types'
import { CacheCore } from '@115master/shared'
import { getTmdbLanguage, resolveScrapeLocale } from '@/i18n'
import { STORE_NAME } from '@/utils/cache/const'
import { readAllCacheEntries } from '@/utils/cache/readAllEntries'
import { appLogger } from '@/utils/logger'
import { GMRequest } from '@/utils/request/gmRequest'
import { userSettings } from '@/utils/userSettings'
import { buildCinemaSearchQueries, parseCinemaTitle } from './cinemaTitleParser'
import { PROTECTED_FOLDER_NAMES } from './protectedFolders'

const logger = appLogger.sub('CinemaScraper')
const gm = new GMRequest()

const CINEMA_STORE_NAME = 'cinema_meta_v1'
export const CINEMA_META_SCHEMA_VERSION = 2
export const DEFAULT_TMDB_API_BASE = 'https://115masterfusion-tmdb-img.xyzpark.com/3'
export const DEFAULT_TMDB_IMAGE_BASE = 'https://115masterfusion-tmdb-img.xyzpark.com/t/p'
const LEGACY_TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p'
const DOUBAN_SUGGEST_URL = 'https://movie.douban.com/j/subject_suggest'
const DOUBAN_ABSTRACT_URL = 'https://movie.douban.com/j/subject_abstract'
const DOUBAN_SUBJECT_BASE = 'https://movie.douban.com/subject'
const CINEMA_REQUEST_TIMEOUT_MS = 10000

class CinemaMetaCache extends CacheCore<UnifiedMediaMeta> {
  constructor() {
    super({
      name: STORE_NAME,
      storeName: CINEMA_STORE_NAME,
      enableQuotaManagement: false,
      logger: appLogger.sub('CinemaMetaCache'),
    })
  }
}

export const cinemaCache = new CinemaMetaCache()

/** 将历史缓存中的官方 TMDB 图片地址规范化为内置加速代理地址 */
export function normalizeTmdbImageUrl(url?: string): string | undefined {
  const trimmed = url?.trim()
  if (!trimmed)
    return undefined
  if (trimmed.startsWith(`${LEGACY_TMDB_IMAGE_BASE}/`))
    return `${DEFAULT_TMDB_IMAGE_BASE}${trimmed.slice(LEGACY_TMDB_IMAGE_BASE.length)}`
  return trimmed
}

/** 读取本地全部院线影视缓存元数据 */
export async function readAllCachedCinemaMeta(): Promise<Map<string, UnifiedMediaMeta>> {
  const result = new Map<string, UnifiedMediaMeta>()
  try {
    const entries = await readAllCacheEntries(cinemaCache)
    for (const [, entry] of entries) {
      const meta = entry?.value
      if (meta?.mediaKey && meta.title) {
        const normalizedActors = meta.actors?.map(actor => ({
          ...actor,
          ...(actor.avatarUrl ? { avatarUrl: normalizeTmdbImageUrl(actor.avatarUrl) } : {}),
        }))
        result.set(meta.mediaKey, {
          ...meta,
          ...(meta.coverUrl ? { coverUrl: normalizeTmdbImageUrl(meta.coverUrl) } : {}),
          ...(meta.posterUrl ? { posterUrl: normalizeTmdbImageUrl(meta.posterUrl) } : {}),
          ...(meta.backdropUrl ? { backdropUrl: normalizeTmdbImageUrl(meta.backdropUrl) } : {}),
          ...(normalizedActors ? { actors: normalizedActors } : {}),
        })
      }
    }
  }
  catch (error) {
    logger.warn('读取本地院线影视元数据缓存失败', error)
  }
  return result
}

/** 持久化单条院线影视元数据 */
export async function saveCinemaMeta(meta: UnifiedMediaMeta): Promise<void> {
  await cinemaCache.set(meta.mediaKey, meta)
}

/** 解析生效的 TMDB API 基址（支持可选自定义反代 URL，未配置或非法时回退官方地址） */
export function resolveTmdbApiBase(proxyUrl?: string): string {
  const trimmed = proxyUrl?.trim() ?? ''
  if (!trimmed)
    return DEFAULT_TMDB_API_BASE
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
      return DEFAULT_TMDB_API_BASE
    const clean = trimmed.replace(/\/+$/, '')
    return clean.endsWith('/3') ? clean : `${clean}/3`
  }
  catch {
    return DEFAULT_TMDB_API_BASE
  }
}

interface TmdbSearchCandidate {
  id?: number
  title?: string
  name?: string
  original_title?: string
  original_name?: string
  overview?: string
  poster_path?: string
  backdrop_path?: string
  release_date?: string
  first_air_date?: string
  vote_average?: number
}

interface TmdbSearchResponse {
  results?: TmdbSearchCandidate[]
}

interface TmdbDetailResponse {
  id?: number
  title?: string
  name?: string
  original_title?: string
  original_name?: string
  overview?: string
  poster_path?: string
  backdrop_path?: string
  release_date?: string
  first_air_date?: string
  runtime?: number
  episode_run_time?: number[]
  vote_average?: number
  production_countries?: Array<{ iso_3166_1?: string, name?: string }>
  origin_country?: string[]
  genres?: Array<{ name?: string }>
  credits?: {
    cast?: Array<{
      name?: string
      profile_path?: string
      gender?: number
    }>
    crew?: Array<{
      name?: string
      job?: string
    }>
  }
}

const regionDisplayNamesCache = new Map<string, Intl.DisplayNames | null>()

function getRegionDisplayNames(tmdbLang: string): Intl.DisplayNames | null {
  if (regionDisplayNamesCache.has(tmdbLang))
    return regionDisplayNamesCache.get(tmdbLang) ?? null
  let instance: Intl.DisplayNames | null = null
  try {
    instance = new Intl.DisplayNames([tmdbLang], { type: 'region' })
  }
  catch {
    instance = null
  }
  regionDisplayNamesCache.set(tmdbLang, instance)
  return instance
}

const COUNTRY_NAME_ALIASES: Record<string, string> = {
  中国香港特别行政区: '中国香港',
  中国澳门特别行政区: '中国澳门',
  台湾: '中国台湾',
}

function normalizeCountryName(raw: string, tmdbLang = 'zh-CN'): string {
  const trimmed = raw.trim()
  if (!trimmed)
    return ''
  return tmdbLang === 'zh-CN' ? (COUNTRY_NAME_ALIASES[trimmed] ?? trimmed) : trimmed
}

function resolveIsoCountryName(code?: string, fallbackName?: string, tmdbLang = getTmdbLanguage()): string {
  const iso = code?.trim().toUpperCase()
  const displayNames = getRegionDisplayNames(tmdbLang)
  if (iso && /^[A-Z]{2}$/.test(iso) && displayNames) {
    try {
      const localized = displayNames.of(iso)
      if (localized && localized.toUpperCase() !== iso)
        return normalizeCountryName(localized, tmdbLang)
    }
    catch {
      // 忽略无效地区码，回退原始名称
    }
  }
  return normalizeCountryName(fallbackName || iso || '', tmdbLang)
}

function extractTmdbCountries(detail?: TmdbDetailResponse): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  const push = (name: string) => {
    if (!name || seen.has(name))
      return
    seen.add(name)
    result.push(name)
  }

  for (const item of detail?.production_countries ?? [])
    push(resolveIsoCountryName(item.iso_3166_1, item.name))

  if (result.length === 0) {
    for (const code of detail?.origin_country ?? [])
      push(resolveIsoCountryName(code))
  }

  return result
}

function parseDoubanCountries(raw?: string): string[] {
  if (!raw)
    return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const part of raw.split(/[/／,，、]+/)) {
    const normalized = normalizeCountryName(part)
    if (!normalized || seen.has(normalized))
      continue
    seen.add(normalized)
    result.push(normalized)
  }
  return result
}

function extractDoubanHtmlCountries(html: string): string[] {
  const match = html.match(/<span[^>]*class=["']pl["'][^>]*>\s*制片国家\/地区\s*[:：]\s*<\/span>\s*([^<\n]+)/i)
  return parseDoubanCountries(match?.[1])
}

function isTmdbBearerToken(key: string): boolean {
  return key.length > 40 || key.startsWith('eyJ')
}

async function tmdbFetchJson<T>(
  apiBase: string,
  path: string,
  params: Record<string, string>,
  apiKey: string,
): Promise<{ status: number, data?: T }> {
  const trimmedKey = apiKey.trim()
  const isBearer = trimmedKey ? isTmdbBearerToken(trimmedKey) : false
  const queryParams = trimmedKey && !isBearer ? { ...params, api_key: trimmedKey } : params
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(isBearer ? { Authorization: `Bearer ${trimmedKey}` } : {}),
  }

  const response = await gm.get(`${apiBase}${path}`, {
    params: queryParams,
    headers,
    timeout: CINEMA_REQUEST_TIMEOUT_MS,
  })
  if (response.status !== 200)
    return { status: response.status }
  return { status: 200, data: await response.json() as T }
}

async function scrapeFromTmdb(params: {
  mediaKey: string
  title: string
  queries: string[]
  year?: number
  mediaType: 'movie' | 'tv'
  apiKey: string
  apiBase: string
}): Promise<{ meta: UnifiedMediaMeta | null, rateLimited?: boolean, error?: string }> {
  const { mediaKey, title, queries, year, mediaType, apiKey, apiBase } = params
  const tmdbLang = getTmdbLanguage()
  let resolvedType: 'movie' | 'tv' = mediaType
  let candidate: TmdbSearchCandidate | undefined

  for (const query of queries) {
    const searchParams: Record<string, string> = {
      query,
      language: tmdbLang,
      include_adult: 'false',
      ...(year ? { [mediaType === 'tv' ? 'first_air_date_year' : 'year']: String(year) } : {}),
    }

    let searchRes = await tmdbFetchJson<TmdbSearchResponse>(apiBase, `/search/${mediaType}`, searchParams, apiKey)
    if (searchRes.status === 429)
      return { meta: null, rateLimited: true, error: 'TMDB 请求过于频繁 (HTTP 429)' }
    if (searchRes.status === 503)
      return { meta: null, error: '内置 TMDB 代理暂未配置密钥 (HTTP 503)' }
    if (searchRes.status === 401 || searchRes.status === 403)
      return { meta: null, error: 'TMDB API Key 无效或已失效' }
    if (searchRes.status !== 200)
      return { meta: null, error: `TMDB 搜索失败 (HTTP ${searchRes.status})` }

    candidate = searchRes.data?.results?.[0]
    if (!candidate && year) {
      const retryParams = { query, language: tmdbLang, include_adult: 'false' }
      searchRes = await tmdbFetchJson<TmdbSearchResponse>(apiBase, `/search/${mediaType}`, retryParams, apiKey)
      candidate = searchRes.data?.results?.[0]
    }
    if (!candidate) {
      const altType: 'movie' | 'tv' = mediaType === 'movie' ? 'tv' : 'movie'
      const altRes = await tmdbFetchJson<TmdbSearchResponse>(apiBase, `/search/${altType}`, {
        query,
        language: tmdbLang,
        include_adult: 'false',
      }, apiKey)
      if (altRes.data?.results?.[0]) {
        candidate = altRes.data.results[0]
        resolvedType = altType
      }
    }

    if (candidate?.id)
      break
  }

  if (!candidate?.id)
    return { meta: null }

  const detailRes = await tmdbFetchJson<TmdbDetailResponse>(
    apiBase,
    `/${resolvedType}/${candidate.id}`,
    { language: tmdbLang, append_to_response: 'credits' },
    apiKey,
  )
  const detail = detailRes.data
  const resolvedTitle = detail?.title || detail?.name || candidate.title || candidate.name || title
  const releaseDate = detail?.release_date || detail?.first_air_date || candidate.release_date || candidate.first_air_date
  const parsedYear = releaseDate ? Number(releaseDate.slice(0, 4)) : undefined
  const posterPath = detail?.poster_path || candidate.poster_path
  const backdropPath = detail?.backdrop_path || candidate.backdrop_path
  const posterUrl = posterPath ? `${DEFAULT_TMDB_IMAGE_BASE}/w500${posterPath}` : undefined
  const backdropUrl = backdropPath ? `${DEFAULT_TMDB_IMAGE_BASE}/w1280${backdropPath}` : undefined

  const directors = Array.from(new Set(
    (detail?.credits?.crew ?? [])
      .filter(member => member.job === 'Director' && member.name)
      .map(member => member.name!.trim()),
  ))

  const actors: MediaActor[] = (detail?.credits?.cast ?? [])
    .filter(cast => Boolean(cast.name?.trim()))
    .slice(0, 12)
    .map(cast => ({
      name: cast.name!.trim(),
      ...(cast.profile_path ? { avatarUrl: `${DEFAULT_TMDB_IMAGE_BASE}/w185${cast.profile_path}` } : {}),
      ...(cast.gender === 1 ? { sex: 1 as const } : cast.gender === 2 ? { sex: 0 as const } : {}),
    }))

  const genres = (detail?.genres ?? [])
    .map(g => g.name?.trim() ?? '')
    .filter(Boolean)

  const duration = detail?.runtime ?? detail?.episode_run_time?.[0]
  const rawRating = detail?.vote_average ?? candidate.vote_average
  const countries = extractTmdbCountries(detail)

  const meta: UnifiedMediaMeta = {
    mediaKey,
    kind: resolvedType,
    externalId: `tmdb:${candidate.id}`,
    title: resolvedTitle,
    originalTitle: detail?.original_title || detail?.original_name || candidate.original_title || candidate.original_name,
    overview: (detail?.overview || candidate.overview || '').trim() || undefined,
    coverUrl: posterUrl,
    posterUrl,
    backdropUrl,
    releaseDate: releaseDate || undefined,
    year: parsedYear && Number.isFinite(parsedYear) ? parsedYear : year,
    ...(countries.length > 0 ? { countries } : {}),
    ...(duration && duration > 0 ? { duration } : {}),
    ...(rawRating && rawRating > 0 ? { rating: Math.round(rawRating * 10) / 10 } : {}),
    directors,
    actors,
    genres,
    source: 'TMDB',
    detailUrl: `https://www.themoviedb.org/${resolvedType}/${candidate.id}`,
    schemaVersion: CINEMA_META_SCHEMA_VERSION,
    updatedAt: Date.now(),
  }

  return { meta }
}

interface DoubanSuggestItem {
  id?: string
  title?: string
  sub_title?: string
  year?: string
  img?: string
  url?: string
  type?: string
}

interface DoubanAbstractSubject {
  id?: string
  title?: string
  rate?: string | number
  url?: string
  is_tv?: boolean
  subtype?: string
  directors?: string[]
  actors?: string[]
  duration?: string
  types?: string[]
  region?: string
  release_year?: string
  short_comment?: {
    content?: string
    author?: string
  }
}

interface DoubanAbstractResponse {
  r?: number
  subject?: DoubanAbstractSubject
}

interface DoubanLdJson {
  name?: string
  image?: string
  datePublished?: string
  description?: string
  genre?: string | string[]
  director?: Array<{ name?: string }> | { name?: string }
  actor?: Array<{ name?: string }> | { name?: string }
  aggregateRating?: { ratingValue?: string | number }
}

function toArray<T>(val: T | T[] | undefined): T[] {
  if (!val)
    return []
  return Array.isArray(val) ? val : [val]
}

function cleanDoubanTitle(raw: string): string {
  return raw
    .replace(/[\u200E\u200F\u202A-\u202E\uFEFF]/g, '')
    .replace(/\s*\(\d{4}\)\s*$/, '')
    .trim()
}

function parseDoubanDuration(raw?: string): number | undefined {
  if (!raw)
    return undefined
  const match = raw.match(/(\d{1,4})\s*分钟/) ?? raw.match(/(\d{1,4})/)
  if (!match)
    return undefined
  const mins = Number(match[1])
  return Number.isFinite(mins) && mins > 0 ? mins : undefined
}

async function scrapeFromDouban(params: {
  mediaKey: string
  queries: string[]
  year?: number
  mediaType: 'movie' | 'tv'
}): Promise<{ meta: UnifiedMediaMeta | null, rateLimited?: boolean, challenge?: boolean, error?: string }> {
  const { mediaKey, queries, year, mediaType } = params
  let matched: DoubanSuggestItem | undefined

  for (const query of queries) {
    const suggestRes = await gm.get(DOUBAN_SUGGEST_URL, {
      params: { q: query },
      headers: { Referer: 'https://movie.douban.com/' },
      timeout: CINEMA_REQUEST_TIMEOUT_MS,
    })

    if (suggestRes.status === 429)
      return { meta: null, rateLimited: true, error: '豆瓣请求过于频繁 (HTTP 429)' }
    if (suggestRes.status === 403)
      return { meta: null, challenge: true, error: '豆瓣触发反爬校验 (HTTP 403)' }
    if (suggestRes.status !== 200)
      return { meta: null, error: `豆瓣搜索失败 (HTTP ${suggestRes.status})` }

    const candidates = await suggestRes.json() as DoubanSuggestItem[]
    if (!Array.isArray(candidates) || candidates.length === 0)
      continue

    const movieCandidates = candidates.filter(item => item.id && item.title)
    if (movieCandidates.length === 0)
      continue

    matched = (year
      ? movieCandidates.find(item => Number(item.year) === year)
      : undefined) ?? movieCandidates[0]!
    break
  }

  if (!matched)
    return { meta: null }

  const subjectId = matched.id!
  const detailUrl = `${DOUBAN_SUBJECT_BASE}/${subjectId}/`
  const fallbackYear = matched.year ? Number(matched.year) : year

  let abstractSubject: DoubanAbstractSubject | null = null
  try {
    const abstractRes = await gm.get(DOUBAN_ABSTRACT_URL, {
      params: { subject_id: subjectId },
      headers: {
        Referer: 'https://movie.douban.com/',
        Accept: 'application/json, text/plain, */*',
      },
      timeout: CINEMA_REQUEST_TIMEOUT_MS,
    })
    if (abstractRes.status === 200) {
      const abstractJson = await abstractRes.json() as DoubanAbstractResponse
      if (abstractJson?.r === 0 && abstractJson.subject)
        abstractSubject = abstractJson.subject
    }
  }
  catch {
    // JSON 接口受限时继续降级尝试 HTML 与 suggest
  }

  let ld: DoubanLdJson | null = null
  let htmlCountries: string[] = []
  const missingCoreFromAbstract = !abstractSubject
    || (!abstractSubject.directors?.length && !abstractSubject.actors?.length && !abstractSubject.types?.length)
  if (missingCoreFromAbstract || !abstractSubject?.region) {
    try {
      const detailRes = await gm.get(detailUrl, {
        headers: { Referer: 'https://movie.douban.com/' },
        timeout: CINEMA_REQUEST_TIMEOUT_MS,
      })
      if (detailRes.status === 200) {
        const html = await detailRes.text()
        htmlCountries = extractDoubanHtmlCountries(html)
        const ldMatch = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i)
        if (ldMatch?.[1])
          ld = JSON.parse(ldMatch[1].trim()) as DoubanLdJson
      }
    }
    catch {
      // 详情页受限时保留 abstract / suggest 基础信息兜底
    }
  }

  const posterUrl = (ld?.image || matched.img || '').replace(/^http:\/\//i, 'https://') || undefined
  const rawRating = abstractSubject?.rate ?? ld?.aggregateRating?.ratingValue
  const ratingNum = rawRating !== undefined && rawRating !== '' ? Number(rawRating) : Number.NaN
  const releaseDate = ld?.datePublished?.trim() || undefined
  const abstractYear = abstractSubject?.release_year ? Number(abstractSubject.release_year) : Number.NaN
  const parsedYear = releaseDate
    ? Number(releaseDate.slice(0, 4))
    : (Number.isFinite(abstractYear) && abstractYear > 1900 ? abstractYear : fallbackYear)
  const resolvedKind: 'movie' | 'tv' = abstractSubject?.is_tv === true
    ? 'tv'
    : abstractSubject?.is_tv === false
      ? 'movie'
      : mediaType
  const duration = parseDoubanDuration(abstractSubject?.duration)

  const directors = abstractSubject?.directors?.length
    ? abstractSubject.directors.map(d => d.trim()).filter(Boolean)
    : toArray(ld?.director).map(d => d.name?.trim() ?? '').filter(Boolean)

  const actors = (abstractSubject?.actors?.length
    ? abstractSubject.actors.map(name => name.trim()).filter(Boolean)
    : toArray(ld?.actor).map(a => a.name?.trim() ?? '').filter(Boolean))
    .slice(0, 12)
    .map(name => ({ name }))

  const genres = abstractSubject?.types?.length
    ? abstractSubject.types.map(g => g.trim()).filter(Boolean)
    : toArray(ld?.genre).map(g => g.trim()).filter(Boolean)

  const resolvedTitle = cleanDoubanTitle(abstractSubject?.title || ld?.name || matched.title!)
    || matched.title!.trim()
  const regionCountries = parseDoubanCountries(abstractSubject?.region)
  const countries = regionCountries.length > 0 ? regionCountries : htmlCountries

  const meta: UnifiedMediaMeta = {
    mediaKey,
    kind: resolvedKind,
    externalId: `douban:${subjectId}`,
    title: resolvedTitle,
    originalTitle: matched.sub_title?.trim() || undefined,
    overview: ld?.description?.trim() || abstractSubject?.short_comment?.content?.trim() || undefined,
    coverUrl: posterUrl,
    coverReferer: detailUrl,
    posterUrl,
    releaseDate,
    year: parsedYear && Number.isFinite(parsedYear) ? parsedYear : undefined,
    ...(countries.length > 0 ? { countries } : {}),
    ...(duration ? { duration } : {}),
    ...(Number.isFinite(ratingNum) && ratingNum > 0 ? { rating: ratingNum } : {}),
    directors,
    actors,
    genres,
    source: 'Douban',
    detailUrl,
    schemaVersion: CINEMA_META_SCHEMA_VERSION,
    updatedAt: Date.now(),
  }

  return { meta }
}

/**
 * 联网刮削院线影视元数据（优先 TMDB，未配置 Key 或 TMDB 异常/未命中时自动回退豆瓣）
 */
async function scrapeCinemaMetaOnce(params: {
  mediaKey: string
  filename: string
  folderName?: string
  customQuery?: string
  kindHint?: 'movie' | 'tv'
}): Promise<ScrapeResult> {
  const parsed = parseCinemaTitle(params.customQuery?.trim() || params.filename, params.folderName)
  const queries = buildCinemaSearchQueries(parsed)
  if (queries.length === 0)
    return { status: 'not_found' }

  const mediaType = params.kindHint ?? parsed.mediaType
  const apiKey = userSettings.value.tmdbApiKey.trim()
  const apiBase = resolveTmdbApiBase(userSettings.value.tmdbProxyUrl)

  let tmdbFailure: { status: 'rate_limited' | 'network_error', reason: string } | null = null

  try {
    const tmdbResult = await scrapeFromTmdb({
      mediaKey: params.mediaKey,
      title: parsed.title,
      queries,
      year: parsed.year,
      mediaType,
      apiKey,
      apiBase,
    })
    if (tmdbResult.meta) {
      await saveCinemaMeta(tmdbResult.meta)
      return { status: 'ok', meta: tmdbResult.meta }
    }
    if (tmdbResult.rateLimited) {
      tmdbFailure = { status: 'rate_limited', reason: tmdbResult.error ?? 'TMDB 限流' }
    }
    else if (tmdbResult.error) {
      logger.warn('TMDB 刮削异常，自动回退豆瓣', tmdbResult.error)
      tmdbFailure = { status: 'network_error', reason: tmdbResult.error }
    }
  }
  catch (error) {
    const reason = error instanceof Error ? error.message : String(error ?? 'TMDB 请求异常')
    logger.warn('TMDB 请求异常，自动回退豆瓣', reason)
    tmdbFailure = { status: 'network_error', reason }
  }

  const scrapeLocale = resolveScrapeLocale()
  if (scrapeLocale !== 'zh-CN' && scrapeLocale !== 'zh-TW')
    return tmdbFailure ?? { status: 'not_found' }

  try {
    const doubanResult = await scrapeFromDouban({
      mediaKey: params.mediaKey,
      queries,
      year: parsed.year,
      mediaType,
    })
    if (doubanResult.meta) {
      await saveCinemaMeta(doubanResult.meta)
      return { status: 'ok', meta: doubanResult.meta }
    }
    if (doubanResult.rateLimited)
      return { status: 'rate_limited', reason: doubanResult.error ?? '豆瓣限流' }
    if (doubanResult.challenge)
      return { status: 'challenge', reason: doubanResult.error ?? '豆瓣反爬校验' }
    if (doubanResult.error)
      return { status: 'network_error', reason: doubanResult.error }
    if (tmdbFailure)
      return tmdbFailure

    return { status: 'not_found' }
  }
  catch (error) {
    const reason = error instanceof Error ? error.message : String(error ?? '网络异常')
    return { status: 'network_error', reason }
  }
}

/** 文件名刮削未命中时，用父文件夹名再试一次（跳过通用受保护目录与自定义关键词） */
export async function scrapeCinemaMetaDetailed(params: {
  mediaKey: string
  filename: string
  folderName?: string
  customQuery?: string
  kindHint?: 'movie' | 'tv'
}): Promise<ScrapeResult> {
  const first = await scrapeCinemaMetaOnce(params)
  if (first.status !== 'not_found' || params.customQuery?.trim())
    return first
  const folder = params.folderName?.trim()
  if (!folder || PROTECTED_FOLDER_NAMES.has(folder.toLowerCase()))
    return first
  const fromName = parseCinemaTitle(params.filename)
  const fromFolder = parseCinemaTitle(folder)
  if (!fromFolder.normalizedKey || fromFolder.normalizedKey === 'unknown' || fromFolder.normalizedKey === fromName.normalizedKey)
    return first
  return scrapeCinemaMetaOnce({ ...params, filename: folder, folderName: undefined })
}

/** 判断已缓存的院线元数据是否需要按 schemaVersion 补全增量字段 */
export function needsCinemaMetaEnrichment(meta?: UnifiedMediaMeta | null): boolean {
  return Boolean(
    meta
    && (meta.kind === 'movie' || meta.kind === 'tv')
    && (meta.schemaVersion ?? 0) < CINEMA_META_SCHEMA_VERSION,
  )
}

/** 按已有 externalId 直接拉取详情页增量补全缺失字段（跳过搜索阶段） */
export async function enrichCinemaMetaByExternalId(meta: UnifiedMediaMeta): Promise<ScrapeResult> {
  if (meta.kind !== 'movie' && meta.kind !== 'tv')
    return { status: 'not_found' }

  const tmdbMatch = meta.externalId.match(/^tmdb:(\d+)$/)
  if (tmdbMatch) {
    const tmdbId = tmdbMatch[1]!
    const apiKey = userSettings.value.tmdbApiKey.trim()
    const apiBase = resolveTmdbApiBase(userSettings.value.tmdbProxyUrl)
    try {
      const detailRes = await tmdbFetchJson<TmdbDetailResponse>(
        apiBase,
        `/${meta.kind}/${tmdbId}`,
        { language: getTmdbLanguage(), append_to_response: 'credits' },
        apiKey,
      )
      if (detailRes.status === 429)
        return { status: 'rate_limited', reason: 'TMDB 请求过于频繁 (HTTP 429)' }
      if (detailRes.status !== 200 || !detailRes.data)
        return { status: 'network_error', reason: `TMDB 详情补全失败 (HTTP ${detailRes.status})` }

      const countries = extractTmdbCountries(detailRes.data)
      const updated: UnifiedMediaMeta = {
        ...meta,
        ...(countries.length > 0 ? { countries } : {}),
        schemaVersion: CINEMA_META_SCHEMA_VERSION,
        updatedAt: Date.now(),
      }
      await saveCinemaMeta(updated)
      return { status: 'ok', meta: updated }
    }
    catch (error) {
      const reason = error instanceof Error ? error.message : String(error ?? 'TMDB 请求异常')
      return { status: 'network_error', reason }
    }
  }

  const doubanMatch = meta.externalId.match(/^douban:(\d+)$/)
  if (doubanMatch) {
    const subjectId = doubanMatch[1]!
    let countries: string[] = []
    let hitRateLimit = false
    let hitChallenge = false

    try {
      const abstractRes = await gm.get(DOUBAN_ABSTRACT_URL, {
        params: { subject_id: subjectId },
        headers: {
          Referer: 'https://movie.douban.com/',
          Accept: 'application/json, text/plain, */*',
        },
        timeout: CINEMA_REQUEST_TIMEOUT_MS,
      })
      if (abstractRes.status === 429) {
        hitRateLimit = true
      }
      else if (abstractRes.status === 403) {
        hitChallenge = true
      }
      else if (abstractRes.status === 200) {
        const abstractJson = await abstractRes.json() as DoubanAbstractResponse
        if (abstractJson?.r === 0 && abstractJson.subject)
          countries = parseDoubanCountries(abstractJson.subject.region)
      }
    }
    catch {
      // abstract 受限时继续尝试详情页 HTML
    }

    if (hitRateLimit)
      return { status: 'rate_limited', reason: '豆瓣请求过于频繁 (HTTP 429)' }
    if (hitChallenge)
      return { status: 'challenge', reason: '豆瓣触发反爬校验 (HTTP 403)' }

    if (countries.length === 0) {
      try {
        const detailRes = await gm.get(`${DOUBAN_SUBJECT_BASE}/${subjectId}/`, {
          headers: { Referer: 'https://movie.douban.com/' },
          timeout: CINEMA_REQUEST_TIMEOUT_MS,
        })
        if (detailRes.status === 429)
          return { status: 'rate_limited', reason: '豆瓣请求过于频繁 (HTTP 429)' }
        if (detailRes.status === 403)
          return { status: 'challenge', reason: '豆瓣触发反爬校验 (HTTP 403)' }
        if (detailRes.status === 200)
          countries = extractDoubanHtmlCountries(await detailRes.text())
      }
      catch (error) {
        const reason = error instanceof Error ? error.message : String(error ?? '豆瓣请求异常')
        return { status: 'network_error', reason }
      }
    }

    const updated: UnifiedMediaMeta = {
      ...meta,
      ...(countries.length > 0 ? { countries } : {}),
      schemaVersion: CINEMA_META_SCHEMA_VERSION,
      updatedAt: Date.now(),
    }
    await saveCinemaMeta(updated)
    return { status: 'ok', meta: updated }
  }

  return { status: 'not_found' }
}

export interface TmdbPersonAvatarCandidate {
  name: string
  url: string
  knownForDepartment?: string
}

interface TmdbPersonSearchResponse {
  results?: Array<{
    id?: number
    name?: string
    profile_path?: string
    known_for_department?: string
  }>
}

/** 通过 TMDB `/search/person` 搜索院线影视演员头像候选 */
export async function searchTmdbPersonAvatars(query: string): Promise<TmdbPersonAvatarCandidate[]> {
  const trimmed = query.trim()
  if (!trimmed)
    return []

  const apiBase = resolveTmdbApiBase(userSettings.value.tmdbProxyUrl)
  const apiKey = userSettings.value.tmdbApiKey?.trim() ?? ''

  try {
    const res = await tmdbFetchJson<TmdbPersonSearchResponse>(
      apiBase,
      '/search/person',
      {
        query: trimmed,
        language: getTmdbLanguage(),
        include_adult: 'false',
      },
      apiKey,
    )
    if (res.status !== 200 || !res.data?.results?.length)
      return []

    const seen = new Set<string>()
    const candidates: TmdbPersonAvatarCandidate[] = []
    for (const item of res.data.results) {
      if (!item.profile_path)
        continue
      const url = `${DEFAULT_TMDB_IMAGE_BASE}/w185${item.profile_path}`
      if (seen.has(url))
        continue
      seen.add(url)
      candidates.push({
        name: item.name?.trim() || trimmed,
        url,
        ...(item.known_for_department ? { knownForDepartment: item.known_for_department } : {}),
      })
      if (candidates.length >= 8)
        break
    }
    return candidates
  }
  catch (error) {
    logger.warn('TMDB 人物头像搜索失败', error)
    return []
  }
}
