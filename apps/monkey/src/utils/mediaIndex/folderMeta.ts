import type { IndexedVideoLabel } from './types'

export const FOLDER_META_START = '[115M:FOLDER:v1]'
export const FOLDER_META_END = '[/115M]'
export const FOLDER_LABELS_STORAGE_KEY = '115Master_folder_labels_v1'
export const FOLDER_RULES_STORAGE_KEY = '115Master_folder_rules_v1'
export const MAX_FOLDER_DESC_LENGTH = 2000

const FOLDER_META_BLOCK_REGEX = /\[115M:FOLDER:v1\][\s\S]*?\[\/115M\]/g

export type FolderRuleMode = 'cinema' | 'av' | 'collection' | 'ignore'
export type FolderDedupePolicy = 'protect' | 'prefer' | 'temp'
export type FolderCompressPolicy = 'skip' | 'L1' | 'L2'

export interface FolderMetaRule {
  mode?: FolderRuleMode
  notJunk?: boolean
  actor?: string
  title?: string
  overview?: string
  dedupe?: FolderDedupePolicy
  rot?: number
  skipIntro?: number
  skipOutro?: number
  compress?: FolderCompressPolicy
  updatedAt?: number
}

export type FolderLabelsMap = Record<string, IndexedVideoLabel[]>
export type FolderRulesMap = Record<string, FolderMetaRule>

export interface EffectiveFolderRuleResult {
  rule: FolderMetaRule | null
  collectionAnchorCid?: string
  ignored: boolean
  notJunk: boolean
}

const VALID_FOLDER_MODES = new Set<FolderRuleMode>(['cinema', 'av', 'collection', 'ignore'])
const VALID_DEDUPE_POLICIES = new Set<FolderDedupePolicy>(['protect', 'prefer', 'temp'])
const VALID_COMPRESS_POLICIES = new Set<FolderCompressPolicy>(['skip', 'L1', 'L2'])
const MAX_FOLDER_SKIP_SECONDS = 7200

function sanitizeRotateAngle(raw: unknown): number | undefined {
  const num = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(num))
    return undefined
  const snapped = Math.round(num / 90) * 90
  if (snapped === 0 || snapped < -270 || snapped > 270)
    return undefined
  return snapped
}

function sanitizePositiveIntSeconds(raw: unknown): number | undefined {
  const num = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(num))
    return undefined
  const rounded = Math.round(num)
  if (rounded <= 0)
    return undefined
  return Math.min(rounded, MAX_FOLDER_SKIP_SECONDS)
}

function sanitizeSingleLineText(raw: unknown): string | undefined {
  if (typeof raw !== 'string')
    return undefined
  const cleaned = raw.replace(/[\r\n]+/g, ' ').trim()
  return cleaned || undefined
}

function sanitizeOverviewText(raw: unknown): string | undefined {
  if (typeof raw !== 'string')
    return undefined
  const cleaned = raw.replace(/\r\n/g, '\n').trim()
  return cleaned || undefined
}

/** 清洗并校验单个目录规则，全空时返回 null */
export function sanitizeFolderMetaRule(raw: unknown): FolderMetaRule | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return null
  const record = raw as Record<string, unknown>
  const mode = typeof record.mode === 'string' && VALID_FOLDER_MODES.has(record.mode as FolderRuleMode)
    ? record.mode as FolderRuleMode
    : undefined
  const notJunk = record.notJunk === true ? true : undefined
  const actor = sanitizeSingleLineText(record.actor)
  const title = sanitizeSingleLineText(record.title)
  const overview = sanitizeOverviewText(record.overview)
  const dedupe = typeof record.dedupe === 'string' && VALID_DEDUPE_POLICIES.has(record.dedupe as FolderDedupePolicy)
    ? record.dedupe as FolderDedupePolicy
    : undefined
  const rot = sanitizeRotateAngle(record.rot)
  const skipIntro = sanitizePositiveIntSeconds(record.skipIntro)
  const skipOutro = sanitizePositiveIntSeconds(record.skipOutro)
  const compress = typeof record.compress === 'string' && VALID_COMPRESS_POLICIES.has(record.compress as FolderCompressPolicy)
    ? record.compress as FolderCompressPolicy
    : undefined
  const updatedAt = typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt) && record.updatedAt > 0
    ? Math.floor(record.updatedAt)
    : undefined

  if (
    !mode
    && !notJunk
    && !actor
    && !title
    && !overview
    && !dedupe
    && rot === undefined
    && skipIntro === undefined
    && skipOutro === undefined
    && !compress
  ) {
    return null
  }

  return {
    ...(mode ? { mode } : {}),
    ...(notJunk ? { notJunk } : {}),
    ...(actor ? { actor } : {}),
    ...(title ? { title } : {}),
    ...(overview ? { overview } : {}),
    ...(dedupe ? { dedupe } : {}),
    ...(rot !== undefined ? { rot } : {}),
    ...(skipIntro !== undefined ? { skipIntro } : {}),
    ...(skipOutro !== undefined ? { skipOutro } : {}),
    ...(compress ? { compress } : {}),
    ...(updatedAt ? { updatedAt } : {}),
  }
}

