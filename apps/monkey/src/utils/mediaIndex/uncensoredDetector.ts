import type { LibraryEntry, UncensoredKind, UnifiedMediaMeta } from './types'

const LTX_FILENAME_RE = /(?:^|[^A-Z0-9])LTX(?:V?\d+(?:\.\d+)?)?(?=[^A-Z0-9]|$)/i
const LADA_FILENAME_RE = /(?:^|[^A-Z0-9])LADA(?:V?\d+(?:\.\d+)?)?(?=[^A-Z0-9]|$)/i
const RESTORED_FILENAME_RE = /(?:^|[^A-Z0-9])RESTORED(?=[^A-Z0-9]|$)/i
const NATIVE_UNCENSORED_CODE_RE = /(?:^|[^A-Z0-9])(?:FC2[-_\s]?PPV[-_\s]?\d+|HEYZO[-_\s]?\d{4}|CARIB(?:BEAN(?:COM)?)?[-_\s]?\d{6}[-_]\d{3}|1PON(?:DO)?[-_\s]?\d{6}[-_]\d{3}|10MUSUME[-_\s]?\d{6}[-_]\d{2,3}|PACO(?:PACOMAMA)?[-_\s]?\d{6}[-_]\d{3}|(?:LAFBD|CWPBD|MKBD|SMBD|KIBD|MCBD|S2MBD|SKYHD|CWP|MKD|SMD|LAF|SKY|DRC|RHJ|GACHI|XXX-AV|CWDV|HEYDOUGA|H0930|H4610|C0930|KIN8|MURAMURA|MESUBUTA|NYOSHIN)[-_\s]?S?\d+|[NK]\d{4}|\d{6}[-_]\d{3})(?=[^A-Z0-9]|$)/i
const NATIVE_TEXT_RE = /原生(?:无码|無碼)|步兵/
const DEMOSAIC_TEXT_RE = /去码|去碼|破坏版|破壞版|demosaic|mosaic[-_\s]?removed|reducing[-_\s]?mosaic/i
const CRACKED_TEXT_RE = /破解|流出|leaked/i
const LEAKED_LABEL_RE = /流出/
export const UNCENSORED_SUFFIX_RE = /[_-]UC?(?=\.[^.]+$|[-_](?:C|CH|CHS|CHT|SUB|4K|1080P|720P|FHD|HD|UHD)(?:[^A-Z0-9]|$))/i
const UNCENSORED_TEXT_RE = /无码|無碼|无修正|無修正|uncensored/i

const UNCENSORED_PRIORITY: Record<UncensoredKind, number> = {
  ltx: 4,
  lada: 3,
  native: 2,
  cracked: 1,
}

export interface UncensoredBadgeMeta {
  shortLabel: string
  fullLabel: string
  title: string
  badgeClass: string
}

const UNCENSORED_BADGE_MAP: Record<UncensoredKind, UncensoredBadgeMeta> = {
  ltx: {
    shortLabel: 'LTX',
    fullLabel: 'LTX',
    title: 'LTX 高级去码版',
    badgeClass: 'bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 text-white ring-1 ring-white/25',
  },
  lada: {
    shortLabel: 'LADA',
    fullLabel: 'LADA',
    title: 'LADA 去码版',
    badgeClass: 'bg-gradient-to-r from-cyan-500 to-indigo-500 text-white ring-1 ring-white/20',
  },
  native: {
    shortLabel: '无码',
    fullLabel: '无码',
    title: '原生无码',
    badgeClass: 'bg-emerald-500/90 text-white',
  },
  cracked: {
    shortLabel: '破解',
    fullLabel: '破解',
    title: '破解 / 去码 / 无码流出',
    badgeClass: 'bg-amber-500/90 text-black',
  },
}

/** 判断文件名是否包含 LTX 高级去码标记 */
export function isLtxFileName(fileName?: string | null): boolean {
  if (!fileName)
    return false
  return LTX_FILENAME_RE.test(fileName)
}

