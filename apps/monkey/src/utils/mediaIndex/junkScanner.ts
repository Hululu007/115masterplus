import type { JunkCategory, JunkFileItem } from './adVideoDetect'
import { drive115 } from '@/utils/drive115Instance'
import { AD_IMAGE_SEARCH_KEYWORDS, isAdImageFile, JUNK_EXTENSION_GROUPS } from './adVideoDetect'
import { PROTECTED_FOLDER_NAMES } from './protectedFolders'

export {
  AD_DURATION_MAX_SEC,
  AD_DURATION_MIN_SEC,
  AD_IMAGE_SEARCH_KEYWORDS,
  AD_SAFE_MAX_SIZE_MB,
  AD_SIZE_MAX_MB,
  AD_SIZE_MIN_MB,
  clampAdMaxDurationSec,
  clampAdMaxSizeMB,
  DEFAULT_LIBRARY_AD_MATCH_MODE,
  DEFAULT_LIBRARY_AD_MAX_DURATION_SEC,
  DEFAULT_LIBRARY_AD_MAX_SIZE_MB,
  detectAdVideos,
  HARD_JUNK_VIDEO_NAMES,
  hasAdImagePattern,
  isAdImageExtension,
  isAdImageFile,
  isAdLibraryEntry,
  isAdVideo,
  isHardJunkLibraryEntry,
  isHardJunkVideoName,
  JUNK_EXTENSION_GROUPS,
  normalizeAdMatchMode,
} from './adVideoDetect'
export type {
  AdVideoCandidate,
  AdVideoDetectOptions,
  AdVideoMatchMode,
  JunkCategory,
  JunkFileItem,
} from './adVideoDetect'

export type JunkScannerDriveApi = Pick<typeof drive115.file, 'getFilesWithFallback' | 'searchFiles'>

const PAGE_LIMIT = 200

const VIDEO_FILE_EXTENSIONS = new Set([
  'mp4',
  'mkv',
  'avi',
  'mov',
  'wmv',
  'flv',
  'webm',
  'm4v',
  'mpg',
  'mpeg',
  'ts',
  'm2ts',
  'rmvb',
  'rm',
  '3gp',
  'iso',
  'vob',
  'f4v',
  'asf',
  'ogv',
  'divx',
  'm4s',
  'bdmv',
])

const ARCHIVE_FILE_EXTENSIONS = new Set([
  'zip',
  'rar',
  '7z',
  'tar',
  'gz',
  'tgz',
  'bz2',
  'xz',
  'zst',
  'cab',
  'arj',
  'lzh',
])

const SPLIT_ARCHIVE_RE = /\.(?:zip|rar|7z|tar|gz|tgz|bz2|xz|zst)(?:\.\d{1,3})?$/i
const SPLIT_ARCHIVE_EXT_RE = /^[zr]\d{2}$/i

/** 判断文件名/图标后缀是否为压缩包（含分卷压缩） */
export function isArchiveFile(name: string, ico?: string): boolean {
  const lowerIco = (ico ?? '').trim().toLowerCase()
  if (ARCHIVE_FILE_EXTENSIONS.has(lowerIco) || SPLIT_ARCHIVE_EXT_RE.test(lowerIco))
    return true
  const ext = extractExtension(name)
  if (ARCHIVE_FILE_EXTENSIONS.has(ext) || SPLIT_ARCHIVE_EXT_RE.test(ext))
    return true
  return SPLIT_ARCHIVE_RE.test(name.trim())
}

function isDriveVideoItem(raw: RawJunkDriveItem): boolean {
  if (raw.iv === 1 || raw.iv === '1')
    return true
  const lowerIco = (raw.ico ?? '').trim().toLowerCase()
  if (VIDEO_FILE_EXTENSIONS.has(lowerIco))
    return true
  const name = typeof raw.n === 'string' ? raw.n : ''
  return VIDEO_FILE_EXTENSIONS.has(extractExtension(name))
}

function extractExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1)
    return ''
  return name.slice(dot + 1).toLowerCase()
}

