import type { Ref, ShallowRef } from 'vue'
import type { MarkerDoc } from '@/utils/markers/types'
import type {
  IndexedVideo,
  IndexProgress,
  LibraryEntry,
  LibraryFilterState,
  MediaPlaylist,
  UnifiedMediaMeta,
} from '@/utils/mediaIndex'
import type { ActorWorksCacheEntry } from '@/utils/superSearch'
import type { CustomLibrarySection, IndexRootCategory, IndexRootFolder, normalizeCustomSections as normalizeCustomSectionsFn } from '@/utils/userSettings'
import { openCustomSectionDialog } from '@/components/CustomSectionDialog'
import { openIndexFolderPicker } from '@/components/IndexFolderPicker'
import { markerStore } from '@/utils/cache/markerStore'
import {
  loadVideoIndexSnapshot,
  MANUAL_AV_BINDINGS_STORAGE_KEY,
  MEDIA_PLAYLISTS_STORAGE_KEY,
  NATIVE_DELETE_SYNC_STORAGE_KEY,
  readActiveScrapeMissKeys,
  readAllCachedCinemaMeta,
  readAllCachedJavMeta,
  readAllCustomAvatars,
  readCustomCoverKeys,
  requestPersistentStorage,
  sanitizeManualAvBindings,
  sanitizeMediaPlaylists,
  syncDriveVideoIndex,
} from '@/utils/mediaIndex'
import { getAllCachedActorWorks } from '@/utils/superSearch'
import {
  buildRootScanPlan,
  getIndexFoldersByCategory,
  normalizeCustomSections,
  normalizeIndexRootFolders,
  replaceIndexFoldersForCategory,
} from '@/utils/userSettings'
import { LIBRARY_STAR_SYNC_STORAGE_KEY } from './createLibraryMutations'

export interface LibrarySyncContext {
  initialized: ShallowRef<boolean>
  initializing: ShallowRef<boolean>
  indexing: ShallowRef<boolean>
  indexProgress: ShallowRef<IndexProgress>
  indexError: ShallowRef<unknown>
  lastIndexedAt: ShallowRef<number>
  snapshotMeta: ShallowRef<{
    rootCids: string[]
    lastFullSyncAt: number
    lastSyncAt: number
  }>
  videos: ShallowRef<IndexedVideo[]>
  metaMap: ShallowRef<Map<string, UnifiedMediaMeta>>
  actorWorks: ShallowRef<ActorWorksCacheEntry[]>
  markerDocs: ShallowRef<Record<string, MarkerDoc>>
  entries: ShallowRef<LibraryEntry[]>
  filter: LibraryFilterState
  indexRootFolders: Ref<IndexRootFolder[]>
  enableCinemaLibrary: Ref<boolean>
  customSections: Ref<ReturnType<typeof normalizeCustomSectionsFn>>
  manualAvBindings: Ref<Record<string, string>>
  playlists?: Ref<MediaPlaylist[]>
  missedScrapeKeys: ShallowRef<Set<string>>
  customCoverKeys: ShallowRef<Set<string>>
  customAvatarUrls: ShallowRef<Record<string, string>>
  rebuildEntries: (options?: { preserveDuplicates?: boolean }) => void
  rebuildEntriesAsync?: (options?: { preserveDuplicates?: boolean }) => Promise<void>
  rebuildIndexOnly?: () => void
  applyFilesStar?: (fids: string[], starred: boolean, options?: { skipBroadcast?: boolean, skipPersist?: boolean }) => Promise<void>
  enqueueScrape: (mediaKey: string) => void
  logger: { error: (...args: unknown[]) => void }
}

