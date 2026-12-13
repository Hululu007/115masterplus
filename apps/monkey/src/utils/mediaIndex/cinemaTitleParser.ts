import { PROTECTED_FOLDER_NAMES } from './protectedFolders'

export interface ParsedCinemaTitle {
  title: string
  year?: number
  mediaType: 'movie' | 'tv'
  season?: number
  episode?: number
  normalizedKey: string
}

const NOISE_TAG_RE = /\b(?:2160p|1080p|1080i|720p|480p|4k|8k|uhd|fhd|hd|60fps|120fps|30fps|24fps|bluray|blu-ray|bdrip|brrip|web-dl|webdl|webrip|web|nf|netflix|amzn|amazon|dsnp|atvp|hmax|hulu|iqiyi|youku|baha|kktv|hdrip|dvdrip|hdtv|remux|hdr10plus|hdr10\+?|hdr|hlg|sdr|dolby|vision|dovi|dv|atmos|truehd|dts-hd|dts|ddp\d*(?:\.\d)?|dd\d*(?:\.\d)?|aac\d*(?:\.\d)?|ac3|eac3|flac|lpcm|opus|mp3|hevc|x265|x264|h\.?265|h\.?264|avc|av1|10bit|8bit|ma|5\.1|7\.1|2\.0|2audio|3audio|hq|proper|repack|complete|extended|unrated|uncut|imax|dc|directors?\.?cut)\b/gi
const DD_PLUS_TAG_RE = /(?:^|[\s._-])dd\+\d*(?:\.\d)?(?=$|[\s._-])/gi
const RELEASE_GROUP_RE = /-(?:hhweb|frds|wiki|chd|cmct|mteam|hdsky|adweb|pter|beasts|ourbits|audiences|springsunday|ttg|hds|nyapad|vcb-studio|fgt|rarbg|yts|yify|sparks|geckos|ntb|flux|playweb|cweb|ubits|zmweb|hhanclub|mp4ba)\b/gi
const CN_NOISE_TAG_RE = /国粤双语|国英双语|国日双语|中英双字|中英字幕|中文字幕|简繁英|特效字幕|内封字幕|内嵌字幕|双语字幕|外挂字幕|硬字幕|软字幕|导演剪辑版|未删减版|未删减|加长版|重制版|修复版|典藏版|完整版|杜比视界|杜比全景声|杜比|全景声|高帧率|60帧|120帧|高码率|高码|无水印|台配|港配|双语|多音轨|简繁|简中|繁中|中字|国语|粤语|日语|英语|韩语|臻享|全\d+集|更至\d+集|全集|合集|完结|超清|高清|蓝光|原盘/g
const DOMAIN_BRACKET_RE = /[[【(（][^\]】)）]*(?:www\.|\.com|\.net|\.cn|\.tv|\.cc|\.org|\.vip|\.xyz|\.la|\.me)[^\]】)）]*[\]】)）]/gi
const LEADING_DOMAIN_RE = /^(?:[\w-]+\.)+[a-z]{2,}@/i
const LEADING_UNAMBIGUOUS_SITE_DOMAIN_RE = /^(?:[\p{Script=Han}\da-z\-·]{0,12}\p{Script=Han}[\p{Script=Han}\da-z\-·]{0,8})?(?:www\.)?[a-z0-9][a-z0-9-]{1,30}(?:\.[a-z0-9-]{1,30})*\.(?:com|net|org|cn|cc|io|vip|xyz|info|biz|hk|tw|pw|icu)(?:\.cn)?[\s._\-@]+/iu
const LEADING_PREFIXED_SITE_DOMAIN_RE = /^(?:[\p{Script=Han}\da-z\-·]{0,12}\p{Script=Han}[\p{Script=Han}\da-z\-·]{0,8}(?:www\.)?|www\.)[a-z0-9][a-z0-9-]{1,30}(?:\.[a-z0-9-]{1,30})*\.(?:tv|me|la|co)[\s._\-@]+/iu
const RESOLUTION_DIM_RE = /\b\d{3,4}x\d{3,4}\b/gi
const SUBTITLE_STREAM_RE = /\b(?:ass|ssa|srt|sup|pgs)(?:x\d+)?\b/gi
const TECH_BRACKET_KEYWORD_RE = /(?:^|[\s._-])(?:bd|bdrip|brrip|webrip|web-dl|webdl|dvdrip|hdtv|remux|hevc|avc|av1|x265|x264|h\.?265|h\.?264|10bit|8bit|ma10p|hi10p|hi444pp|opus|flac|aac|ac3|eac3|dts|atmos|truehd|lpcm|mp3|ass|ssa|srt|sup|pgs|chs|cht|big5|gb|jpn|jap|eng|sub|raws|hdr|hdr10|dv|dovi|2160p|1080p|720p|480p|4k|uhd|fhd)(?=$|[\s._-])|\d{3,4}x\d{3,4}|^[0-9a-f]{8}$|简繁|双语|字幕|内封|内嵌|无字幕|压制/i
const TRAILING_TECH_BRACKET_RE = /[\s._-]*[[【(（]([^\]】)）]{1,80})[\]】)）]\s*$/
const BRACKET_EPISODE_RE = /(?:^|[\s._-])[[【](\d{1,3})(?:v\d)?[\]】]\s*$/i
const DASH_EPISODE_RE = /\s+-\s+(\d{1,3})(?:v\d)?\s*$/i
const TRAILING_ANIME_EPISODE_RE = /[\s._-]+(\d{2,3})(?:v\d)?\s*$/i
const CJK_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
const SE_EPISODE_RE = /\bS(\d{1,2})\s*E(\d{1,3})\b/i
const CN_EPISODE_RE = /第\s*(\d{1,3})\s*[集话話]/
const EP_EPISODE_RE = /(?:^|[\s._-])EP?(\d{1,3})(?=$|[\s._-])/i
const CN_SEASON_RE = /第\s*([一二三四五六七八九十\d]+)\s*季/