function classifyExtension(suffix: string): JunkCategory {
  const lower = suffix.toLowerCase()
  if ((JUNK_EXTENSION_GROUPS.web as readonly string[]).includes(lower))
    return 'web'
  if ((JUNK_EXTENSION_GROUPS.executable as readonly string[]).includes(lower))
    return 'executable'
  if ((JUNK_EXTENSION_GROUPS.adImage as readonly string[]).includes(lower))
    return 'adImage'
  return 'textMagnet'
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted)
    throw signal.reason ?? new DOMException('扫描已取消', 'AbortError')
}

function delayWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0)
    return Promise.resolve()

  return new Promise((resolve, reject) => {
    throwIfAborted(signal)

    let timer: ReturnType<typeof setTimeout> | undefined

    const onAbort = () => {
      if (timer !== undefined)
        clearTimeout(timer)
      reject(signal?.reason ?? new DOMException('扫描已取消', 'AbortError'))
    }

    timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)

    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

interface RawJunkDriveItem {
  fc?: number | string
  fid?: string | number
  pid?: string | number
  cid?: string | number
  pc?: string
  n?: string
  s?: number | string
  t?: number | string
  tu?: number | string
  ico?: string
  iv?: number | string
  play_long?: number | string
}

type DriveFilesItem = Awaited<ReturnType<JunkScannerDriveApi['getFilesWithFallback']>>['data'][number] | RawJunkDriveItem

function toJunkFileItem(
  item: DriveFilesItem,
  category: JunkCategory,
  reason: string,
  expectedSuffix?: string,
): JunkFileItem | null {
  const raw = item as RawJunkDriveItem
  if (raw.fc === 0 || raw.fc === '0')
    return null
  const fid = raw.fid !== undefined && raw.fid !== null ? String(raw.fid).trim() : ''
  const name = typeof raw.n === 'string' ? raw.n : ''
  if (!fid || !name)
    return null

  const suffix = (raw.ico || extractExtension(name)).toLowerCase()
  if (expectedSuffix && suffix !== expectedSuffix && !name.toLowerCase().endsWith(`.${expectedSuffix}`))
    return null

  const size = typeof raw.s === 'number' ? raw.s : Number(raw.s) || 0
  const mtime = Number(raw.tu || raw.t) || 0
  const cid = raw.pid !== undefined && raw.pid !== null
    ? String(raw.pid)
    : raw.cid !== undefined && raw.cid !== null
      ? String(raw.cid)
      : '0'
  const duration = Number(raw.play_long)

  return {
    fid,
    cid,
    pickCode: raw.pc || undefined,
    name,
    size,
    duration: Number.isFinite(duration) && duration > 0 ? duration : undefined,
    mtime,
    suffix,
    category,
    reason,
    isVideo: raw.iv === 1 || raw.iv === '1',
  }
}

function isAbortLikeError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted)
    return true
  return error instanceof DOMException && error.name === 'AbortError'
}

function extractRawFid(item: DriveFilesItem): string {
  const raw = item as RawJunkDriveItem
  return raw.fid !== undefined && raw.fid !== null ? String(raw.fid).trim() : ''
}

function isExcludedJunkItem(
  item: { fid: string, cid: string, isFolder?: boolean },
  excludedFids?: ReadonlySet<string>,
  excludedCids?: ReadonlySet<string>,
): boolean {
  if (excludedFids?.has(item.fid))
    return true
  if (item.cid && excludedCids?.has(item.cid))
    return true
  if (item.isFolder && excludedCids?.has(item.fid))
    return true
  return false
}

function collectPageJunkItems(
  list: DriveFilesItem[],
  seenRawFids: Set<string>,
  byFid: Map<string, JunkFileItem>,
  category: JunkCategory,
  reason: string,
  expectedSuffix?: string,
  excludedFids?: ReadonlySet<string>,
  excludedCids?: ReadonlySet<string>,
): { pageAdded: JunkFileItem[], sawNewRawFid: boolean } {
  const pageAdded: JunkFileItem[] = []
  let sawNewRawFid = false

  for (const raw of list) {
    const rawFid = extractRawFid(raw)
    if (rawFid && !seenRawFids.has(rawFid)) {
      seenRawFids.add(rawFid)
      sawNewRawFid = true
    }

    const mapped = toJunkFileItem(raw, category, reason, expectedSuffix)
    if (mapped && !byFid.has(mapped.fid) && !isExcludedJunkItem(mapped, excludedFids, excludedCids)) {
      byFid.set(mapped.fid, mapped)
      pageAdded.push(mapped)
    }
  }

  return { pageAdded, sawNewRawFid }
}

