import type { IndexedVideo, LibraryEntry } from './types'

export type JunkCategory = 'web' | 'textMagnet' | 'executable' | 'adImage' | 'adVideo' | 'emptyFolder' | 'junkFolder'
export type AdVideoMatchMode = 'and' | 'or'

export interface AdVideoDetectOptions {
  maxDurationSec?: number
  maxSizeMB?: number
  matchMode?: AdVideoMatchMode
  excludeStarred?: boolean
  excludedFids?: ReadonlySet<string>
  excludedCids?: ReadonlySet<string>
}

export type AdVideoCandidate = Pick<IndexedVideo, 'name' | 'size' | 'duration' | 'starred'> & Partial<Pick<IndexedVideo, 'fid' | 'cid'>>

export interface JunkFileItem {
  fid: string
  cid: string
  pickCode?: string
  name: string
  size: number
  duration?: number
  mtime: number
  suffix: string
  category: JunkCategory
  reason: string
  isVideo: boolean
  isFolder?: boolean
  hasArchive?: boolean
  archiveCount?: number
  fileCount?: number
}

export const JUNK_EXTENSION_GROUPS = {
  web: ['html', 'htm', 'mht', 'mhtml', 'url', 'lnk'],
  textMagnet: ['txt', 'magnet', 'torrent', 'chm'],
  executable: ['apk', 'exe', 'bat', 'cmd'],
  adImage: ['jpg', 'jpeg', 'png', 'webp', 'gif'],
} as const

export const AD_IMAGE_SEARCH_KEYWORDS = [
  '★★★',
  '扫码',
  '掃碼',
  '18禁',
  '最新地址',
  '防走丢',
] as const

export const DEFAULT_LIBRARY_AD_MAX_DURATION_SEC = 90
export const DEFAULT_LIBRARY_AD_MAX_SIZE_MB = 50
export const DEFAULT_LIBRARY_AD_MATCH_MODE: AdVideoMatchMode = 'and'
export const AD_DURATION_MIN_SEC = 10
export const AD_DURATION_MAX_SEC = 600
export const AD_SIZE_MIN_MB = 1
export const AD_SIZE_MAX_MB = 500
export const AD_SAFE_MAX_SIZE_MB = AD_SIZE_MAX_MB

const DEFAULT_MAX_AD_DURATION_SEC = 60
const DEFAULT_MAX_AD_SIZE_MB = 50

/**
 * 硬性垃圾文件名黑名单（随时维护清单）：
 * 命中任一条目的文件，无视时长/体积阈值与「在影视库展示墙隐藏」开关，
 * 一律强制标注为垃圾文件，且永不出现在番号影视/影视库展示墙中。
 */
export const HARD_JUNK_VIDEO_NAMES: readonly string[] = [
  '台湾uu美少女直播 20年信誉保证服务全球',
  '台灣uu美少女直播 20年信譽保證服務全球',
  '新 片 首 發 每 天 更 新 同 步 日 韓',
  '新片首发每天更新同步日韩',
  '有 趣 的 臺 灣 妹 妹 直 播',
  '有趣的台灣妹妹直播',
  '有趣的台湾妹妹直播',
]

function normalizeJunkMatchName(name: string): string {
  return name.trim().replace(/\s+/g, '').toLowerCase()
}

const NORMALIZED_HARD_JUNK_NAMES = HARD_JUNK_VIDEO_NAMES
  .map(normalizeJunkMatchName)
  .filter(Boolean)

/** 判断文件名是否命中硬性垃圾黑名单 */
export function isHardJunkVideoName(name: string): boolean {
  const normalized = normalizeJunkMatchName(name)
  if (!normalized)
    return false
  return NORMALIZED_HARD_JUNK_NAMES.some(item => normalized.includes(item))
}