const CN_NUMERAL_MAP: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
}

function parseChineseSeasonNumber(raw: string): number | undefined {
  const trimmed = raw.trim()
  if (!trimmed)
    return undefined
  if (/^\d+$/.test(trimmed)) {
    const n = Number(trimmed)
    return n > 0 ? n : undefined
  }
  if (trimmed === '十')
    return 10
  if (trimmed.length === 1 && CN_NUMERAL_MAP[trimmed])
    return CN_NUMERAL_MAP[trimmed]
  if (trimmed.startsWith('十') && trimmed.length === 2 && CN_NUMERAL_MAP[trimmed[1]!])
    return 10 + CN_NUMERAL_MAP[trimmed[1]!]!
  if (trimmed.endsWith('十') && trimmed.length === 2 && CN_NUMERAL_MAP[trimmed[0]!])
    return CN_NUMERAL_MAP[trimmed[0]!]! * 10
  if (trimmed.length === 3 && trimmed[1] === '十' && CN_NUMERAL_MAP[trimmed[0]!] && CN_NUMERAL_MAP[trimmed[2]!])
    return CN_NUMERAL_MAP[trimmed[0]!]! * 10 + CN_NUMERAL_MAP[trimmed[2]!]!
  return undefined
}

/** 判断文件名是否包含明确的剧集分集/分季特征（S01E01 / EP02 / 第01集 / 第一季 / 字幕组集数 等） */
export function isEpisodicSeriesFilename(filename: string): boolean {
  const normalized = filename.normalize('NFKC')
  if (
    SE_EPISODE_RE.test(normalized)
    || /(?:^|[\s._-])EP\d{1,3}(?=$|[\s._-])/i.test(normalized)
    || CN_EPISODE_RE.test(normalized)
    || CN_SEASON_RE.test(normalized)
  ) {
    return true
  }

  const withoutExt = normalized.replace(/\.(?!\d{4}$)[^./\\]{2,5}$/, '').trim()
  const hadLeadingBracket = stripLeadingBracketTags(withoutExt) !== withoutExt
  const noLeading = stripLeadingBracketTags(withoutExt)
  const { text: strippedTrailing, stripped: hadTrailingTechBracket } = stripTrailingTechBrackets(noLeading)
  if (BRACKET_EPISODE_RE.test(strippedTrailing) || DASH_EPISODE_RE.test(strippedTrailing))
    return true
  return (hadLeadingBracket || hadTrailingTechBracket) && TRAILING_ANIME_EPISODE_RE.test(strippedTrailing)
}

