import type { FolderLabelsMap, FolderMetaRule, FolderRulesMap } from './folderMeta'
import type { IndexedVideoLabel } from './types'
import { drive115 } from '@/utils/drive115Instance'
import {
  decodeFolderRuleFromDesc,
  encodeFolderRuleIntoDesc,
  extractUserNoteFromFolderDesc,
  FOLDER_LABELS_STORAGE_KEY,
  FOLDER_RULES_STORAGE_KEY,
  sanitizeFolderLabelsMap,
  sanitizeFolderMetaRule,
  sanitizeFolderRulesMap,
} from './folderMeta'

const DEFAULT_SYNC_DELAY_MS = 120

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0)
    return Promise.resolve()
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('同步已取消', 'AbortError'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    function onAbort() {
      clearTimeout(timer)
      reject(signal?.reason ?? new DOMException('同步已取消', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export function readStoredFolderLabels(): FolderLabelsMap {
  if (typeof localStorage === 'undefined')
    return {}
  try {
    const raw = localStorage.getItem(FOLDER_LABELS_STORAGE_KEY)
    return raw ? sanitizeFolderLabelsMap(JSON.parse(raw)) : {}
  }
  catch {
    return {}
  }
}

export function writeStoredFolderLabels(labels: FolderLabelsMap): void {
  if (typeof localStorage === 'undefined')
    return
  try {
    localStorage.setItem(FOLDER_LABELS_STORAGE_KEY, JSON.stringify(sanitizeFolderLabelsMap(labels)))
  }
  catch {
    // 忽略 storage 配额异常
  }
}

export function readStoredFolderRules(): FolderRulesMap {
  if (typeof localStorage === 'undefined')
    return {}
  try {
    const raw = localStorage.getItem(FOLDER_RULES_STORAGE_KEY)
    return raw ? sanitizeFolderRulesMap(JSON.parse(raw)) : {}
  }
  catch {
    return {}
  }
}

export function writeStoredFolderRules(rules: FolderRulesMap): void {
  if (typeof localStorage === 'undefined')
    return
  try {
    localStorage.setItem(FOLDER_RULES_STORAGE_KEY, JSON.stringify(sanitizeFolderRulesMap(rules)))
  }
  catch {
    // 忽略 storage 配额异常
  }
}

function upsertStoredFolderRule(cid: string, rule: FolderMetaRule | null): FolderRulesMap {
  const current = readStoredFolderRules()
  const sanitized = sanitizeFolderMetaRule(rule)
  if (sanitized)
    current[cid] = sanitized
  else
    delete current[cid]
  writeStoredFolderRules(current)
  return current
}

interface RawLabeledEntry {
  fc?: unknown
  fid?: unknown
  cid?: unknown
}

function isFolderItem(raw: RawLabeledEntry): string | null {
  const fc = raw.fc
  const fid = raw.fid !== undefined && raw.fid !== null ? String(raw.fid).trim() : ''
  const cid = raw.cid !== undefined && raw.cid !== null ? String(raw.cid).trim() : ''
  if (fc === 0 || fc === '0' || (!fid && cid && cid !== '0'))
    return cid && cid !== '0' ? cid : null
  return null
}

/** 同步 115 网盘中带有标签的文件夹（用于子视频向下继承父目录标签） */
export async function syncDriveFolderLabels(options?: {
  delayMs?: number
  signal?: AbortSignal
}): Promise<{ folderLabels: FolderLabelsMap, folderCount: number, labelCount: number }> {
  const delayMs = options?.delayMs ?? DEFAULT_SYNC_DELAY_MS
  const labelsRes = await drive115.tag.getLabels({ offset: 0, limit: 200 })
  const tagList = Array.isArray(labelsRes.data?.list) ? labelsRes.data.list : []
  const folderLabels: FolderLabelsMap = {}

  for (let i = 0; i < tagList.length; i += 1) {
    if (options?.signal?.aborted)
      throw options.signal.reason ?? new DOMException('同步已取消', 'AbortError')

    const tag = tagList[i]
    const tagId = tag?.id !== undefined && tag?.id !== null ? String(tag.id).trim() : ''
    const tagName = typeof tag?.name === 'string' ? tag.name.trim() : ''
    if (!tagId || !tagName)
      continue

    const labelObj: IndexedVideoLabel = {
      id: tagId,
      name: tagName,
      ...(typeof tag?.color === 'string' && tag.color.trim() ? { color: tag.color.trim() } : {}),
    }

    let offset = 0
    const limit = 200
    while (true) {
      if (options?.signal?.aborted)
        throw options.signal.reason ?? new DOMException('同步已取消', 'AbortError')

      const res = await drive115.tag.getFilesByLabel({
        file_label: tagId,
        offset,
        limit,
        show_dir: 1,
      })
      const rows = Array.isArray(res.data) ? res.data as RawLabeledEntry[] : []
      for (const row of rows) {
        const folderCid = isFolderItem(row)
        if (!folderCid)
          continue
        const existing = folderLabels[folderCid] ?? []
        if (!existing.some(item => item.id === labelObj.id)) {
          existing.push(labelObj)
          folderLabels[folderCid] = existing
        }
      }

      if (rows.length < limit)
        break
      offset += rows.length
      await sleep(delayMs, options?.signal)
    }

    if (i < tagList.length - 1)
      await sleep(delayMs, options?.signal)
  }

  const sanitized = sanitizeFolderLabelsMap(folderLabels)
  writeStoredFolderLabels(sanitized)
  return {
    folderLabels: sanitized,
    folderCount: Object.keys(sanitized).length,
    labelCount: tagList.length,
  }
}

/** 从 115 读取指定文件夹的备注与目录规则，并刷新本地缓存 */
export async function readFolderRuleFromDrive(cid: string): Promise<{
  rule: FolderMetaRule | null
  userNote: string
  rawDesc: string
}> {
  const normalizedCid = cid.trim()
  if (!normalizedCid || normalizedCid === '0')
    return { rule: null, userNote: '', rawDesc: '' }

  const res = await drive115.file.getFileDesc({ file_id: normalizedCid })
  const rawDesc = String(res.desc || res.file_desc || '')
  const rule = decodeFolderRuleFromDesc(rawDesc)
  const userNote = extractUserNoteFromFolderDesc(rawDesc)
  upsertStoredFolderRule(normalizedCid, rule)
  return { rule, userNote, rawDesc }
}

/** 无损写入指定文件夹的目录规则到 115 备注，并刷新本地缓存 */
export async function writeFolderRuleToDrive(
  cid: string,
  rule: FolderMetaRule | null,
): Promise<{ savedDesc: string, rule: FolderMetaRule | null }> {
  const normalizedCid = cid.trim()
  if (!normalizedCid || normalizedCid === '0')
    throw new Error('无效的文件夹 CID')

  const res = await drive115.file.getFileDesc({ file_id: normalizedCid })
  const existingDesc = String(res.desc || res.file_desc || '')
  const sanitizedRule = sanitizeFolderMetaRule(
    rule ? { ...rule, updatedAt: rule.updatedAt || Date.now() } : null,
  )
  const savedDesc = encodeFolderRuleIntoDesc(existingDesc, sanitizedRule)
  const setRes = await drive115.file.setFileDesc({
    file_id: normalizedCid,
    file_desc: savedDesc,
  })
  if (!setRes.state)
    throw new Error(setRes.error || setRes.message || '写入文件夹备注失败')

  upsertStoredFolderRule(normalizedCid, sanitizedRule)
  return { savedDesc, rule: sanitizedRule }
}