/** 清洗目录规则映射 */
export function sanitizeFolderRulesMap(raw: unknown): FolderRulesMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return {}
  const result: FolderRulesMap = {}
  for (const [rawCid, value] of Object.entries(raw as Record<string, unknown>)) {
    const cid = rawCid.trim()
    if (!cid || cid === '0')
      continue
    const sanitized = sanitizeFolderMetaRule(value)
    if (sanitized)
      result[cid] = sanitized
  }
  return result
}

/** 清洗文件夹标签映射 */
export function sanitizeFolderLabelsMap(raw: unknown): FolderLabelsMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return {}
  const result: FolderLabelsMap = {}
  for (const [rawCid, value] of Object.entries(raw as Record<string, unknown>)) {
    const cid = rawCid.trim()
    if (!cid || cid === '0' || !Array.isArray(value))
      continue
    const labels: IndexedVideoLabel[] = []
    const seen = new Set<string>()
    for (const item of value) {
      if (!item || typeof item !== 'object')
        continue
      const rec = item as Record<string, unknown>
      const name = typeof rec.name === 'string' ? rec.name.trim() : ''
      if (!name)
        continue
      const id = rec.id !== undefined && rec.id !== null && String(rec.id).trim()
        ? String(rec.id).trim()
        : name
      if (seen.has(id))
        continue
      seen.add(id)
      const color = typeof rec.color === 'string' && rec.color.trim() ? rec.color.trim() : undefined
      labels.push(color ? { id, name, color } : { id, name })
    }
    if (labels.length > 0)
      result[cid] = labels
  }
  return result
}

function unescapeOverview(raw: string): string {
  return raw.replace(/\\n/g, '\n').replace(/\\\\/g, '\\')
}

function escapeOverview(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n')
}

/** 从 115 文件夹备注中解析 `[115M:FOLDER:v1]...[/115M]` 规则块 */
export function decodeFolderRuleFromDesc(desc: string): FolderMetaRule | null {
  if (!desc)
    return null
  const startIdx = desc.indexOf(FOLDER_META_START)
  if (startIdx < 0)
    return null
  const endIdx = desc.indexOf(FOLDER_META_END, startIdx + FOLDER_META_START.length)
  if (endIdx < 0)
    return null

  const body = desc.slice(startIdx + FOLDER_META_START.length, endIdx).trim()
  if (!body)
    return null

  const draft: Record<string, unknown> = {}
  const lines = body.split(/\r?\n/)
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line)
      continue
    const eqIdx = line.indexOf('=')
    if (eqIdx <= 0)
      continue
    const key = line.slice(0, eqIdx).trim()
    const value = line.slice(eqIdx + 1).trim()
    if (!value)
      continue
    if (key === 'mode') {
      draft.mode = value
    }
    else if (key === 'notJunk') {
      draft.notJunk = value === '1' || value.toLowerCase() === 'true'
    }
    else if (key === 'actor') {
      draft.actor = value
    }
    else if (key === 'title') {
      draft.title = value
    }
    else if (key === 'overview') {
      draft.overview = unescapeOverview(value)
    }
    else if (key === 'dedupe') {
      draft.dedupe = value
    }
    else if (key === 'rot') {
      draft.rot = Number(value)
    }
    else if (key === 'skipIntro') {
      draft.skipIntro = Number(value)
    }
    else if (key === 'skipOutro') {
      draft.skipOutro = Number(value)
    }
    else if (key === 'compress') {
      draft.compress = value
    }
    else if (key === 'updatedAt') {
      const parsed = Number(value)
      if (Number.isFinite(parsed) && parsed > 0)
        draft.updatedAt = parsed
    }
  }

  return sanitizeFolderMetaRule(draft)
}

/** 剥离 `[115M:FOLDER:v1]...[/115M]` 块，保留用户手写文件夹备注 */
export function extractUserNoteFromFolderDesc(desc: string): string {
  if (!desc)
    return ''
  return desc.replace(FOLDER_META_BLOCK_REGEX, '').trim()
}

function serializeFolderRuleBlock(rule: FolderMetaRule): string {
  const lines: string[] = [FOLDER_META_START]
  if (rule.mode)
    lines.push(`mode=${rule.mode}`)
  if (rule.notJunk)
    lines.push('notJunk=1')
  if (rule.actor)
    lines.push(`actor=${rule.actor}`)
  if (rule.title)
    lines.push(`title=${rule.title}`)
  if (rule.overview)
    lines.push(`overview=${escapeOverview(rule.overview)}`)
  if (rule.dedupe)
    lines.push(`dedupe=${rule.dedupe}`)
  if (rule.rot !== undefined)
    lines.push(`rot=${rule.rot}`)
  if (rule.skipIntro !== undefined)
    lines.push(`skipIntro=${rule.skipIntro}`)
  if (rule.skipOutro !== undefined)
    lines.push(`skipOutro=${rule.skipOutro}`)
  if (rule.compress)
    lines.push(`compress=${rule.compress}`)
  if (rule.updatedAt)
    lines.push(`updatedAt=${rule.updatedAt}`)
  lines.push(FOLDER_META_END)
  return lines.join('\n')
}