/** 判断文件名是否包含 LADA 去码标记（含 restored 标记） */
export function isLadaFileName(
  fileName?: string | null,
  options?: { allowRestored?: boolean },
): boolean {
  if (!fileName)
    return false
  return LADA_FILENAME_RE.test(fileName)
    || (options?.allowRestored !== false && RESTORED_FILENAME_RE.test(fileName))
}

function pickHigherUncensoredKind(
  current: UncensoredKind | undefined,
  candidate: UncensoredKind | undefined,
): UncensoredKind | undefined {
  if (!candidate)
    return current
  if (!current)
    return candidate
  return UNCENSORED_PRIORITY[candidate] > UNCENSORED_PRIORITY[current] ? candidate : current
}

function detectTextUncensoredKind(
  text: string | null | undefined,
  options: { isNativeFromStudio: boolean, allowDirectNative?: boolean },
): UncensoredKind | undefined {
  if (!text)
    return undefined
  if (LTX_FILENAME_RE.test(text))
    return 'ltx'
  if (LADA_FILENAME_RE.test(text))
    return 'lada'
  if (DEMOSAIC_TEXT_RE.test(text) || CRACKED_TEXT_RE.test(text))
    return 'cracked'
  if (NATIVE_TEXT_RE.test(text)) {
    if (options.isNativeFromStudio || options.allowDirectNative)
      return 'native'
    return 'cracked'
  }
  if (UNCENSORED_TEXT_RE.test(text))
    return options.isNativeFromStudio ? 'native' : 'cracked'
  return undefined
}

/** 识别单个文件的无码 / 破解 / 去码来源类型（先判定 AI 去码与原生无码厂商，再处理文件名关键词冲突） */
export function detectFileUncensoredKind(
  fileName?: string | null,
  options?: { externalId?: string, allowNativeCode?: boolean },
): UncensoredKind | undefined {
  const name = fileName?.trim() ?? ''
  const allowNativeCode = options?.allowNativeCode !== false
  if (name) {
    if (LTX_FILENAME_RE.test(name))
      return 'ltx'
    if (isLadaFileName(name, { allowRestored: allowNativeCode }))
      return 'lada'
  }

  const isNativeCode = allowNativeCode && (
    (Boolean(name) && (NATIVE_UNCENSORED_CODE_RE.test(name) || NATIVE_TEXT_RE.test(name)))
    || (options?.externalId ? NATIVE_UNCENSORED_CODE_RE.test(options.externalId) : false)
  )
  if (isNativeCode)
    return 'native'

  if (!name)
    return undefined

  if (
    DEMOSAIC_TEXT_RE.test(name)
    || CRACKED_TEXT_RE.test(name)
    || UNCENSORED_SUFFIX_RE.test(name)
    || UNCENSORED_TEXT_RE.test(name)
  ) {
    return 'cracked'
  }
  return undefined
}

/** 综合文件、网盘标签、题材与标题识别作品的无码 / 破解 / 去码来源类型 */
export function detectEntryUncensoredKind(params: {
  kind: LibraryEntry['kind']
  externalId?: string
  files: ReadonlyArray<{ name: string }>
  meta: UnifiedMediaMeta | null
  driveLabels: ReadonlyArray<{ name: string }>
}): UncensoredKind | undefined {
  const allowNativeCode = params.kind !== 'movie' && params.kind !== 'tv'
  const isNativeFromStudio = allowNativeCode && Boolean(
    (params.externalId && NATIVE_UNCENSORED_CODE_RE.test(params.externalId))
    || params.files.some(file => NATIVE_UNCENSORED_CODE_RE.test(file.name)),
  )
  let best: UncensoredKind | undefined

  for (const file of params.files) {
    best = pickHigherUncensoredKind(
      best,
      detectFileUncensoredKind(file.name, { externalId: params.externalId, allowNativeCode }),
    )
  }

  // 手动网盘标签首先保留为网盘标签本身；仅在含明确 LTX/LADA 或文件名无任何标识时作为兜底冲突判定
  for (const label of params.driveLabels) {
    if (LTX_FILENAME_RE.test(label.name)) {
      best = pickHigherUncensoredKind(best, 'ltx')
      continue
    }
    if (LADA_FILENAME_RE.test(label.name)) {
      best = pickHigherUncensoredKind(best, 'lada')
      continue
    }
    if (allowNativeCode && LEAKED_LABEL_RE.test(label.name)) {
      best = pickHigherUncensoredKind(best, 'native')
      continue
    }
    if (!best) {
      best = pickHigherUncensoredKind(
        best,
        detectTextUncensoredKind(label.name, { isNativeFromStudio }),
      )
    }
  }

  if (!best && params.meta) {
    for (const genre of params.meta.genres) {
      best = pickHigherUncensoredKind(
        best,
        detectTextUncensoredKind(genre, { isNativeFromStudio, allowDirectNative: !params.externalId }),
      )
    }
    best = pickHigherUncensoredKind(
      best,
      detectTextUncensoredKind(params.meta.title, { isNativeFromStudio, allowDirectNative: !params.externalId }),
    )
  }

  return best
}