function normalizeCinemaKey(title: string): string {
  return title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s._\-:：/\\|·・'’"“”!?！？,，。()（）[\]【】《》]+/g, '')
}

function preferPrimaryTitle(cleaned: string): string {
  const englishIdx = cleaned.search(/(?:\s+|\s*-\s*)[a-z][a-z0-9\s:.'-]+$/i)
  if (englishIdx > 0) {
    const prefix = cleaned.slice(0, englishIdx).trim()
    if (CJK_CHAR_RE.test(prefix) && prefix.length >= 2)
      return prefix
  }
  return cleaned
}

function stripTrailingTechBrackets(input: string): { text: string, stripped: boolean } {
  let current = input.trim()
  let stripped = false
  while (current) {
    const match = current.match(TRAILING_TECH_BRACKET_RE)
    if (!match || match.index === undefined)
      break
    const inner = match[1]?.trim() ?? ''
    if (!TECH_BRACKET_KEYWORD_RE.test(inner))
      break
    const prefix = current.slice(0, match.index).trim()
    if (!prefix)
      break
    current = prefix
    stripped = true
  }
  return { text: current, stripped }
}

function stripLeadingSiteDomainPrefix(input: string): string {
  let current = input.trim()
  while (current) {
    const next = current
      .replace(LEADING_UNAMBIGUOUS_SITE_DOMAIN_RE, '')
      .replace(LEADING_PREFIXED_SITE_DOMAIN_RE, '')
      .trim()
    if (next === current || !next)
      break
    current = next
  }
  return current
}

function stripLeadingBracketTags(input: string): string {
  const match = input.match(/^(?:[[【(（《][^\]】)）》]{1,40}[\]】)）》][\s._-]*)+/)
  if (!match)
    return input
  const remainder = input.slice(match[0].length).trim()
  if (!remainder)
    return input

  const hasEpisodePattern = /\bS\d{1,2}\s*E\d{1,3}\b|第\s*\d{1,3}\s*[集话話]|(?:^|[\s._-])EP?\d{1,3}(?=$|[\s._-])/i.test(remainder)
  if (hasEpisodePattern)
    return remainder

  const check = remainder
    .replace(/(?<!\d)(19\d{2}|20\d{2})(?!\d)/g, ' ')
    .replace(RELEASE_GROUP_RE, ' ')
    .replace(DD_PLUS_TAG_RE, ' ')
    .replace(NOISE_TAG_RE, ' ')
    .replace(CN_NOISE_TAG_RE, ' ')
    .replace(/[\s._\-()（）[\]【】《》]+/g, '')
  return check.length > 0 ? remainder : input
}

interface StrippedCinemaState {
  working: string
  bareStem: string
  mediaType: 'movie' | 'tv'
  season?: number
  episode?: number
  year?: number
}