const AD_KEYWORD_RE = /宣传|宣傳|广告|廣告|推广|推廣|澳门|澳門|赌场|賭場|葡京|最新地址|永久地址|防走丢|防走丟|app下载|app下載|扫码|掃碼|网址|網址|导航|導航|社区最新情报|社區最新情報|uu直播|uu美少女直播|uu线上美女|uu線上美女|20年信誉保证|20年信譽保證|信誉保证服务全球|信譽保證服務全球|激情随时看|激情隨時看|海量美女等你来选|海量美女等你來選|真实的裸聊|真實的裸聊|台妹子线上现场直播|台妹子線上現場直播|各式花式表演|哥哥快来大饱眼福|哥哥快來大飽眼福|妹妹直播|可以指挥表演|可以指揮表演|n房间的精彩直播|n房間的精彩直播|只有你想不到的刺激|美女直播|注册免费送|註冊免費送|可提款|美女荷官|成人色情游戏|成人色情遊戲|成人游戏|成人遊戲|工口\.?r18|18禁游戏|18禁遊戲|18禁手游|18禁手遊|免费18禁|免費18禁|星空天使|猎艳传奇|獵艷傳奇|斗罗大陆成人版|斗羅大陸成人版|鬥羅大陸成人版|斗罗H版|斗羅H版|鬥羅H版|三国志H版|三國志H版|精爆骑姬|精爆騎姬|精爆騎姫|收录美人|收錄美人|帝王恩宠|帝王恩寵/i
const AD_IMAGE_EXTRA_RE = /★{3,}/
const AD_DOMAIN_PATTERNS = [
  /(?:^|[^a-z0-9])(?:suu|uuf|uus)\d+\.com(?:[^a-z0-9]|$)/i,
  /22hy\.cc/i,
  /gm85\.cc/i,
  /(?:^|[^a-z0-9])vip1196(?:[^a-z0-9]|$)/i,
  /(?:^|[^a-z0-9])a57x(?:[^a-z0-9]|$)/i,
] as const
const DISC_IMAGE_EXT_RE = /\.iso$/i
const NON_AD_SHORT_VIDEO_PATTERNS = [
  /^(?:VID|IMG|MOV|PXL|DSC|MVI|DCIM|WX_CAMERA|MMEXPORT)[_-]\d{6,}/i,
  /^2048\.cc[-_]/i,
  /^[a-z]\s*\(\d+\)\.[a-z0-9]{2,5}$/i,
] as const

/** 判断文件名是否属于已确认非广告的常规短视频命名（实拍前缀、2048.cc 搬运、单字母编号等） */
export function isExcludedNonAdShortVideoName(name: string): boolean {
  const trimmed = name.trim()
  return NON_AD_SHORT_VIDEO_PATTERNS.some(pattern => pattern.test(trimmed))
}

/** 判断文件名是否命中垃圾/广告视频关键词或域名模式（兼容简繁体） */
export function hasAdVideoKeyword(name: string): boolean {
  return AD_KEYWORD_RE.test(name) || AD_DOMAIN_PATTERNS.some(pattern => pattern.test(name))
}

/** 判断后缀或文件名是否属于待检测的广告图片格式（大小写不敏感） */
export function isAdImageExtension(suffixOrName: string): boolean {
  const raw = suffixOrName.trim().toLowerCase()
  if (!raw)
    return false
  const ext = raw.includes('.') ? raw.slice(raw.lastIndexOf('.') + 1) : raw
  return (JUNK_EXTENSION_GROUPS.adImage as readonly string[]).includes(ext)
}

/** 判断图片文件名是否命中广告/推广特征（含关键词、域名或三星前缀） */
export function hasAdImagePattern(name: string): boolean {
  return hasAdVideoKeyword(name) || AD_IMAGE_EXTRA_RE.test(name)
}

/** 判断单个文件是否为命中广告/推广特征的图片文件 */
export function isAdImageFile(name: string, suffix?: string): boolean {
  const ext = suffix?.trim() || extractExtension(name)
  return isAdImageExtension(ext) && hasAdImagePattern(name)
}

function clampThreshold(value: unknown, min: number, max: number, fallback: number): number {
  if (value === null || value === undefined || typeof value === 'boolean')
    return fallback
  if (typeof value === 'string' && value.trim() === '')
    return fallback

  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num))
    return fallback

  return Math.min(max, Math.max(min, Math.round(num)))
}

/** 规范化广告短视频时长上限（秒） */
export function clampAdMaxDurationSec(
  value: unknown,
  fallback = DEFAULT_LIBRARY_AD_MAX_DURATION_SEC,
): number {
  return clampThreshold(value, AD_DURATION_MIN_SEC, AD_DURATION_MAX_SEC, fallback)
}

/** 规范化广告短视频体积上限（MB） */
export function clampAdMaxSizeMB(
  value: unknown,
  fallback = DEFAULT_LIBRARY_AD_MAX_SIZE_MB,
): number {
  return clampThreshold(value, AD_SIZE_MIN_MB, AD_SIZE_MAX_MB, fallback)
}