/** 获取无码 / 去码角标展示信息 */
export function getUncensoredBadgeMeta(kind?: UncensoredKind): UncensoredBadgeMeta | null {
  return kind ? UNCENSORED_BADGE_MAP[kind] : null
}

const DISPLAY_TAG_SYNONYMS: ReadonlyArray<[RegExp, string]> = [
  [/無碼/g, '无码'],
  [/無修正/g, '无修正'],
  [/破壞版/g, '破坏版'],
  [/去碼/g, '去码'],
]

/** 归一化展示标签 key（忽略大小写、空白与常见繁简差异） */
export function normalizeDisplayTagKey(raw?: string | null): string {
  if (!raw)
    return ''
  let normalized = raw.trim().toLowerCase()
  for (const [pattern, replacement] of DISPLAY_TAG_SYNONYMS)
    normalized = normalized.replace(pattern, replacement)
  return normalized.replace(/[\s_-]+/g, '')
}

const UNCENSORED_COVERED_TAG_KEYS: Record<UncensoredKind, readonly string[]> = {
  ltx: ['ltx', 'ltx去码', 'ltx高级去码'],
  lada: ['lada', 'lada去码'],
  native: ['无码', '原生无码'],
  cracked: ['破解', '破解版'],
}

function getUncensoredBadgeCoveredTagKeys(kind?: UncensoredKind): Set<string> {
  const keys = new Set<string>()
  if (!kind)
    return keys
  for (const alias of UNCENSORED_COVERED_TAG_KEYS[kind]) {
    const key = normalizeDisplayTagKey(alias)
    if (key)
      keys.add(key)
  }
  const badge = UNCENSORED_BADGE_MAP[kind]
  const shortKey = normalizeDisplayTagKey(badge.shortLabel)
  const fullKey = normalizeDisplayTagKey(badge.fullLabel)
  if (shortKey)
    keys.add(shortKey)
  if (fullKey)
    keys.add(fullKey)
  return keys
}

/**
 * 仅用于展示层的标签去重（系统角标 > 用户网盘文字标签 > 刮削题材标签），
 * 同名或等价标签只保留优先级最高的一项，不修改底层存储与筛选索引。
 */
export function dedupeEntryDisplayTags<TLabel extends { name: string }>(params: {
  uncensoredKind?: UncensoredKind
  driveLabels?: readonly TLabel[]
  genres?: readonly string[]
}): { driveLabels: TLabel[], genres: string[] } {
  const seen = getUncensoredBadgeCoveredTagKeys(params.uncensoredKind)
  const driveLabels: TLabel[] = []
  for (const label of params.driveLabels ?? []) {
    const key = normalizeDisplayTagKey(label.name)
    if (!key)
      continue
    if (seen.has(key))
      continue
    seen.add(key)
    driveLabels.push(label)
  }

  const genres: string[] = []
  for (const genre of params.genres ?? []) {
    const key = normalizeDisplayTagKey(genre)
    if (!key || seen.has(key))
      continue
    seen.add(key)
    genres.push(genre)
  }

  return { driveLabels, genres }
}