/** 无损将目录规则写入既有备注，超长时优先裁剪过长的 overview */
export function encodeFolderRuleIntoDesc(
  existingDesc: string,
  rawRule: FolderMetaRule | null,
): string {
  const userNote = extractUserNoteFromFolderDesc(existingDesc)
  const sanitized = sanitizeFolderMetaRule(rawRule)
  if (!sanitized)
    return userNote

  const combine = (ruleToWrite: FolderMetaRule): string => {
    const block = serializeFolderRuleBlock(ruleToWrite)
    return userNote ? `${userNote}\n\n${block}` : block
  }

  let output = combine(sanitized)
  if (output.length <= MAX_FOLDER_DESC_LENGTH)
    return output

  if (sanitized.overview) {
    const overflow = output.length - MAX_FOLDER_DESC_LENGTH
    const escaped = escapeOverview(sanitized.overview)
    const targetLen = Math.max(0, escaped.length - overflow - 3)
    const trimmedRaw = targetLen > 0 ? `${sanitized.overview.slice(0, targetLen).trim()}…` : undefined
    const nextRule: FolderMetaRule = {
      ...sanitized,
      ...(trimmedRaw ? { overview: trimmedRaw } : { overview: undefined }),
    }
    output = combine(nextRule)
  }

  return output.slice(0, MAX_FOLDER_DESC_LENGTH)
}

/** 返回从最顶层非 `'0'` 祖先到当前 `cid` 的有序目录链（去重且末尾必含当前 `cid`） */
export function resolveFolderAncestorChain(
  rawCid: string,
  folderPathLookup?: (cid: string) => { ancestorCids?: string[] } | undefined,
): string[] {
  const cid = rawCid.trim()
  if (!cid || cid === '0')
    return []

  const pathInfo = folderPathLookup?.(cid)
  const ancestors = pathInfo?.ancestorCids
  if (!ancestors?.length)
    return [cid]

  const chain: string[] = []
  const seen = new Set<string>()
  for (const item of ancestors) {
    const normalized = item.trim()
    if (!normalized || normalized === '0' || seen.has(normalized))
      continue
    seen.add(normalized)
    chain.push(normalized)
  }
  if (!seen.has(cid))
    chain.push(cid)
  return chain
}

/** 沿祖先链向下继承父目录 115 标签，按 id 去重 */
export function resolveInheritedFolderLabels(
  cid: string,
  folderLabels?: Readonly<FolderLabelsMap>,
  folderPathLookup?: (cid: string) => { ancestorCids?: string[] } | undefined,
): IndexedVideoLabel[] {
  if (!folderLabels)
    return []
  const chain = resolveFolderAncestorChain(cid, folderPathLookup)
  if (chain.length === 0)
    return []

  const result: IndexedVideoLabel[] = []
  const seen = new Set<string>()
  for (const folderCid of chain) {
    const labels = folderLabels[folderCid]
    if (!labels?.length)
      continue
    for (const label of labels) {
      const key = label.id || label.name
      if (!key || seen.has(key))
        continue
      seen.add(key)
      result.push(label)
    }
  }
  return result
}

/** 沿祖先链解析最终生效的目录级规则 */
export function resolveEffectiveFolderRule(
  cid: string,
  folderRules?: Readonly<FolderRulesMap>,
  folderPathLookup?: (cid: string) => { ancestorCids?: string[] } | undefined,
): EffectiveFolderRuleResult {
  if (!folderRules)
    return { rule: null, ignored: false, notJunk: false }

  const chain = resolveFolderAncestorChain(cid, folderPathLookup)
  if (chain.length === 0)
    return { rule: null, ignored: false, notJunk: false }

  let merged: FolderMetaRule | null = null
  let collectionAnchorCid: string | undefined
  let ignored = false
  let notJunk = false

  for (const folderCid of chain) {
    const current = sanitizeFolderMetaRule(folderRules[folderCid])
    if (!current)
      continue

    if (current.mode === 'ignore')
      ignored = true
    if (current.notJunk)
      notJunk = true
    if (current.mode === 'collection')
      collectionAnchorCid = folderCid

    merged = {
      ...(merged ?? {}),
      ...current,
      ...(notJunk ? { notJunk: true } : {}),
    }
  }

  return {
    rule: merged,
    ...(collectionAnchorCid ? { collectionAnchorCid } : {}),
    ignored,
    notJunk,
  }
}
