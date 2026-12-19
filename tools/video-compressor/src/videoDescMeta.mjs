/**
 * 115 文件备注 `[115M:VIDEO:v1]` / `[115M:FOLDER:v1]` 协议的 Node 端实现
 * 与 apps/monkey/src/utils/mediaIndex/videoMeta.ts、folderMeta.ts 保持格式一致
 */

export const VIDEO_META_START = '[115M:VIDEO:v1]'
export const META_END = '[/115M]'
export const FOLDER_META_START = '[115M:FOLDER:v1]'
export const MAX_DESC_LENGTH = 2000

const VIDEO_META_BLOCK_REGEX = /\[115M:VIDEO:v1\][\s\S]*?\[\/115M\]/g

const NUMERIC_KEYS = new Set(['rot', 'skipIntro', 'skipOutro', 'rate', 'br', 'vmaf', 'origGB', 'updatedAt'])
const BOOLEAN_KEYS = new Set(['flipX', 'flipY', 'keep'])
const STRING_KEYS = new Set(['codec', 'res', 'enc', 'encAt'])
/** 序列化顺序与 monkey 端保持一致 */
const KEY_ORDER = ['rot', 'flipX', 'flipY', 'skipIntro', 'skipOutro', 'rate', 'keep', 'codec', 'res', 'br', 'vmaf', 'origGB', 'enc', 'encAt', 'updatedAt']

function round2(num) {
  return Math.round(num * 100) / 100
}

/**
 * 清洗视频备注元数据，全空返回 null
 * @param {Record<string, unknown> | null | undefined} raw
 */
export function sanitizeVideoMeta(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return null
  const out = {}
  for (const key of KEY_ORDER) {
    const value = raw[key]
    if (value === undefined || value === null || value === '')
      continue
    if (BOOLEAN_KEYS.has(key)) {
      if (value === true || value === 1 || value === '1' || value === 'true')
        out[key] = true
      continue
    }
    if (STRING_KEYS.has(key)) {
      const text = String(value).replace(/[\r\n]+/g, ' ').trim()
      if (text)
        out[key] = text
      continue
    }
    if (NUMERIC_KEYS.has(key)) {
      const num = Number(value)
      if (!Number.isFinite(num))
        continue
      if (key === 'rot') {
        const snapped = Math.round(num / 90) * 90
        if (snapped !== 0 && snapped >= -270 && snapped <= 270)
          out.rot = snapped
      }
      else if (key === 'skipIntro' || key === 'skipOutro') {
        const sec = Math.round(num)
        if (sec > 0)
          out[key] = Math.min(sec, 7200)
      }
      else if (key === 'rate') {
        const r = Math.round(num)
        if (r >= 1 && r <= 5)
          out.rate = r
      }
      else if (key === 'vmaf') {
        if (num >= 0)
          out.vmaf = round2(Math.min(num, 100))
      }
      else if (key === 'updatedAt') {
        if (num > 0)
          out.updatedAt = Math.floor(num)
      }
      else if (num > 0) {
        out[key] = round2(num)
      }
    }
  }
  const hasContent = Object.keys(out).some(k => k !== 'updatedAt')
  return hasContent ? out : null
}

/**
 * 从 115 文件备注中解析 `[115M:VIDEO:v1]` 块
 * @param {string} desc
 */
export function decodeVideoMetaFromDesc(desc) {
  if (!desc)
    return null
  const startIdx = desc.indexOf(VIDEO_META_START)
  if (startIdx < 0)
    return null
  const endIdx = desc.indexOf(META_END, startIdx + VIDEO_META_START.length)
  if (endIdx < 0)
    return null
  const body = desc.slice(startIdx + VIDEO_META_START.length, endIdx)
  const draft = {}
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim()
    const eq = line.indexOf('=')
    if (eq <= 0)
      continue
    const key = line.slice(0, eq).trim()
    const value = line.slice(eq + 1).trim()
    if (value)
      draft[key] = value
  }
  return sanitizeVideoMeta(draft)
}

/**
 * 仅剥离 `[115M:VIDEO:v1]` 块，保留打点块与用户手写备注
 * @param {string} desc
 */
export function stripVideoMetaBlock(desc) {
  if (!desc)
    return ''
  return desc.replace(VIDEO_META_BLOCK_REGEX, '').replace(/\n{3,}/g, '\n\n').trim()
}

/**
 * 将 patch 增量合并进既有 `[115M:VIDEO:v1]` 块并无损写回（保留用户备注与 `[115M:MARKERS:v1]`）
 * @param {string} existingDesc
 * @param {Record<string, unknown>} patch
 * @param {number} [maxLength]
 * @returns {{ desc: string, truncated: boolean, meta: Record<string, unknown> | null }}
 */
export function encodeVideoMetaIntoDesc(existingDesc, patch, maxLength = MAX_DESC_LENGTH) {
  const original = String(existingDesc ?? '')
  const current = decodeVideoMetaFromDesc(original) ?? {}
  const merged = { ...current }
  for (const [key, value] of Object.entries(patch ?? {})) {
    if (value === undefined || value === null)
      delete merged[key]
    else
      merged[key] = value
  }
  merged.updatedAt = Date.now()
  const meta = sanitizeVideoMeta(merged)
  const stripped = stripVideoMetaBlock(original)
  if (!meta)
    return { desc: stripped, truncated: false, meta: null }

  const lines = [VIDEO_META_START]
  for (const key of KEY_ORDER) {
    if (meta[key] === undefined)
      continue
    lines.push(BOOLEAN_KEYS.has(key) ? `${key}=1` : `${key}=${meta[key]}`)
  }
  lines.push(META_END)
  const block = lines.join('\n')
  const combined = stripped ? `${stripped}\n\n${block}` : block
  if (combined.length > maxLength)
    return { desc: original, truncated: true, meta }
  return { desc: combined, truncated: false, meta }
}

/**
 * 从 115 文件夹备注中解析 `compress=skip|L1|L2` 压片策略
 * @param {string} desc
 * @returns {'skip' | 'L1' | 'L2' | null}
 */
export function decodeFolderCompressPolicyFromDesc(desc) {
  if (!desc)
    return null
  const startIdx = desc.indexOf(FOLDER_META_START)
  if (startIdx < 0)
    return null
  const endIdx = desc.indexOf(META_END, startIdx + FOLDER_META_START.length)
  if (endIdx < 0)
    return null
  const body = desc.slice(startIdx + FOLDER_META_START.length, endIdx)
  const match = body.match(/^\s*compress\s*=\s*(skip|L1|L2)\s*$/m)
  return match ? /** @type {'skip' | 'L1' | 'L2'} */ (match[1]) : null
}
