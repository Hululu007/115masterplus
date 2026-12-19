export const VIDEO_META_START = '[115M:VIDEO:v1]'
export const VIDEO_META_END = '[/115M]'
export const VIDEO_META_STORAGE_KEY = '115Master_video_meta_v1'
export const VIDEO_META_UPDATED_EVENT = '115master:video-meta-updated'
export const MAX_VIDEO_DESC_LENGTH = 2000

const VIDEO_META_BLOCK_REGEX = /\[115M:VIDEO:v1\][\s\S]*?\[\/115M\]/g
const MAX_SKIP_SECONDS = 7200

export interface VideoMetaRecord {
  rot?: number
  flipX?: boolean
  flipY?: boolean
  skipIntro?: number
  skipOutro?: number
  rate?: number
  keep?: boolean
  codec?: string
  res?: string
  br?: number
  vmaf?: number
  origGB?: number
  enc?: string
  encAt?: string
  updatedAt?: number
}

export type VideoMetaMap = Record<string, VideoMetaRecord>

function sanitizeSingleLineText(raw: unknown): string | undefined {
  if (typeof raw !== 'string')
    return undefined
  const cleaned = raw.replace(/[\r\n]+/g, ' ').trim()
  return cleaned || undefined
}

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
  return Math.min(rounded, MAX_SKIP_SECONDS)
}

function sanitizeRating(raw: unknown): number | undefined {
  const num = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(num))
    return undefined
  const rounded = Math.round(num)
  if (rounded < 1 || rounded > 5)
    return undefined
  return rounded
}

function sanitizePositiveDecimals(raw: unknown, max?: number): number | undefined {
  const num = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(num) || num <= 0)
    return undefined
  const clamped = max !== undefined ? Math.min(num, max) : num
  return Math.round(clamped * 100) / 100
}

function sanitizeNonNegativeDecimals(raw: unknown, max?: number): number | undefined {
  const num = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(num) || num < 0)
    return undefined
  const clamped = max !== undefined ? Math.min(num, max) : num
  return Math.round(clamped * 100) / 100
}

/** 清洗并校验单个视频备注元数据，全空时返回 null */
export function sanitizeVideoMeta(raw: unknown): VideoMetaRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return null
  const record = raw as Record<string, unknown>

  const rot = sanitizeRotateAngle(record.rot)
  const flipX = record.flipX === true ? true : undefined
  const flipY = record.flipY === true ? true : undefined
  const skipIntro = sanitizePositiveIntSeconds(record.skipIntro)
  const skipOutro = sanitizePositiveIntSeconds(record.skipOutro)
  const rate = sanitizeRating(record.rate)
  const keep = record.keep === true ? true : undefined
  const codec = sanitizeSingleLineText(record.codec)
  const res = sanitizeSingleLineText(record.res)
  const br = sanitizePositiveDecimals(record.br)
  const vmaf = sanitizeNonNegativeDecimals(record.vmaf, 100)
  const origGB = sanitizePositiveDecimals(record.origGB)
  const enc = sanitizeSingleLineText(record.enc)
  const encAt = sanitizeSingleLineText(record.encAt)
  const updatedAt = typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt) && record.updatedAt > 0
    ? Math.floor(record.updatedAt)
    : undefined

  if (
    rot === undefined
    && !flipX
    && !flipY
    && skipIntro === undefined
    && skipOutro === undefined
    && rate === undefined
    && !keep
    && !codec
    && !res
    && br === undefined
    && vmaf === undefined
    && origGB === undefined
    && !enc
    && !encAt
  ) {
    return null
  }

  return {
    ...(rot !== undefined ? { rot } : {}),
    ...(flipX ? { flipX } : {}),
    ...(flipY ? { flipY } : {}),
    ...(skipIntro !== undefined ? { skipIntro } : {}),
    ...(skipOutro !== undefined ? { skipOutro } : {}),
    ...(rate !== undefined ? { rate } : {}),
    ...(keep ? { keep } : {}),
    ...(codec ? { codec } : {}),
    ...(res ? { res } : {}),
    ...(br !== undefined ? { br } : {}),
    ...(vmaf !== undefined ? { vmaf } : {}),
    ...(origGB !== undefined ? { origGB } : {}),
    ...(enc ? { enc } : {}),
    ...(encAt ? { encAt } : {}),
    ...(updatedAt ? { updatedAt } : {}),
  }
}

/** 清洗视频备注映射（key 为 fid） */
export function sanitizeVideoMetaMap(raw: unknown): VideoMetaMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return {}
  const result: VideoMetaMap = {}
  for (const [rawFid, value] of Object.entries(raw as Record<string, unknown>)) {
    const fid = rawFid.trim()
    if (!fid || fid === '0')
      continue
    const sanitized = sanitizeVideoMeta(value)
    if (sanitized)
      result[fid] = sanitized
  }
  return result
}

