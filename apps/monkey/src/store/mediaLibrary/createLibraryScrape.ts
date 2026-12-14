import type { ComputedRef, Ref, ShallowRef } from 'vue'
import type { BackgroundScrapeState } from './types'
import type {
  IndexedVideo,
  LibraryEntry,
  LibraryIndex,
  ScrapeResult,
  UnifiedMediaMeta,
} from '@/utils/mediaIndex'
import type { Scheduler } from '@/utils/scheduler'
import { folderPathResolver } from '@/utils/driveFolderPath'
import { normalizeAvNumber } from '@/utils/jav/jav'
import {
  clearAllScrapeMissed,
  clearScrapeMissed,
  enrichCinemaMetaByExternalId,
  markScrapeMissed,
  needsCinemaFolderFallback,
  needsCinemaMetaEnrichment,
  normalizeManualAvNumber,
  posterThumbCache,
  sanitizeManualAvBindings,
  scrapeCinemaMetaDetailed,
  scrapeJavMetaDetailed,
} from '@/utils/mediaIndex'
import { SchedulerError, TaskStatus } from '@/utils/scheduler'

const BG_SCRAPE_CONCURRENCY = 3
const BG_SCRAPE_WORKER_MIN_DELAY_MS = 250
const BG_SCRAPE_WORKER_MAX_DELAY_MS = 500
const BG_SCRAPE_CIRCUIT_THRESHOLD = 3
const BG_SCRAPE_REBUILD_BATCH = 15
const BG_SCRAPE_REBUILD_INTERVAL_MS = 15000

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted)
    return Promise.resolve()
  return new Promise((resolve) => {
    let timer: ReturnType<typeof globalThis.setTimeout> | undefined
    const onAbort = () => {
      if (timer !== undefined)
        globalThis.clearTimeout(timer)
      resolve()
    }
    timer = globalThis.setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

export interface LibraryScrapeContext {
  videos: ShallowRef<IndexedVideo[]>
  metaMap: ShallowRef<Map<string, UnifiedMediaMeta>>
  libraryIndex: ShallowRef<LibraryIndex>
  visibleEntries: ComputedRef<LibraryEntry[]>
  filteredEntries: ComputedRef<LibraryEntry[]>
  manualAvBindings: Ref<Record<string, string>>
  scrapingKeys: ShallowRef<Set<string>>
  viewportScrapingKeys: ShallowRef<Set<string>>
  missedScrapeKeys: ShallowRef<Set<string>>
  attemptedScrapeKeys: Set<string>
  bgScrapeState: ShallowRef<BackgroundScrapeState>
  bgScrapeReason: ShallowRef<string>
  bgScrapeProcessed: ShallowRef<number>
  bgScrapePendingCount: ComputedRef<number>
  scrapeScheduler: Scheduler<ScrapeResult>
  rebuildEntries: (options?: { preserveDuplicates?: boolean }) => void
  patchEntryMeta?: (mediaKey: string, meta: UnifiedMediaMeta) => boolean
  scheduleDeferredIndexRefresh?: (delayMs?: number) => void
  bumpCustomCoverVersion: (mediaKey: string) => void
  logger: { warn: (...args: unknown[]) => void }
}

export function isCinemaEntry(entry: LibraryEntry): boolean {
  return entry.kind === 'movie' || entry.kind === 'tv'
}

export function isScrapableEntry(entry: LibraryEntry): boolean {
  if (entry.kind === 'collection')
    return false
  if (entry.customScrapeMode === 'folder_collection' || entry.customScrapeMode === 'none')
    return false
  return (entry.kind === 'jav' && Boolean(entry.externalId)) || isCinemaEntry(entry)
}

export function createLibraryScrape(ctx: LibraryScrapeContext) {
  let bgScrapeController: AbortController | null = null
  let viewportRebuildTimer: ReturnType<typeof setTimeout> | null = null
  const attemptedEnrichKeys = new Set<string>()

  function scheduleViewportRebuild() {
    if (viewportRebuildTimer)
      clearTimeout(viewportRebuildTimer)
    viewportRebuildTimer = setTimeout(() => {
      viewportRebuildTimer = null
      if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => {
          ctx.rebuildEntries({ preserveDuplicates: true })
        }, { timeout: 1000 })
      }
      else {
        ctx.rebuildEntries({ preserveDuplicates: true })
      }
    }, 350)
  }

  function updateScrapingKeys(mediaKey: string, active: boolean) {
    const next = new Set(ctx.scrapingKeys.value)
    if (active)
      next.add(mediaKey)
    else
      next.delete(mediaKey)
    ctx.scrapingKeys.value = next
  }

  function updateViewportScrapingKeys(mediaKey: string, active: boolean) {
    const next = new Set(ctx.viewportScrapingKeys.value)
    if (active)
      next.add(mediaKey)
    else
      next.delete(mediaKey)
    ctx.viewportScrapingKeys.value = next
  }

  function addMissedScrapeKey(mediaKey: string, avNumber: string) {
    const next = new Set(ctx.missedScrapeKeys.value)
    next.add(mediaKey)
    ctx.missedScrapeKeys.value = next
    void markScrapeMissed(mediaKey, avNumber)
  }

  function removeMissedScrapeKey(mediaKey: string) {
    if (!ctx.missedScrapeKeys.value.has(mediaKey))
      return
    const next = new Set(ctx.missedScrapeKeys.value)
    next.delete(mediaKey)
    ctx.missedScrapeKeys.value = next
    void clearScrapeMissed(mediaKey)
  }

  function getManualAvBinding(mediaKey: string): string | undefined {
    return ctx.manualAvBindings.value[mediaKey]
  }

  function setManualAvBinding(mediaKey: string, avNumber: string | null) {
    const key = mediaKey.trim()
    if (!key)
      return
    const next = { ...ctx.manualAvBindings.value }
    const normalized = avNumber ? normalizeManualAvNumber(avNumber) : ''
    if (normalized)
      next[key] = normalized
    else
      delete next[key]
    ctx.manualAvBindings.value = sanitizeManualAvBindings(next)
  }

  function getNaturalEntryAvNumber(entry: LibraryEntry): string {
    const fileIdSet = new Set(entry.files.map(file => file.fid))
    for (const video of ctx.videos.value) {
      if (fileIdSet.has(video.fid) && video.avNumber?.trim())
        return normalizeManualAvNumber(video.avNumber)
    }
    return ''
  }

  function applyScrapedMeta(
    entry: LibraryEntry,
    scraped: UnifiedMediaMeta,
    clearEntryKey = false,
  ): UnifiedMediaMeta {
    const nextMap = new Map(ctx.metaMap.value)
    if (isCinemaEntry(entry)) {
      const patched: UnifiedMediaMeta = { ...scraped, mediaKey: entry.mediaKey }
      nextMap.set(entry.mediaKey, patched)
      ctx.metaMap.value = nextMap
      return patched
    }
    const targetKey = scraped.mediaKey || entry.mediaKey
    if (clearEntryKey && targetKey !== entry.mediaKey)
      nextMap.delete(entry.mediaKey)
    nextMap.set(targetKey, scraped)
    ctx.metaMap.value = nextMap
    return { ...scraped, mediaKey: entry.mediaKey }
  }

  /** 后备来源补全演员表后回写元数据并刷新列表。 */
  function upgradeEntryMeta(entry: LibraryEntry, clearEntryKey = false) {
    return (meta: UnifiedMediaMeta) => {
      const patched = applyScrapedMeta(entry, meta, clearEntryKey)
      if (ctx.patchEntryMeta?.(entry.mediaKey, patched))
        ctx.scheduleDeferredIndexRefresh?.(3000)
      else
        ctx.rebuildEntries({ preserveDuplicates: true })
    }
  }

  async function scrapeEntryByKind(
    entry: LibraryEntry,
    customQuery?: string,
    options?: {
      forceRefresh?: boolean
      preferredPrimaryOffset?: number
      onUpgrade?: (meta: UnifiedMediaMeta) => void
    },
  ): Promise<ScrapeResult> {
    if (isCinemaEntry(entry)) {
      const primaryFile = entry.files[0]
      const cid = primaryFile?.cid?.trim() ?? ''
      const filename = primaryFile?.name ?? ''
      if (
        !customQuery?.trim()
        && cid
        && cid !== '0'
        && needsCinemaFolderFallback(filename)
        && !folderPathResolver.getCached(cid)
      ) {
        await folderPathResolver.syncCids([cid]).catch(() => {})
      }
      const folderName = folderPathResolver.getCached(cid)?.name
      return scrapeCinemaMetaDetailed({
        mediaKey: entry.mediaKey,
        filename,
        ...(folderName ? { folderName } : {}),
        customQuery,
        kindHint: entry.kind as 'movie' | 'tv',
      })
    }
    const targetAv = normalizeManualAvNumber(
      customQuery || ctx.manualAvBindings.value[entry.mediaKey] || entry.externalId || '',
    )
    return scrapeJavMetaDetailed(targetAv, options)
  }

  function enqueueScrape(mediaKey: string) {
    const entry = ctx.libraryIndex.value.entryMap.get(mediaKey)
    if (!entry || entry.meta !== null || !isScrapableEntry(entry))
      return
    if (
      ctx.attemptedScrapeKeys.has(mediaKey)
      || ctx.scrapingKeys.value.has(mediaKey)
      || ctx.missedScrapeKeys.value.has(mediaKey)
    ) {
      return
    }

    const missRef = entry.externalId || entry.files[0]?.name || mediaKey
    updateScrapingKeys(mediaKey, true)
    updateViewportScrapingKeys(mediaKey, true)

    void ctx.scrapeScheduler.add(
      () => scrapeEntryByKind(entry, undefined, { onUpgrade: upgradeEntryMeta(entry) }),
      { id: mediaKey, immediate: true, action: 'push' },
    ).then((result) => {
      ctx.attemptedScrapeKeys.add(mediaKey)
      updateScrapingKeys(mediaKey, false)
      updateViewportScrapingKeys(mediaKey, false)
      if (result.status === 'ok') {
        removeMissedScrapeKey(mediaKey)
        const patched = applyScrapedMeta(entry, result.meta)
        if (ctx.patchEntryMeta?.(entry.mediaKey, patched)) {
          ctx.scheduleDeferredIndexRefresh?.(3000)
          return
        }
        scheduleViewportRebuild()
        return
      }
      if (result.status === 'not_found')
        addMissedScrapeKey(mediaKey, missRef)
    }).catch((error) => {
      updateScrapingKeys(mediaKey, false)
      updateViewportScrapingKeys(mediaKey, false)
      if (error instanceof SchedulerError.TaskCancelled || error instanceof SchedulerError.TaskExist)
        return
      ctx.attemptedScrapeKeys.add(mediaKey)
      ctx.logger.warn('视口按需刮削失败', mediaKey, error)
    })
  }

  function cancelScrape(mediaKey: string) {
    const task = ctx.scrapeScheduler.get(mediaKey)
    if (task && task.status === TaskStatus.Pending) {
      ctx.scrapeScheduler.cancel(mediaKey)
      updateScrapingKeys(mediaKey, false)
      updateViewportScrapingKeys(mediaKey, false)
    }
  }

  async function resetManualMatch(mediaKey: string): Promise<void> {
    setManualAvBinding(mediaKey, null)
    ctx.attemptedScrapeKeys.delete(mediaKey)
    removeMissedScrapeKey(mediaKey)
    await posterThumbCache.remove(mediaKey).catch(() => {})
    ctx.bumpCustomCoverVersion(mediaKey)
    ctx.rebuildEntries()
  }

  async function rescrape(
    mediaKey: string,
    customInput?: string,
    options?: { forceRefresh?: boolean },
  ): Promise<UnifiedMediaMeta | null> {
    const entry = ctx.libraryIndex.value.entryMap.get(mediaKey)
    if (!entry)
      return null

    const trimmedInput = customInput?.trim() ?? ''
    const cinema = isCinemaEntry(entry)
    const targetQuery = cinema
      ? (trimmedInput || entry.files[0]?.name || '')
      : normalizeManualAvNumber(trimmedInput || ctx.manualAvBindings.value[mediaKey] || entry.externalId || '')
    if (!targetQuery)
      return null

    const isSameJavTarget = !cinema
      && Boolean(trimmedInput)
      && Boolean(entry.externalId)
      && normalizeAvNumber(trimmedInput) === normalizeAvNumber(entry.externalId)
    const forceRefresh = options?.forceRefresh ?? (!trimmedInput || isSameJavTarget)

    ctx.attemptedScrapeKeys.delete(mediaKey)
    removeMissedScrapeKey(mediaKey)
    updateScrapingKeys(mediaKey, true)
    try {
      const result = await scrapeEntryByKind(entry, trimmedInput || undefined, { forceRefresh, onUpgrade: upgradeEntryMeta(entry, true) })
      if (result.status !== 'ok') {
        if (result.status === 'not_found')
          addMissedScrapeKey(mediaKey, targetQuery)
        return null
      }

      if (!cinema && trimmedInput) {
        const boundAv = normalizeManualAvNumber(result.meta.externalId || targetQuery)
        const naturalAv = getNaturalEntryAvNumber(entry)
        if (!naturalAv || normalizeAvNumber(boundAv) !== normalizeAvNumber(naturalAv))
          setManualAvBinding(mediaKey, boundAv)
        else
          setManualAvBinding(mediaKey, null)
      }

      const patched = applyScrapedMeta(entry, result.meta, true)
      await posterThumbCache.remove(mediaKey).catch(() => {})
      ctx.bumpCustomCoverVersion(mediaKey)
      ctx.rebuildEntries({ preserveDuplicates: true })
      return patched
    }
    finally {
      ctx.attemptedScrapeKeys.add(mediaKey)
      updateScrapingKeys(mediaKey, false)
    }
  }

  function isPendingScrapeCandidate(entry: LibraryEntry): boolean {
    return isScrapableEntry(entry)
      && entry.meta === null
      && !ctx.missedScrapeKeys.value.has(entry.mediaKey)
      && !ctx.scrapingKeys.value.has(entry.mediaKey)
      && !ctx.attemptedScrapeKeys.has(entry.mediaKey)
  }

  function isPendingEnrichCandidate(entry: LibraryEntry): boolean {
    return (
      isCinemaEntry(entry)
      && needsCinemaMetaEnrichment(entry.meta)
      && !attemptedEnrichKeys.has(entry.mediaKey)
      && !ctx.scrapingKeys.value.has(entry.mediaKey)
    )
  }

  async function enrichCinemaMeta(mediaKey: string): Promise<void> {
    const entry = ctx.libraryIndex.value.entryMap.get(mediaKey)
    if (!entry || !isCinemaEntry(entry) || !entry.meta || !needsCinemaMetaEnrichment(entry.meta))
      return
    if (attemptedEnrichKeys.has(mediaKey))
      return

    attemptedEnrichKeys.add(mediaKey)
    try {
      const result = await enrichCinemaMetaByExternalId(entry.meta)
      if (result.status === 'ok') {
        applyScrapedMeta(entry, result.meta)
        scheduleViewportRebuild()
      }
    }
    catch {
      // 详情页静默补全失败时不打断正常浏览
    }
  }

  function getNextBackgroundCandidate(activeKeys: ReadonlySet<string>): LibraryEntry | undefined {
    const canPick = (entry: LibraryEntry) => !activeKeys.has(entry.mediaKey) && isPendingScrapeCandidate(entry)
    const canEnrich = (entry: LibraryEntry) => !activeKeys.has(entry.mediaKey) && isPendingEnrichCandidate(entry)
    return ctx.filteredEntries.value.find(canPick)
      ?? ctx.visibleEntries.value.find(canPick)
      ?? ctx.filteredEntries.value.find(canEnrich)
      ?? ctx.visibleEntries.value.find(canEnrich)
  }

  async function runBackgroundScrapeLoop(controller: AbortController) {
    let consecutiveBlocks = 0
    let pendingRebuilds = 0
    let lastRebuildAt = Date.now()
    let taskSeq = 0
    let circuitOpened = false
    const activeKeys = new Set<string>()

    const flushRebuilds = () => {
      if (pendingRebuilds <= 0)
        return
      pendingRebuilds = 0
      lastRebuildAt = Date.now()
      ctx.rebuildEntries({ preserveDuplicates: true })
    }

    const isStopped = () => controller.signal.aborted || circuitOpened

    const runWorker = async () => {
      while (!isStopped()) {
        while (!isStopped() && ctx.viewportScrapingKeys.value.size > 0)
          await sleepWithAbort(250, controller.signal)
        if (isStopped())
          break

        const candidate = getNextBackgroundCandidate(activeKeys)
        if (!candidate)
          break

        const { mediaKey } = candidate
        activeKeys.add(mediaKey)
        const preferredPrimaryOffset = taskSeq
        taskSeq += 1
        const missRef = candidate.externalId || candidate.files[0]?.name || mediaKey
        const isEnrichTask = candidate.meta !== null && needsCinemaMetaEnrichment(candidate.meta)
        if (isEnrichTask)
          attemptedEnrichKeys.add(mediaKey)
        updateScrapingKeys(mediaKey, true)
        let result: ScrapeResult
        try {
          result = isEnrichTask
            ? await enrichCinemaMetaByExternalId(candidate.meta!)
            : await scrapeEntryByKind(candidate, undefined, { preferredPrimaryOffset })
        }
        catch (error) {
          result = {
            status: 'network_error',
            reason: error instanceof Error ? error.message : String(error ?? '未知错误'),
          }
        }
        finally {
          activeKeys.delete(mediaKey)
          updateScrapingKeys(mediaKey, false)
        }

        if (controller.signal.aborted || circuitOpened)
          break

        ctx.bgScrapeProcessed.value += 1

        if (result.status === 'ok') {
          consecutiveBlocks = 0
          ctx.attemptedScrapeKeys.add(mediaKey)
          removeMissedScrapeKey(mediaKey)
          const patched = applyScrapedMeta(candidate, result.meta)
          ctx.patchEntryMeta?.(mediaKey, patched)
          pendingRebuilds += 1
          if (
            pendingRebuilds >= BG_SCRAPE_REBUILD_BATCH
            || Date.now() - lastRebuildAt >= BG_SCRAPE_REBUILD_INTERVAL_MS
          ) {
            flushRebuilds()
          }
        }
        else if (result.status === 'not_found') {
          consecutiveBlocks = 0
          if (!isEnrichTask) {
            ctx.attemptedScrapeKeys.add(mediaKey)
            addMissedScrapeKey(mediaKey, missRef)
          }
        }
        else if (result.status === 'challenge' || result.status === 'rate_limited') {
          consecutiveBlocks += 1
          ctx.attemptedScrapeKeys.add(mediaKey)
          if (consecutiveBlocks >= BG_SCRAPE_CIRCUIT_THRESHOLD) {
            circuitOpened = true
            flushRebuilds()
            ctx.bgScrapeState.value = 'circuit_open'
            ctx.bgScrapeReason.value = result.status === 'challenge'
              ? `连续 ${consecutiveBlocks} 次触发源站验证，已自动暂停保护（${result.reason}）`
              : `连续 ${consecutiveBlocks} 次限流，已自动暂停保护（${result.reason}）`
            ctx.logger.warn('后台刮削触发保护熔断', result.status, result.reason)
            controller.abort()
            break
          }
        }
        else {
          ctx.attemptedScrapeKeys.add(mediaKey)
        }

        const delayMs = BG_SCRAPE_WORKER_MIN_DELAY_MS
          + Math.floor(Math.random() * (BG_SCRAPE_WORKER_MAX_DELAY_MS - BG_SCRAPE_WORKER_MIN_DELAY_MS + 1))
        await sleepWithAbort(delayMs, controller.signal)
      }
    }

    try {
      await Promise.all(
        Array.from({ length: BG_SCRAPE_CONCURRENCY }, () => runWorker()),
      )
      if (!controller.signal.aborted && !circuitOpened) {
        flushRebuilds()
        ctx.bgScrapeState.value = 'done'
        ctx.bgScrapeReason.value = ''
      }
    }
    finally {
      flushRebuilds()
      if (bgScrapeController === controller)
        bgScrapeController = null
    }
  }

  function startBackgroundScrape() {
    if (ctx.bgScrapeState.value === 'running')
      return
    bgScrapeController?.abort()
    const controller = new AbortController()
    bgScrapeController = controller
    ctx.bgScrapeState.value = 'running'
    ctx.bgScrapeReason.value = ''
    void runBackgroundScrapeLoop(controller)
  }

  function pauseBackgroundScrape() {
    if (ctx.bgScrapeState.value !== 'running')
      return
    bgScrapeController?.abort()
    bgScrapeController = null
    ctx.bgScrapeState.value = 'paused'
  }

  function resumeBackgroundScrape() {
    if (ctx.bgScrapeState.value === 'running')
      return
    startBackgroundScrape()
  }

  function stopBackgroundScrape() {
    bgScrapeController?.abort()
    bgScrapeController = null
    ctx.bgScrapeState.value = 'idle'
    ctx.bgScrapeReason.value = ''
  }

  async function retryMissedScrapes() {
    ctx.missedScrapeKeys.value = new Set()
    ctx.attemptedScrapeKeys.clear()
    await clearAllScrapeMissed()
    if (ctx.bgScrapePendingCount.value > 0 && ctx.bgScrapeState.value !== 'running')
      startBackgroundScrape()
  }

  return {
    getManualAvBinding,
    enqueueScrape,
    cancelScrape,
    enrichCinemaMeta,
    resetManualMatch,
    rescrape,
    startBackgroundScrape,
    pauseBackgroundScrape,
    resumeBackgroundScrape,
    stopBackgroundScrape,
    retryMissedScrapes,
  }
}
