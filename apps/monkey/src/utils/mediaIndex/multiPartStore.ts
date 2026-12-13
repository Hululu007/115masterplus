import type { IndexedVideo } from './types'
import { hasUniformSha1 } from './duplicateScoring'

export const MANUAL_MULTI_PART_STORAGE_KEY = '115Master_library_manual_multi_part_v1'
export const MANUAL_NOT_MULTI_PART_STORAGE_KEY = '115Master_library_manual_not_multi_part_v1'

/** 手动指定为多集视频的条目映射：mediaKey -> 已确认的视频 fid 列表 */
export type ManualMultiPartMap = Record<string, string[]>

/** 清洗并规范化「强制按疑似重复处理」的条目 key 列表 */
export function sanitizeManualNotMultiPartKeys(raw: unknown): string[] {
  if (!Array.isArray(raw))
    return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string')
      continue
    const key = item.trim()
    if (!key || seen.has(key))
      continue
    seen.add(key)
    result.push(key)
  }
  return result
}

/** 清洗并规范化本地存储的多集视频映射（仅保留去重后至少 2 个 fid 的条目） */
export function sanitizeManualMultiPartMap(raw: unknown): ManualMultiPartMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return {}

  const result: ManualMultiPartMap = {}
  for (const [rawKey, rawValue] of Object.entries(raw)) {
    const mediaKey = rawKey.trim()
    if (!mediaKey || !Array.isArray(rawValue))
      continue
    const seen = new Set<string>()
    const fids: string[] = []
    for (const item of rawValue) {
      if (typeof item !== 'string')
        continue
      const fid = item.trim()
      if (!fid || seen.has(fid))
        continue
      seen.add(fid)
      fids.push(fid)
    }
    if (fids.length >= 2)
      result[mediaKey] = fids
  }
  return result
}

/**
 * 判断一组视频是否全部属于已确认的多集视频 fid 列表（排除 SHA1 完全一致的重复文件）。
 * 若混入了不在列表中的新 fid，返回 false，以便重新作为待确认/重复项提示。
 */
export function isExactConfirmedMultiPartFiles(
  files: ReadonlyArray<Pick<IndexedVideo, 'fid' | 'sha1'>>,
  confirmedFids?: ReadonlyArray<string> | null,
): boolean {
  if (!confirmedFids || confirmedFids.length < 2 || files.length < 2)
    return false
  if (hasUniformSha1(files))
    return false
  const confirmedSet = new Set(confirmedFids)
  return files.every(file => confirmedSet.has(file.fid))
}

/**
 * 将条目文件列表拆分为「已确认多集」与「未归入（新增待确认）」两部分，
 * 已确认部分保持用户确认时的顺序。
 */
export function splitMultiPartFiles<T extends { fid: string }>(
  files: readonly T[],
  confirmedFids?: ReadonlyArray<string> | null,
): { confirmed: T[], unconfirmed: T[] } {
  if (!confirmedFids || confirmedFids.length < 2)
    return { confirmed: [], unconfirmed: [...files] }

  const orderMap = new Map(confirmedFids.map((fid, idx) => [fid, idx]))
  const confirmed: T[] = []
  const unconfirmed: T[] = []

  for (const file of files) {
    if (orderMap.has(file.fid))
      confirmed.push(file)
    else
      unconfirmed.push(file)
  }

  confirmed.sort((a, b) => (orderMap.get(a.fid) ?? 0) - (orderMap.get(b.fid) ?? 0))
  return { confirmed, unconfirmed }
}