function stripCinemaFilenameToWorking(rawInput: string): StrippedCinemaState {
  let working = rawInput
    .normalize('NFKC')
    .replace(/\.(?!\d{4}$)[^./\\]{2,5}$/, '')
    .replace(DOMAIN_BRACKET_RE, ' ')
    .replace(LEADING_DOMAIN_RE, '')
    .trim()

  const withoutLeadingSite = stripLeadingSiteDomainPrefix(working)
  const withoutLeadingBrackets = stripLeadingBracketTags(withoutLeadingSite)
  const hadLeadingBracket = withoutLeadingBrackets !== withoutLeadingSite
  working = stripLeadingSiteDomainPrefix(withoutLeadingBrackets)

  const trailingResult = stripTrailingTechBrackets(working)
  working = trailingResult.text
  const hadTrailingTechBracket = trailingResult.stripped

  let mediaType: 'movie' | 'tv' = 'movie'
  let season: number | undefined
  let episode: number | undefined

  const seMatch = working.match(SE_EPISODE_RE)
  if (seMatch) {
    mediaType = 'tv'
    season = Number(seMatch[1])
    episode = Number(seMatch[2])
    working = working.slice(0, seMatch.index)
  }
  else {
    const cnEpMatch = working.match(CN_EPISODE_RE)
    if (cnEpMatch) {
      mediaType = 'tv'
      episode = Number(cnEpMatch[1])
      working = working.slice(0, cnEpMatch.index)
    }
    else {
      const epMatch = working.match(EP_EPISODE_RE)
      if (epMatch) {
        mediaType = 'tv'
        episode = Number(epMatch[1])
        working = working.slice(0, epMatch.index)
      }
      else {
        const animeMatch = working.match(BRACKET_EPISODE_RE)
          ?? working.match(DASH_EPISODE_RE)
          ?? ((hadLeadingBracket || hadTrailingTechBracket) ? working.match(TRAILING_ANIME_EPISODE_RE) : null)
        if (animeMatch && animeMatch.index !== undefined) {
          const prefix = working.slice(0, animeMatch.index).trim()
          if (prefix) {
            mediaType = 'tv'
            episode = Number(animeMatch[1])
            working = prefix
          }
        }
      }
    }
  }

  // 提取并移除季标识如 S01 / 第一季 / 第二季
  if (season === undefined) {
    const cnSeasonMatch = working.match(CN_SEASON_RE)
    if (cnSeasonMatch) {
      season = parseChineseSeasonNumber(cnSeasonMatch[1]!)
      mediaType = 'tv'
    }
    else {
      const sMatch = working.match(/\bS(\d{1,2})\b/i)
      if (sMatch) {
        season = Number(sMatch[1])
        mediaType = 'tv'
      }
    }
  }
  working = working
    .replace(/\bS\d{1,2}\b/gi, ' ')
    .replace(/第\s*[一二三四五六七八九十\d]+\s*季/g, ' ')

  let year: number | undefined
  const yearMatches = Array.from(working.matchAll(/(?<!\d)(19\d{2}|20\d{2})(?!\d)/g))
  if (yearMatches.length > 0) {
    /** 若片名本身是纯年份或带数字（如 2012），仅在前面已有足够标题内容时把年份剥离出来 */
    const lastMatch = yearMatches[yearMatches.length - 1]!
    const idx = lastMatch.index ?? -1
    const before = working.slice(0, idx).replace(/[\s._\-()（）[\]【】]+/g, '').trim()
    if (before.length >= 1) {
      year = Number(lastMatch[1])
      working = working.slice(0, idx)
    }
  }

  working = working
    .replace(RELEASE_GROUP_RE, ' ')
    .replace(DD_PLUS_TAG_RE, ' ')
    .replace(RESOLUTION_DIM_RE, ' ')
    .replace(SUBTITLE_STREAM_RE, ' ')
    .replace(NOISE_TAG_RE, ' ')
    .replace(CN_NOISE_TAG_RE, ' ')
    .replace(/[[【(（《]\s*[\]】)）》]/g, ' ')
    .replace(/[._]+/g, ' ')
    .replace(/[\s\-([【（《]+$/g, '')
    .replace(/^[\s\-([【（《]+|[\s\])）】》]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  const bareStem = working.replace(/[\s\-()（）[\]【】《》]+/g, '')
  return { working, bareStem, mediaType, season, episode, year }
}

/** 无实际片名信息的通用文件名（movie / 正片 / cd1 / 1080p / 纯数字等） */
const GENERIC_STEM_RE = /^(?:movie|video|film|vid|clip|main|full|sample|disc\d*|disk\d*|cd\d+|dvd\d*|bd\d*|part\d+|pt\d+|正片|影片|电影|视频|高清|完整版|全集|\d{3,4}p|\d{1,4})$/i

function isUselessCinemaStem(bareStem: string): boolean {
  return !bareStem || GENERIC_STEM_RE.test(bareStem)
}

/**
 * 判断院线视频文件名是否缺少有效片名（仅含集数/纯数字），需要结合父目录名解析
 */
export function needsCinemaFolderFallback(rawInput: string): boolean {
  const { bareStem } = stripCinemaFilenameToWorking(rawInput)
  return isUselessCinemaStem(bareStem)
}

/**
 * 生成去重后的院线影视搜索候选词列表（完整片名优先，必要时补充中/英文段与主标题）
 */
export function buildCinemaSearchQueries(parsed: Pick<ParsedCinemaTitle, 'title'>): string[] {
  const full = parsed.title.trim()
  if (!full)
    return []

  const queries: string[] = []
  const seen = new Set<string>()
  const push = (candidate: string) => {
    const trimmed = candidate.trim()
    if (!trimmed)
      return
    const key = trimmed.toLowerCase()
    if (seen.has(key))
      return
    seen.add(key)
    queries.push(trimmed)
  }

  push(full)

  const hasCjk = CJK_CHAR_RE.test(full)
  const hasLatin = /[a-z]{2,}/i.test(full)
  if (hasCjk && hasLatin) {
    const cjkPart = full
      .replace(/(?:^|\s+|-\s*)[a-z][a-z0-9\s:.'\-—]+$/i, '')
      .replace(/(?:^|\s+)[a-z]{2}[a-z0-9\s:.'-]*(?=\s|$)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (cjkPart.length >= 2 && CJK_CHAR_RE.test(cjkPart))
      push(cjkPart)

    const englishMatches = full.match(/[a-z][a-z0-9\s:.'-]+[a-z0-9]/gi) ?? []
    const longestEnglish = englishMatches
      .map(item => item.trim())
      .sort((a, b) => b.length - a.length)[0]
    if (longestEnglish && longestEnglish.length >= 2)
      push(longestEnglish)
  }

  const subParts = full.split(/\s*[:：—]\s*|\s+-\s+/)
  if (subParts.length > 1) {
    const mainTitle = subParts[0]?.trim() ?? ''
    if (mainTitle.length >= 2)
      push(mainTitle)
  }

  return queries
}

/**
 * 解析电影 / 剧集文件名，提取干净片名、年份、类型与剧集号；
 * 当文件名仅含集数/纯数字（如 S01E01.mkv、01.mp4）且提供了父目录名时，自动回退解析父目录名。
 */
export function parseCinemaTitle(rawInput: string, fallbackFolderName?: string): ParsedCinemaTitle {
  const {
    working,
    bareStem,
    mediaType,
    season,
    episode,
    year,
  } = stripCinemaFilenameToWorking(rawInput)

  const needsFolderFallback = Boolean(
    fallbackFolderName?.trim()
    && isUselessCinemaStem(bareStem)
    && !PROTECTED_FOLDER_NAMES.has(fallbackFolderName.trim().toLowerCase()),
  )

  if (needsFolderFallback && fallbackFolderName) {
    const folderParsed = parseCinemaTitle(fallbackFolderName)
    return {
      title: folderParsed.title,
      ...(year ?? folderParsed.year ? { year: year ?? folderParsed.year } : {}),
      mediaType: mediaType === 'tv' || /^\d{1,4}$/.test(bareStem) ? 'tv' : folderParsed.mediaType,
      ...(season !== undefined ? { season } : folderParsed.season !== undefined ? { season: folderParsed.season } : {}),
      ...(episode !== undefined ? { episode } : /^\d{1,4}$/.test(bareStem) ? { episode: Number(bareStem) } : {}),
      normalizedKey: folderParsed.normalizedKey,
    }
  }

  const title = preferPrimaryTitle(working) || rawInput.replace(/\.[^./\\]{2,5}$/, '').trim()
  const normalizedKey = normalizeCinemaKey(title) || normalizeCinemaKey(rawInput) || 'unknown'

  return {
    title,
    ...(year ? { year } : {}),
    mediaType,
    ...(season !== undefined ? { season } : {}),
    ...(episode !== undefined ? { episode } : {}),
    normalizedKey,
  }
}