interface FolderScanNode {
  cid: string
  parentCid: string
  name: string
  mtime: number
  isRoot: boolean
  unreadable: boolean
  totalItemsSeen: number
  reportedCount: number
  directFileCount: number
  directTotalSize: number
  directHasVideo: boolean
  directArchiveCount: number
  childCids: string[]
}

/**
 * 广度优先扫描指定根目录下的空文件夹与垃圾文件夹（无视频内容的目录，含压缩包时标注提示）
 */
export async function scanDriveFolders(options: {
  rootCids?: string[]
  includeEmptyFolders?: boolean
  includeJunkFolders?: boolean
  excludedCids?: ReadonlySet<string>
  signal?: AbortSignal
  pageDelayMs?: number
  maxFolders?: number
  onBatch?: (added: JunkFileItem[]) => void
  onProgress?: (p: { scannedFolders: number, found: number }) => void
  driveApi?: JunkScannerDriveApi
}): Promise<JunkFileItem[]> {
  const includeEmptyFolders = options.includeEmptyFolders ?? true
  const includeJunkFolders = options.includeJunkFolders ?? false
  if (!includeEmptyFolders && !includeJunkFolders)
    return []

  const api = options.driveApi ?? drive115.file
  const pageDelayMs = options.pageDelayMs ?? 120
  const maxFolders = options.maxFolders ?? 2000
  const rawRoots = (options.rootCids ?? ['0'])
    .map(cid => cid.trim())
    .filter(Boolean)
  const rootCids = rawRoots.length > 0 ? Array.from(new Set(rawRoots)) : ['0']

  interface QueueNode {
    cid: string
    parentCid: string
    name: string
    mtime: number
    isRoot: boolean
  }

  const visited = new Set<string>()
  const nodeMap = new Map<string, FolderScanNode>()
  const visitOrder: FolderScanNode[] = []
  const queue: QueueNode[] = rootCids.map(cid => ({
    cid,
    parentCid: '',
    name: '',
    mtime: 0,
    isRoot: true,
  }))
  const results: JunkFileItem[] = []

  while (queue.length > 0 && visited.size < maxFolders) {
    throwIfAborted(options.signal)
    const entry = queue.shift()!
    if (visited.has(entry.cid))
      continue
    if (!entry.isRoot && options.excludedCids?.has(entry.cid))
      continue
    visited.add(entry.cid)

    const node: FolderScanNode = {
      cid: entry.cid,
      parentCid: entry.parentCid,
      name: entry.name,
      mtime: entry.mtime,
      isRoot: entry.isRoot,
      unreadable: false,
      totalItemsSeen: 0,
      reportedCount: 0,
      directFileCount: 0,
      directTotalSize: 0,
      directHasVideo: false,
      directArchiveCount: 0,
      childCids: [],
    }
    const childFolders: QueueNode[] = []

    try {
      let offset = 0
      while (true) {
        throwIfAborted(options.signal)
        const res = await api.getFilesWithFallback(
          {
            aid: 1,
            cid: node.cid,
            offset,
            limit: PAGE_LIMIT,
            show_dir: 1,
            cur: 1,
            format: 'json',
          },
          options.signal,
        )
        if (res.state === false) {
          node.unreadable = true
          break
        }

        const list = Array.isArray(res.data) ? res.data : []
        node.totalItemsSeen += list.length
        const countNum = Number((res as { count?: unknown }).count)
        if (Number.isFinite(countNum) && countNum > node.reportedCount)
          node.reportedCount = countNum

        for (const item of list) {
          const raw = item as RawJunkDriveItem
          if (raw.fc === 0 || raw.fc === '0') {
            const childCid = raw.cid !== undefined && raw.cid !== null ? String(raw.cid).trim() : ''
            const childName = typeof raw.n === 'string' ? raw.n : ''
            if (!childCid || !childName)
              continue
            node.childCids.push(childCid)
            if (!visited.has(childCid)) {
              childFolders.push({
                cid: childCid,
                parentCid: node.cid,
                name: childName,
                mtime: Number(raw.tu || raw.t) || 0,
                isRoot: false,
              })
            }
            continue
          }

          const size = typeof raw.s === 'number' ? raw.s : Number(raw.s) || 0
          const fileName = typeof raw.n === 'string' ? raw.n : ''
          node.directFileCount += 1
          node.directTotalSize += size
          if (isDriveVideoItem(raw))
            node.directHasVideo = true
          else if (isArchiveFile(fileName, raw.ico))
            node.directArchiveCount += 1
        }

        if (list.length < PAGE_LIMIT)
          break
        offset += PAGE_LIMIT
        await delayWithAbort(pageDelayMs, options.signal)
      }
    }
    catch (error) {
      if (isAbortLikeError(error, options.signal))
        throw error
      node.unreadable = true
    }

    nodeMap.set(node.cid, node)
    visitOrder.push(node)

    if (!node.unreadable) {
      const isProtected = PROTECTED_FOLDER_NAMES.has(node.name.trim().toLowerCase())
      if (
        includeEmptyFolders
        && !node.isRoot
        && node.cid !== '0'
        && node.parentCid
        && node.totalItemsSeen === 0
        && node.reportedCount === 0
        && !isProtected
      ) {
        const emptyItem: JunkFileItem = {
          fid: node.cid,
          cid: node.parentCid,
          name: node.name,
          size: 0,
          mtime: node.mtime,
          suffix: '',
          category: 'emptyFolder',
          reason: '空文件夹（无任何文件或子目录）',
          isVideo: false,
          isFolder: true,
        }
        results.push(emptyItem)
        options.onBatch?.([emptyItem])
      }
      else {
        for (const child of childFolders) {
          if (!visited.has(child.cid))
            queue.push(child)
        }
      }
    }

    options.onProgress?.({
      scannedFolders: visited.size,
      found: results.length,
    })

    if (queue.length > 0 && visited.size < maxFolders)
      await delayWithAbort(pageDelayMs, options.signal)
  }

  if (includeJunkFolders) {
    interface SubtreeStats {
      hasUnreadable: boolean
      hasVideo: boolean
      fileCount: number
      totalSize: number
      archiveCount: number
      isEmpty: boolean
      isJunkFolder: boolean
    }
    const statsMap = new Map<string, SubtreeStats>()

    for (let i = visitOrder.length - 1; i >= 0; i -= 1) {
      const node = visitOrder[i]!
      let hasUnreadable = node.unreadable
      let hasVideo = node.directHasVideo
      let fileCount = node.directFileCount
      let totalSize = node.directTotalSize
      let archiveCount = node.directArchiveCount

      for (const childCid of node.childCids) {
        const childStats = statsMap.get(childCid)
        if (!childStats) {
          hasUnreadable = true
          continue
        }
        if (childStats.hasUnreadable)
          hasUnreadable = true
        if (childStats.hasVideo)
          hasVideo = true
        fileCount += childStats.fileCount
        totalSize += childStats.totalSize
        archiveCount += childStats.archiveCount
      }

      const isEmpty = !node.unreadable && node.totalItemsSeen === 0 && node.reportedCount === 0
      statsMap.set(node.cid, {
        hasUnreadable,
        hasVideo,
        fileCount,
        totalSize,
        archiveCount,
        isEmpty,
        isJunkFolder: !hasUnreadable && !hasVideo && !isEmpty,
      })
    }

    const emittedJunkCids = new Set<string>()
    const junkBatch: JunkFileItem[] = []

    for (const node of visitOrder) {
      const stats = statsMap.get(node.cid)
      if (!stats?.isJunkFolder)
        continue
      const isProtected = PROTECTED_FOLDER_NAMES.has(node.name.trim().toLowerCase())
      if (node.isRoot || node.cid === '0' || !node.parentCid || isProtected)
        continue
      if (options.excludedCids?.has(node.cid))
        continue
      if (emittedJunkCids.has(node.parentCid)) {
        emittedJunkCids.add(node.cid)
        continue
      }

      emittedJunkCids.add(node.cid)
      const hasArchive = stats.archiveCount > 0
      const reason = hasArchive
        ? `无视频内容（含 ${stats.archiveCount} 个压缩包，共 ${stats.fileCount} 个文件，请人工检查）`
        : stats.fileCount > 0
          ? `无视频内容（共 ${stats.fileCount} 个非视频文件）`
          : '无视频内容（仅含空子目录）'

      const junkItem: JunkFileItem = {
        fid: node.cid,
        cid: node.parentCid,
        name: node.name,
        size: stats.totalSize,
        mtime: node.mtime,
        suffix: '',
        category: 'junkFolder',
        reason,
        isVideo: false,
        isFolder: true,
        fileCount: stats.fileCount,
        ...(hasArchive ? { hasArchive: true, archiveCount: stats.archiveCount } : {}),
      }
      results.push(junkItem)
      junkBatch.push(junkItem)
    }

    if (junkBatch.length > 0)
      options.onBatch?.(junkBatch)

    options.onProgress?.({
      scannedFolders: visited.size,
      found: results.length,
    })
  }

  return results
}