/** 从 115 文件备注中解析 `[115M:VIDEO:v1]...[/115M]` 块 */
export function decodeVideoMetaFromDesc(desc: string): VideoMetaRecord | null {
  if (!desc)
    return null
  const startIdx = desc.indexOf(VIDEO_META_START)
  if (startIdx < 0)
    return null
  const endIdx = desc.indexOf(VIDEO_META_END, startIdx + VIDEO_META_START.length)
  if (endIdx < 0)
    return null

  const body = desc.slice(startIdx + VIDEO_META_START.length, endIdx).trim()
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

    if (key === 'rot')
      draft.rot = Number(value)
    else if (key === 'flipX')
      draft.flipX = value === '1' || value.toLowerCase() === 'true'
    else if (key === 'flipY')
      draft.flipY = value === '1' || value.toLowerCase() === 'true'
    else if (key === 'skipIntro')
      draft.skipIntro = Number(value)
    else if (key === 'skipOutro')
      draft.skipOutro = Number(value)
    else if (key === 'rate')
      draft.rate = Number(value)
    else if (key === 'keep')
      draft.keep = value === '1' || value.toLowerCase() === 'true'
    else if (key === 'codec')
      draft.codec = value
    else if (key === 'res')
      draft.res = value
    else if (key === 'br')
      draft.br = Number(value)
    else if (key === 'vmaf')
      draft.vmaf = Number(value)
    else if (key === 'origGB')
      draft.origGB = Number(value)
    else if (key === 'enc')
      draft.enc = value
    else if (key === 'encAt')
      draft.encAt = value
    else if (key === 'updatedAt')
      draft.updatedAt = Number(value)
  }

  return sanitizeVideoMeta(draft)
}

/** 仅剥离 `[115M:VIDEO:v1]...[/115M]` 块，保留打点块与用户手写备注 */
export function stripVideoMetaBlock(desc: string): string {
  if (!desc)
    return ''
  return desc.replace(VIDEO_META_BLOCK_REGEX, '').replace(/\n{3,}/g, '\n\n').trim()
}

function serializeVideoMetaBlock(meta: VideoMetaRecord): string {
  const lines: string[] = [VIDEO_META_START]
  if (meta.rot !== undefined)
    lines.push(`rot=${meta.rot}`)
  if (meta.flipX)
    lines.push('flipX=1')
  if (meta.flipY)
    lines.push('flipY=1')
  if (meta.skipIntro !== undefined)
    lines.push(`skipIntro=${meta.skipIntro}`)
  if (meta.skipOutro !== undefined)
    lines.push(`skipOutro=${meta.skipOutro}`)
  if (meta.rate !== undefined)
    lines.push(`rate=${meta.rate}`)
  if (meta.keep)
    lines.push('keep=1')
  if (meta.codec)
    lines.push(`codec=${meta.codec}`)
  if (meta.res)
    lines.push(`res=${meta.res}`)
  if (meta.br !== undefined)
    lines.push(`br=${meta.br}`)
  if (meta.vmaf !== undefined)
    lines.push(`vmaf=${meta.vmaf}`)
  if (meta.origGB !== undefined)
    lines.push(`origGB=${meta.origGB}`)
  if (meta.enc)
    lines.push(`enc=${meta.enc}`)
  if (meta.encAt)
    lines.push(`encAt=${meta.encAt}`)
  if (meta.updatedAt !== undefined)
    lines.push(`updatedAt=${meta.updatedAt}`)
  lines.push(VIDEO_META_END)
  return lines.join('\n')
}

/** 无损将 `[115M:VIDEO:v1]` 写入既有备注，完整保留 `[115M:MARKERS:v1]` 与用户手写文字 */
export function encodeVideoMetaIntoDesc(
  existingDesc: string,
  rawMeta: VideoMetaRecord | null,
  maxLength = MAX_VIDEO_DESC_LENGTH,
): { desc: string, truncated: boolean } {
  const stripped = stripVideoMetaBlock(existingDesc)
  const sanitized = sanitizeVideoMeta(rawMeta)
  if (!sanitized)
    return { desc: stripped, truncated: false }

  const block = serializeVideoMetaBlock(sanitized)
  const combined = stripped ? `${stripped}\n\n${block}` : block
  if (combined.length > maxLength)
    return { desc: existingDesc, truncated: true }

  return { desc: combined, truncated: false }
}

export function readStoredVideoMetaMap(): VideoMetaMap {
  if (typeof localStorage === 'undefined')
    return {}
  try {
    const raw = localStorage.getItem(VIDEO_META_STORAGE_KEY)
    return raw ? sanitizeVideoMetaMap(JSON.parse(raw)) : {}
  }
  catch {
    return {}
  }
}