/** 规范化广告短视频时长与体积的匹配逻辑（and / or） */
export function normalizeAdMatchMode(
  value: unknown,
  fallback: AdVideoMatchMode = DEFAULT_LIBRARY_AD_MATCH_MODE,
): AdVideoMatchMode {
  if (value === 'or' || value === 'and')
    return value
  return fallback
}

/** 判断单个视频是否为疑似广告/推广短视频 */
export function isAdVideo(
  video: AdVideoCandidate,
  options?: AdVideoDetectOptions,
): boolean {
  if (isHardJunkVideoName(video.name))
    return true

  if (video.fid && options?.excludedFids?.has(video.fid))
    return false
  if (video.cid && options?.excludedCids?.has(video.cid))
    return false

  const maxDurationSec = typeof options?.maxDurationSec === 'number' && Number.isFinite(options.maxDurationSec) && options.maxDurationSec > 0
    ? options.maxDurationSec
    : DEFAULT_MAX_AD_DURATION_SEC
  const maxSizeMB = typeof options?.maxSizeMB === 'number' && Number.isFinite(options.maxSizeMB) && options.maxSizeMB > 0
    ? options.maxSizeMB
    : DEFAULT_MAX_AD_SIZE_MB
  const matchMode = normalizeAdMatchMode(options?.matchMode, 'and')
  const maxSizeBytes = maxSizeMB * 1024 * 1024
  const excludeStarred = options?.excludeStarred ?? true

  if (excludeStarred && video.starred)
    return false

  if (DISC_IMAGE_EXT_RE.test(video.name.trim()))
    return false

  if (hasAdVideoKeyword(video.name) && video.size <= maxSizeBytes)
    return true

  if (isExcludedNonAdShortVideoName(video.name))
    return false

  const hardMaxSizeBytes = Math.max(AD_SAFE_MAX_SIZE_MB, maxSizeMB) * 1024 * 1024
  if (video.size > hardMaxSizeBytes)
    return false

  const isShort = video.duration > 0 && video.duration <= maxDurationSec
  const isSmall = video.size > 0 && video.size <= maxSizeBytes
  const matchedThreshold = matchMode === 'or' ? (isShort || isSmall) : (isShort && isSmall)

  return matchedThreshold
}

/** 判断整条影视库条目是否全部由疑似广告视频构成 */
export function isAdLibraryEntry(
  entry: Pick<LibraryEntry, 'files'>,
  options?: AdVideoDetectOptions,
): boolean {
  return entry.files.length > 0 && entry.files.every(file => isAdVideo(file, options))
}

/** 判断整条影视库条目是否全部命中硬性垃圾黑名单（无视开关强制从展示墙隐藏） */
export function isHardJunkLibraryEntry(
  entry: Pick<LibraryEntry, 'files'>,
): boolean {
  return entry.files.length > 0 && entry.files.every(file => isHardJunkVideoName(file.name))
}

function extractExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1)
    return ''
  return name.slice(dot + 1).toLowerCase()
}

/**
 * 从本地视频索引中识别疑似广告/推广短视频
 */
export function detectAdVideos(
  videos: IndexedVideo[],
  options?: AdVideoDetectOptions,
): JunkFileItem[] {
  const maxSizeMB = typeof options?.maxSizeMB === 'number' && Number.isFinite(options.maxSizeMB) && options.maxSizeMB > 0
    ? options.maxSizeMB
    : DEFAULT_MAX_AD_SIZE_MB
  const maxSizeBytes = maxSizeMB * 1024 * 1024

  return videos
    .filter(video => isAdVideo(video, options))
    .map((video): JunkFileItem => {
      const isHardJunk = isHardJunkVideoName(video.name)
      const hasAdKeyword = hasAdVideoKeyword(video.name) && video.size <= maxSizeBytes
      const sizeMB = (video.size / (1024 * 1024)).toFixed(1)
      const reason = hasAdKeyword
        ? '文件名含推广/广告关键词'
        : isHardJunk
          ? '命中硬性垃圾黑名单'
          : `疑似广告短视频 (${video.duration}s, ${sizeMB}MB)`

      return {
        fid: video.fid,
        cid: video.cid,
        pickCode: video.pickCode,
        name: video.name,
        size: video.size,
        duration: video.duration,
        mtime: video.mtime,
        suffix: extractExtension(video.name),
        category: 'adVideo',
        reason,
        isVideo: true,
      }
    })
}