export function createLibrarySync(ctx: LibrarySyncContext) {
  let initPromise: Promise<void> | null = null
  let refreshPromise: Promise<void> | null = null
  let syncController: AbortController | null = null
  let offlineSyncTimer: ReturnType<typeof setTimeout> | null = null
  let offlineSyncToken = 0
  let nativeDeleteListenerInstalled = false

  async function loadAllCachedMeta(): Promise<Map<string, UnifiedMediaMeta>> {
    const [javMeta, cinemaMeta] = await Promise.all([
      readAllCachedJavMeta(),
      readAllCachedCinemaMeta(),
    ])
    const merged = new Map(javMeta)
    cinemaMeta.forEach((meta, key) => {
      merged.set(key, meta)
    })
    return merged
  }

  async function syncIndex(mode: 'full' | 'incremental' = 'incremental', overrideRootCids?: string[]) {
    syncController?.abort()
    const controller = new AbortController()
    syncController = controller

    const resolvedMode = ctx.videos.value.length > 0 ? mode : 'full'
    const scanPlan = buildRootScanPlan({
      indexRootFolders: ctx.indexRootFolders.value,
      enableCinemaLibrary: ctx.enableCinemaLibrary.value,
      customSections: ctx.customSections.value,
    })
    const targetRootCids = overrideRootCids ?? scanPlan.rootCids
    ctx.indexing.value = true
    ctx.indexError.value = null
    ctx.indexProgress.value = {
      pages: 0,
      fetched: 0,
      total: 0,
      mode: resolvedMode,
    }

    try {
      const [snapshot, cachedMeta, cachedActorWorks, markers] = await Promise.all([
        syncDriveVideoIndex({
          mode: resolvedMode,
          ...(overrideRootCids ? { rootCids: targetRootCids } : { scanTargets: scanPlan.targets, rootConfigSignature: scanPlan.signature }),
          signal: controller.signal,
          onProgress: (progress) => {
            ctx.indexProgress.value = progress
          },
        }),
        loadAllCachedMeta(),
        getAllCachedActorWorks(),
        markerStore.getAllDocs(),
      ])

      if (controller.signal.aborted)
        return

      const mergedMeta = new Map(cachedMeta)
      ctx.metaMap.value.forEach((meta, key) => {
        if (!mergedMeta.has(key))
          mergedMeta.set(key, meta)
      })

      ctx.videos.value = snapshot.items
      ctx.lastIndexedAt.value = snapshot.lastSyncAt
      ctx.snapshotMeta.value = {
        rootCids: snapshot.rootCids,
        lastFullSyncAt: snapshot.lastFullSyncAt,
        lastSyncAt: snapshot.lastSyncAt,
      }
      ctx.metaMap.value = mergedMeta
      ctx.actorWorks.value = cachedActorWorks
      ctx.markerDocs.value = markers
      if (ctx.rebuildEntriesAsync)
        await ctx.rebuildEntriesAsync()
      else
        ctx.rebuildEntries()
    }
    catch (error) {
      if (controller.signal.aborted)
        return
      ctx.indexError.value = error
      ctx.logger.error('同步网盘视频索引失败', error)
    }
    finally {
      if (syncController === controller)
        ctx.indexing.value = false
    }
  }

  function scheduleOfflineIncrementalSync(options: {
    initialDelayMs?: number
    retryDelayMs?: number
    onSynced?: (result: { addedCount: number, queuedScrapeCount: number }) => void
  } = {}) {
    if (offlineSyncTimer) {
      clearTimeout(offlineSyncTimer)
      offlineSyncTimer = null
    }
    const token = ++offlineSyncToken
    const beforeKeys = new Set(ctx.entries.value.map(entry => entry.mediaKey))
    const initialDelayMs = options.initialDelayMs ?? 3000
    const retryDelayMs = options.retryDelayMs ?? 10_000

    const runAttempt = async (allowRetry: boolean) => {
      if (token !== offlineSyncToken)
        return
      await syncIndex('incremental')
      if (token !== offlineSyncToken || ctx.indexError.value)
        return

      const added = ctx.entries.value.filter(entry => !beforeKeys.has(entry.mediaKey))
      if (added.length > 0) {
        let queuedScrapeCount = 0
        for (const entry of added) {
          if (entry.meta === null && (entry.kind === 'jav' || entry.kind === 'movie' || entry.kind === 'tv')) {
            ctx.enqueueScrape(entry.mediaKey)
            queuedScrapeCount += 1
          }
        }
        options.onSynced?.({ addedCount: added.length, queuedScrapeCount })
        return
      }

      if (allowRetry) {
        offlineSyncTimer = setTimeout(() => {
          offlineSyncTimer = null
          void runAttempt(false)
        }, retryDelayMs)
      }
    }

    offlineSyncTimer = setTimeout(() => {
      offlineSyncTimer = null
      void runAttempt(true)
    }, initialDelayMs)
  }

  function hasMetaMapChanged(
    prev: Map<string, UnifiedMediaMeta>,
    next: Map<string, UnifiedMediaMeta>,
  ): boolean {
    if (prev.size !== next.size)
      return true
    for (const [key, nextMeta] of next.entries()) {
      const prevMeta = prev.get(key)
      if (!prevMeta || prevMeta.updatedAt !== nextMeta.updatedAt)
        return true
    }
    return false
  }

  function hasActorWorksChanged(
    prev: ActorWorksCacheEntry[],
    next: ActorWorksCacheEntry[],
  ): boolean {
    if (prev.length !== next.length)
      return true
    for (let i = 0; i < next.length; i += 1) {
      const prevItem = prev[i]
      const nextItem = next[i]
      if (
        !prevItem
        || prevItem.actorKey !== nextItem.actorKey
        || prevItem.cachedAt !== nextItem.cachedAt
        || prevItem.avNumbers.length !== nextItem.avNumbers.length
      ) {
        return true
      }
    }
    return false
  }

  function hasMarkerDocsChanged(
    prev: Record<string, MarkerDoc>,
    next: Record<string, MarkerDoc>,
  ): boolean {
    const prevKeys = Object.keys(prev)
    const nextKeys = Object.keys(next)
    if (prevKeys.length !== nextKeys.length)
      return true
    for (const key of nextKeys) {
      const prevDoc = prev[key]
      const nextDoc = next[key]
      if (!prevDoc || prevDoc.updatedAt !== nextDoc.updatedAt || prevDoc.markers.length !== nextDoc.markers.length)
        return true
    }
    return false
  }

  async function refreshLocalContext() {
    if (refreshPromise)
      return refreshPromise

    refreshPromise = (async () => {
      const [cachedMeta, cachedActorWorks, markers] = await Promise.all([
        loadAllCachedMeta(),
        getAllCachedActorWorks(),
        markerStore.getAllDocs(),
      ])
      const mergedMeta = new Map(cachedMeta)
      ctx.metaMap.value.forEach((meta, key) => {
        if (!mergedMeta.has(key))
          mergedMeta.set(key, meta)
      })
      const metaChanged = hasMetaMapChanged(ctx.metaMap.value, mergedMeta)
      const actorsChanged = hasActorWorksChanged(ctx.actorWorks.value, cachedActorWorks)
      const markersChanged = hasMarkerDocsChanged(ctx.markerDocs.value, markers)

      if (!metaChanged && !actorsChanged && !markersChanged)
        return

      if (metaChanged)
        ctx.metaMap.value = mergedMeta
      if (actorsChanged)
        ctx.actorWorks.value = cachedActorWorks
      if (markersChanged)
        ctx.markerDocs.value = markers
      if (ctx.videos.value.length === 0)
        return
      if (!metaChanged && !markersChanged && actorsChanged && ctx.rebuildIndexOnly) {
        ctx.rebuildIndexOnly()
        return
      }
      if (ctx.rebuildEntriesAsync)
        await ctx.rebuildEntriesAsync()
      else
        ctx.rebuildEntries()
    })().finally(() => {
      refreshPromise = null
    })

    return refreshPromise
  }

  async function configureIndexRootFolders(options: { resyncIfChanged?: boolean } = {}) {
    const prevPlan = buildRootScanPlan({
      indexRootFolders: ctx.indexRootFolders.value,
      enableCinemaLibrary: ctx.enableCinemaLibrary.value,
      customSections: ctx.customSections.value,
    })
    const picked = await openIndexFolderPicker({
      initialFolders: ctx.indexRootFolders.value,
    })
    if (picked === null)
      return false
    ctx.indexRootFolders.value = picked
    const nextPlan = buildRootScanPlan({
      indexRootFolders: picked,
      enableCinemaLibrary: ctx.enableCinemaLibrary.value,
      customSections: ctx.customSections.value,
    })
    if (prevPlan.signature !== nextPlan.signature && options.resyncIfChanged !== false)
      await syncIndex('full')
    return true
  }

  async function configureCategoryFolders(
    category: IndexRootCategory,
    options: { resyncIfChanged?: boolean } = {},
  ) {
    const prevPlan = buildRootScanPlan({
      indexRootFolders: ctx.indexRootFolders.value,
      enableCinemaLibrary: ctx.enableCinemaLibrary.value,
      customSections: ctx.customSections.value,
    })
    const initialCategoryFolders = getIndexFoldersByCategory(ctx.indexRootFolders.value, category)
    const picked = await openIndexFolderPicker({
      title: category === 'cinema' ? '选择院线影视目录（可多选）' : '选择 AV / 番号影视目录（可多选）',
      description: category === 'cinema'
        ? '选中的目录将归类为「院线影视」，使用 TMDB / 豆瓣刮削电影与剧集。'
        : '选中的目录将作为「番号影视」AV 扫描范围；不选时默认扫描全盘。',
      initialFolders: initialCategoryFolders,
      fixedCategory: category,
    })
    if (picked === null)
      return false
    const merged = replaceIndexFoldersForCategory(ctx.indexRootFolders.value, category, picked)
    ctx.indexRootFolders.value = merged
    const nextPlan = buildRootScanPlan({
      indexRootFolders: merged,
      enableCinemaLibrary: ctx.enableCinemaLibrary.value,
      customSections: ctx.customSections.value,
    })
    if (prevPlan.signature !== nextPlan.signature && options.resyncIfChanged !== false)
      await syncIndex('full')
    return true
  }

  async function addCustomSectionDirect(
    section: CustomLibrarySection,
    options: { sync?: boolean, switchView?: boolean } = {},
  ): Promise<CustomLibrarySection> {
    ctx.customSections.value = [...normalizeCustomSections(ctx.customSections.value), section]
    if (options.sync !== false)
      await syncIndex('full')
    if (options.switchView !== false)
      ctx.filter.view = `section:${section.id}`
    return section
  }

  async function createCustomSection() {
    const created = await openCustomSectionDialog()
    if (!created)
      return null
    return addCustomSectionDirect(created)
  }

  async function editCustomSection(sectionId: string) {
    const current = normalizeCustomSections(ctx.customSections.value).find(sec => sec.id === sectionId)
    if (!current)
      return false
    const prevPlan = buildRootScanPlan({
      indexRootFolders: ctx.indexRootFolders.value,
      enableCinemaLibrary: ctx.enableCinemaLibrary.value,
      customSections: ctx.customSections.value,
    })
    const updated = await openCustomSectionDialog({ initialSection: current })
    if (!updated)
      return false
    const nextList = normalizeCustomSections(ctx.customSections.value).map(sec =>
      sec.id === sectionId ? updated : sec,
    )
    ctx.customSections.value = nextList
    const nextPlan = buildRootScanPlan({
      indexRootFolders: ctx.indexRootFolders.value,
      enableCinemaLibrary: ctx.enableCinemaLibrary.value,
      customSections: nextList,
    })
    if (prevPlan.signature !== nextPlan.signature)
      await syncIndex('full')
    return true
  }

  async function deleteCustomSection(sectionId: string) {
    const nextList = normalizeCustomSections(ctx.customSections.value).filter(sec => sec.id !== sectionId)
    ctx.customSections.value = nextList
    if (ctx.filter.view === `section:${sectionId}`)
      ctx.filter.view = 'all'
    await syncIndex('full')
  }

  async function reloadFromCache() {
    const [snapshot, cachedMeta, cachedActorWorks, markers] = await Promise.all([
      loadVideoIndexSnapshot(true),
      loadAllCachedMeta(),
      getAllCachedActorWorks(),
      markerStore.getAllDocs(),
    ])
    if (snapshot) {
      ctx.videos.value = snapshot.items
      ctx.lastIndexedAt.value = snapshot.lastSyncAt
      ctx.snapshotMeta.value = {
        rootCids: snapshot.rootCids,
        lastFullSyncAt: snapshot.lastFullSyncAt,
        lastSyncAt: snapshot.lastSyncAt,
      }
    }
    ctx.metaMap.value = cachedMeta
    ctx.actorWorks.value = cachedActorWorks
    ctx.markerDocs.value = markers
    if (typeof localStorage !== 'undefined') {
      const rawBindings = localStorage.getItem(MANUAL_AV_BINDINGS_STORAGE_KEY)
      if (rawBindings) {
        try {
          ctx.manualAvBindings.value = sanitizeManualAvBindings(JSON.parse(rawBindings))
        }
        catch {
          // 忽略损坏的手动绑定数据
        }
      }
      if (ctx.playlists) {
        const rawPlaylists = localStorage.getItem(MEDIA_PLAYLISTS_STORAGE_KEY)
        if (rawPlaylists) {
          try {
            ctx.playlists.value = sanitizeMediaPlaylists(JSON.parse(rawPlaylists))
          }
          catch {
            // 忽略损坏的自定义片单数据
          }
        }
      }
    }
    if (ctx.videos.value.length > 0) {
      if (ctx.rebuildEntriesAsync)
        await ctx.rebuildEntriesAsync()
      else
        ctx.rebuildEntries()
    }
  }

  function ensureNativeDeleteSyncListener() {
    if (nativeDeleteListenerInstalled || typeof window === 'undefined')
      return
    nativeDeleteListenerInstalled = true
    window.addEventListener('storage', (event: StorageEvent) => {
      if (!ctx.initialized.value)
        return
      if (event.key === NATIVE_DELETE_SYNC_STORAGE_KEY) {
        void reloadFromCache()
        return
      }
      if (event.key === LIBRARY_STAR_SYNC_STORAGE_KEY && event.newValue) {
        try {
          const parsed = JSON.parse(event.newValue) as { fids?: unknown, starred?: unknown }
          if (!Array.isArray(parsed.fids) || typeof parsed.starred !== 'boolean')
            return
          const fids = parsed.fids.filter((item): item is string => typeof item === 'string' && item.length > 0)
          if (fids.length > 0)
            void ctx.applyFilesStar?.(fids, parsed.starred, { skipBroadcast: true })
        }
        catch {
          // 忽略格式异常的跨标签同步消息
        }
      }
    })
  }

  function scheduleDeferredHydration() {
    const runHydration = async () => {
      try {
        const [cachedActorWorks, avatars] = await Promise.all([
          getAllCachedActorWorks(),
          readAllCustomAvatars(),
        ])

        const nextAvatarUrls: Record<string, string> = {}
        avatars.forEach((record, key) => {
          if (record.blob instanceof Blob && record.blob.size > 0)
            nextAvatarUrls[key] = URL.createObjectURL(record.blob)
        })
        Object.values(ctx.customAvatarUrls.value).forEach(url => URL.revokeObjectURL(url))
        ctx.customAvatarUrls.value = nextAvatarUrls

        if (cachedActorWorks.length > 0) {
          ctx.actorWorks.value = cachedActorWorks
          if (ctx.entries.value.length > 0) {
            if (ctx.rebuildIndexOnly)
              ctx.rebuildIndexOnly()
            else
              ctx.rebuildEntries({ preserveDuplicates: true })
          }
        }
      }
      catch (error) {
        ctx.logger.error('后台水合演员作品与自定义头像失败', error)
      }
    }

    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(() => {
        void runHydration()
      }, { timeout: 1500 })
      return
    }
    setTimeout(() => {
      void runHydration()
    }, 0)
  }

  async function init(options?: { refreshIfInitialized?: boolean }) {
    ensureNativeDeleteSyncListener()
    if (ctx.initialized.value) {
      if (options?.refreshIfInitialized)
        void refreshLocalContext()
      return
    }
    if (initPromise)
      return initPromise

    ctx.initializing.value = true
    initPromise = (async () => {
      try {
        void requestPersistentStorage()
        const [snapshot, cachedMeta, markers, activeMissKeys, customCoverKeys] = await Promise.all([
          loadVideoIndexSnapshot(),
          loadAllCachedMeta(),
          markerStore.getAllDocs(),
          readActiveScrapeMissKeys(),
          readCustomCoverKeys(),
        ])

        ctx.metaMap.value = cachedMeta
        ctx.markerDocs.value = markers
        ctx.missedScrapeKeys.value = activeMissKeys
        ctx.customCoverKeys.value = customCoverKeys

        if (snapshot && snapshot.items.length > 0) {
          ctx.videos.value = snapshot.items
          ctx.lastIndexedAt.value = snapshot.lastSyncAt
          ctx.snapshotMeta.value = {
            rootCids: snapshot.rootCids,
            lastFullSyncAt: snapshot.lastFullSyncAt,
            lastSyncAt: snapshot.lastSyncAt,
          }
          if (ctx.rebuildEntriesAsync)
            await ctx.rebuildEntriesAsync()
          else
            ctx.rebuildEntries()
        }
        else {
          if (normalizeIndexRootFolders(ctx.indexRootFolders.value).length === 0) {
            const picked = await openIndexFolderPicker({
              title: '选择初次索引与刮削目录',
              description: '可多选一个或多个影视目录以加快索引并减少杂项误刮削；不选择直接确认（或取消）将默认扫描全盘。',
              initialFolders: [],
            })
            if (picked !== null)
              ctx.indexRootFolders.value = picked
          }
          await syncIndex('full')
        }

        ctx.initialized.value = true
        scheduleDeferredHydration()
      }
      finally {
        ctx.initializing.value = false
        initPromise = null
      }
    })()

    return initPromise
  }

  return {
    init,
    syncIndex,
    scheduleOfflineIncrementalSync,
    refreshLocalContext,
    configureIndexRootFolders,
    configureCategoryFolders,
    addCustomSectionDirect,
    createCustomSection,
    editCustomSection,
    deleteCustomSection,
    reloadFromCache,
  }
}