/**
 * 广度优先扫描指定根目录下的空文件夹（自动跳过根目录与系统保护目录，不可读目录视作非空）
 */
export async function scanDriveEmptyFolders(options: {
  rootCids?: string[]
  signal?: AbortSignal
  pageDelayMs?: number
  maxFolders?: number
  onBatch?: (added: JunkFileItem[]) => void
  onProgress?: (p: { scannedFolders: number, found: number }) => void
  driveApi?: JunkScannerDriveApi
}): Promise<JunkFileItem[]> {
  return scanDriveFolders({
    ...options,
    includeEmptyFolders: true,
    includeJunkFolders: false,
  })
}

/**
 * 按指定后缀列表（及可选磁力关键词搜索、空文件夹扫描）扫描网盘垃圾文件
 */
export async function scanDriveJunkFiles(options: {
  rootCid?: string
  suffixes: string[]
  includeMagnetSearch?: boolean
  includeAdImages?: boolean
  includeEmptyFolders?: boolean
  includeJunkFolders?: boolean
  emptyFolderRootCids?: string[]
  excludedFids?: ReadonlySet<string>
  excludedCids?: ReadonlySet<string>
  signal?: AbortSignal
  pageDelayMs?: number
  onBatch?: (added: JunkFileItem[]) => void
  onProgress?: (p: {
    scannedSuffixes: number
    totalSuffixes: number
    currentLabel: string
    found: number
  }) => void
  driveApi?: JunkScannerDriveApi
}): Promise<JunkFileItem[]> {
  const api = options.driveApi ?? drive115.file
  const rootCid = options.rootCid ?? '0'
  const pageDelayMs = options.pageDelayMs ?? 300
  const suffixes = Array.from(new Set(
    options.suffixes
      .map(s => s.trim().replace(/^\./, '').toLowerCase())
      .filter(Boolean),
  ))
  const shouldScanFolders = Boolean(options.includeEmptyFolders || options.includeJunkFolders)

  const totalSuffixes = suffixes.length
    + (options.includeMagnetSearch ? 1 : 0)
    + (options.includeAdImages ? AD_IMAGE_SEARCH_KEYWORDS.length : 0)
    + (shouldScanFolders ? 1 : 0)
  const byFid = new Map<string, JunkFileItem>()
  let scannedSuffixes = 0
  let succeededTasks = 0
  let firstError: unknown

  async function scanSuffixList(targetSuffixes: string[]) {
    for (const suffix of targetSuffixes) {
      throwIfAborted(options.signal)
      let offset = 0
      let suffixSucceeded = false

      try {
        let useFallbackListing = false
        const seenRawFids = new Set<string>()
        while (true) {
          throwIfAborted(options.signal)

          let list: DriveFilesItem[] = []
          if (!useFallbackListing) {
            try {
              const searchRes = await api.searchFiles(
                {
                  aid: 1,
                  cid: rootCid,
                  search_value: `.${suffix}`,
                  suffix,
                  offset,
                  limit: PAGE_LIMIT,
                  fc: 2,
                  show_dir: 0,
                  format: 'json',
                },
                options.signal,
              )
              list = Array.isArray(searchRes.data) ? searchRes.data : []
              if (offset === 0 && list.length === 0)
                useFallbackListing = true
            }
            catch (searchError) {
              if (isAbortLikeError(searchError, options.signal))
                throw searchError
              useFallbackListing = true
            }
          }

          if (useFallbackListing) {
            const fallbackRes = await api.getFilesWithFallback(
              {
                aid: 1,
                cid: rootCid,
                offset,
                limit: PAGE_LIMIT,
                show_dir: 0,
                suffix,
                r_all: 1,
                o: 'user_ptime',
                asc: 0,
                custom_order: 1,
                format: 'json',
                cur: 0,
                natsort: 0,
              },
              options.signal,
            )
            list = Array.isArray(fallbackRes.data) ? fallbackRes.data : []
          }

          const category = classifyExtension(suffix)
          const { pageAdded, sawNewRawFid } = collectPageJunkItems(
            list,
            seenRawFids,
            byFid,
            category,
            `匹配后缀 .${suffix}`,
            suffix,
            options.excludedFids,
            options.excludedCids,
          )
          if (pageAdded.length > 0)
            options.onBatch?.(pageAdded)

          suffixSucceeded = true

          if (list.length < PAGE_LIMIT || (list.length > 0 && !sawNewRawFid))
            break

          options.onProgress?.({
            scannedSuffixes,
            totalSuffixes,
            currentLabel: `.${suffix}`,
            found: byFid.size,
          })

          offset += PAGE_LIMIT
          await delayWithAbort(pageDelayMs, options.signal)
        }
      }
      catch (error) {
        if (isAbortLikeError(error, options.signal))
          throw error
        if (firstError === undefined)
          firstError = error
      }

      if (suffixSucceeded)
        succeededTasks += 1

      scannedSuffixes += 1
      options.onProgress?.({
        scannedSuffixes,
        totalSuffixes,
        currentLabel: `.${suffix}`,
        found: byFid.size,
      })

      if (scannedSuffixes < totalSuffixes)
        await delayWithAbort(pageDelayMs, options.signal)
    }
  }

  const webSuffixes = suffixes.filter(s => classifyExtension(s) === 'web')
  const remainingSuffixes = suffixes.filter(s => classifyExtension(s) !== 'web')

  // 1. 网页 / 快捷方式
  await scanSuffixList(webSuffixes)

  // 2. 广告图片
  if (options.includeAdImages) {
    for (const keyword of AD_IMAGE_SEARCH_KEYWORDS) {
      throwIfAborted(options.signal)
      let offset = 0
      let keywordSucceeded = false

      try {
        const seenRawFids = new Set<string>()
        while (true) {
          throwIfAborted(options.signal)

          const res = await api.searchFiles(
            {
              aid: 1,
              cid: rootCid,
              search_value: keyword,
              offset,
              limit: PAGE_LIMIT,
              fc: 2,
              show_dir: 0,
              format: 'json',
            },
            options.signal,
          )

          const list = Array.isArray(res.data) ? res.data : []
          const pageAdded: JunkFileItem[] = []
          let sawNewRawFid = false

          for (const raw of list) {
            const rawFid = extractRawFid(raw)
            if (rawFid && !seenRawFids.has(rawFid)) {
              seenRawFids.add(rawFid)
              sawNewRawFid = true
            }

            const rawItem = raw as RawJunkDriveItem
            const rawName = typeof rawItem.n === 'string' ? rawItem.n : ''
            if (!isAdImageFile(rawName, rawItem.ico))
              continue

            const mapped = toJunkFileItem(raw, 'adImage', '广告/推广图片（命中文件名特征）')
            if (mapped && !byFid.has(mapped.fid) && !isExcludedJunkItem(mapped, options.excludedFids, options.excludedCids)) {
              byFid.set(mapped.fid, mapped)
              pageAdded.push(mapped)
            }
          }

          if (pageAdded.length > 0)
            options.onBatch?.(pageAdded)

          keywordSucceeded = true

          if (list.length < PAGE_LIMIT || (list.length > 0 && !sawNewRawFid))
            break

          options.onProgress?.({
            scannedSuffixes,
            totalSuffixes,
            currentLabel: `广告图片 (${keyword})`,
            found: byFid.size,
          })

          offset += PAGE_LIMIT
          await delayWithAbort(pageDelayMs, options.signal)
        }
      }
      catch (error) {
        if (isAbortLikeError(error, options.signal))
          throw error
        if (firstError === undefined)
          firstError = error
      }

      if (keywordSucceeded)
        succeededTasks += 1

      scannedSuffixes += 1
      options.onProgress?.({
        scannedSuffixes,
        totalSuffixes,
        currentLabel: `广告图片 (${keyword})`,
        found: byFid.size,
      })

      if (scannedSuffixes < totalSuffixes)
        await delayWithAbort(pageDelayMs, options.signal)
    }
  }

  // 3. 文本 / 磁力 / 种子 及其他后缀（如安装包/脚本）
  await scanSuffixList(remainingSuffixes)

  if (options.includeMagnetSearch) {
    throwIfAborted(options.signal)
    let offset = 0
    let magnetSucceeded = false

    try {
      const seenRawFids = new Set<string>()
      while (true) {
        throwIfAborted(options.signal)

        const res = await api.searchFiles(
          {
            aid: 1,
            cid: rootCid,
            search_value: 'magnet',
            offset,
            limit: PAGE_LIMIT,
            fc: 2,
            show_dir: 0,
            format: 'json',
          },
          options.signal,
        )

        const list = Array.isArray(res.data) ? res.data : []
        const { pageAdded, sawNewRawFid } = collectPageJunkItems(
          list,
          seenRawFids,
          byFid,
          'textMagnet',
          '匹配磁力关键词搜索',
          undefined,
          options.excludedFids,
          options.excludedCids,
        )
        if (pageAdded.length > 0)
          options.onBatch?.(pageAdded)

        magnetSucceeded = true

        if (list.length < PAGE_LIMIT || (list.length > 0 && !sawNewRawFid))
          break

        options.onProgress?.({
          scannedSuffixes,
          totalSuffixes,
          currentLabel: 'magnet 搜索',
          found: byFid.size,
        })

        offset += PAGE_LIMIT
        await delayWithAbort(pageDelayMs, options.signal)
      }
    }
    catch (error) {
      if (isAbortLikeError(error, options.signal))
        throw error
      if (firstError === undefined)
        firstError = error
    }

    if (magnetSucceeded)
      succeededTasks += 1

    scannedSuffixes += 1
    options.onProgress?.({
      scannedSuffixes,
      totalSuffixes,
      currentLabel: 'magnet 搜索',
      found: byFid.size,
    })
  }

  if (shouldScanFolders) {
    throwIfAborted(options.signal)
    let folderSucceeded = false
    const scanLabel = options.includeEmptyFolders && options.includeJunkFolders
      ? '空文件夹 / 垃圾文件夹'
      : options.includeJunkFolders
        ? '垃圾文件夹'
        : '空文件夹'
    try {
      const folderRoots = options.emptyFolderRootCids?.length
        ? options.emptyFolderRootCids
        : [rootCid]
      await scanDriveFolders({
        rootCids: folderRoots,
        includeEmptyFolders: Boolean(options.includeEmptyFolders),
        includeJunkFolders: Boolean(options.includeJunkFolders),
        excludedCids: options.excludedCids,
        signal: options.signal,
        pageDelayMs: Math.min(pageDelayMs, 120),
        driveApi: api,
        onBatch: (added) => {
          const fresh: JunkFileItem[] = []
          for (const item of added) {
            if (!byFid.has(item.fid) && !isExcludedJunkItem(item, options.excludedFids, options.excludedCids)) {
              byFid.set(item.fid, item)
              fresh.push(item)
            }
          }
          if (fresh.length > 0)
            options.onBatch?.(fresh)
        },
        onProgress: (p) => {
          options.onProgress?.({
            scannedSuffixes,
            totalSuffixes,
            currentLabel: `${scanLabel}（已查 ${p.scannedFolders} 个目录）`,
            found: byFid.size,
          })
        },
      })
      folderSucceeded = true
    }
    catch (error) {
      if (isAbortLikeError(error, options.signal))
        throw error
      if (firstError === undefined)
        firstError = error
    }

    if (folderSucceeded)
      succeededTasks += 1

    scannedSuffixes += 1
    options.onProgress?.({
      scannedSuffixes,
      totalSuffixes,
      currentLabel: scanLabel,
      found: byFid.size,
    })
  }

  if (totalSuffixes > 0 && succeededTasks === 0 && firstError !== undefined)
    throw firstError

  return Array.from(byFid.values())
}