export function writeStoredVideoMetaMap(map: VideoMetaMap): void {
  if (typeof localStorage === 'undefined')
    return
  try {
    localStorage.setItem(VIDEO_META_STORAGE_KEY, JSON.stringify(sanitizeVideoMetaMap(map)))
  }
  catch {
    // 忽略 storage 配额异常
  }
}

function dispatchVideoMetaUpdatedEvent(fid: string, meta: VideoMetaRecord | null): void {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined')
    return
  try {
    window.dispatchEvent(new CustomEvent(VIDEO_META_UPDATED_EVENT, { detail: { fid, meta } }))
  }
  catch {
    // 忽略非 DOM 环境
  }
}

export function upsertStoredVideoMeta(fid: string, meta: VideoMetaRecord | null): VideoMetaMap {
  const key = fid.trim()
  const current = readStoredVideoMetaMap()
  if (!key || key === '0')
    return current
  const sanitized = sanitizeVideoMeta(meta)
  if (sanitized)
    current[key] = sanitized
  else
    delete current[key]
  writeStoredVideoMetaMap(current)
  dispatchVideoMetaUpdatedEvent(key, sanitized)
  return current
}

function mergeVideoMetaPatch(base: VideoMetaRecord | null, patch: Partial<VideoMetaRecord>): VideoMetaRecord | null {
  const merged: Record<string, unknown> = { ...(base ?? {}) }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined)
      delete merged[key]
    else
      merged[key] = value
  }
  merged.updatedAt = Date.now()
  return sanitizeVideoMeta(merged)
}

/** 从已拉取的 115 备注文本中同步视频备注到本地缓存（0 额外网络请求） */
export function syncVideoMetaFromRawDesc(fid: string, rawDesc: string): VideoMetaRecord | null {
  const key = fid.trim()
  if (!key || key === '0')
    return null
  const remote = decodeVideoMetaFromDesc(rawDesc)
  if (!remote)
    return null

  const local = readStoredVideoMetaMap()[key] ?? null
  if (local && (local.updatedAt ?? 0) > (remote.updatedAt ?? 0)) {
    const merged = sanitizeVideoMeta({ ...remote, ...local })
    upsertStoredVideoMeta(key, merged)
    return merged
  }

  const merged = sanitizeVideoMeta({ ...(local ?? {}), ...remote })
  upsertStoredVideoMeta(key, merged)
  return merged
}

/** 按需从 115 文件备注拉取单条视频备注并写入本地缓存 */
export async function pullVideoMetaFromFileDesc(fileId: string): Promise<VideoMetaRecord | null> {
  const key = fileId.trim()
  if (!key || key === '0')
    return null
  try {
    const { drive115 } = await import('@/utils/drive115Instance')
    const res = await drive115.file.getFileDesc({ file_id: key })
    if (!res.state)
      return null
    const rawDesc = String(res.desc ?? res.file_desc ?? '')
    return syncVideoMetaFromRawDesc(key, rawDesc)
  }
  catch {
    return null
  }
}

/** 将视频备注增量合并并无损写回 115 文件备注（保留打点块与用户手写文字） */
export async function pushVideoMetaToFileDesc(
  fileId: string,
  patch: Partial<VideoMetaRecord>,
): Promise<{ ok: boolean, meta: VideoMetaRecord | null, truncated?: boolean }> {
  const key = fileId.trim()
  if (!key || key === '0')
    return { ok: false, meta: null }

  const local = readStoredVideoMetaMap()[key] ?? null
  const optimistic = mergeVideoMetaPatch(local, patch)
  upsertStoredVideoMeta(key, optimistic)

  try {
    const { drive115 } = await import('@/utils/drive115Instance')
    const current = await drive115.file.getFileDesc({ file_id: key })
    if (!current.state)
      return { ok: false, meta: optimistic }

    const rawDesc = String(current.desc ?? current.file_desc ?? '')
    const remote = decodeVideoMetaFromDesc(rawDesc)
    const base = remote ? sanitizeVideoMeta({ ...(local ?? {}), ...remote }) : local
    const nextMeta = mergeVideoMetaPatch(base, patch)
    const encoded = encodeVideoMetaIntoDesc(rawDesc, nextMeta)
    if (encoded.truncated)
      return { ok: false, meta: nextMeta, truncated: true }

    if (encoded.desc !== rawDesc) {
      const saveRes = await drive115.file.setFileDesc({
        file_id: key,
        file_desc: encoded.desc,
      })
      if (!saveRes.state)
        return { ok: false, meta: nextMeta }
    }

    upsertStoredVideoMeta(key, nextMeta)
    return { ok: true, meta: nextMeta }
  }
  catch {
    return { ok: false, meta: optimistic }
  }
}
