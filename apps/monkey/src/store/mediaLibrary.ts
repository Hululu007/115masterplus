import type { BackgroundScrapeState, MediaImagePickerTarget } from './mediaLibrary/types'
import type { CustomSectionDialogKind } from '@/components/CustomSectionDialog'
import type { MarkerDoc } from '@/utils/markers/types'
import type {
  AdVideoDetectOptions,
  AdVideoMatchMode,
  AutoTagId,
  CollectionCustomMeta,
  CreateManualCollectionInput,
  CustomActorMergeGroup,
  DuplicateGroup,
  FolderDedupePolicy,
  FolderLabelsMap,
  FolderMetaRule,
  FolderRulesMap,
  IndexedVideo,
  IndexProgress,
  LibraryEntry,
  LibraryFilterState,
  LibraryIndex,
  LibraryView,
  ManualCollection,
  ManualEntryActorsMap,
  ManualMultiPartMap,
  MediaPlaylist,
  MediaPlaylistItem,
  NonJunkWhitelistState,
  ScrapeResult,
  UncensoredKind,
  UnifiedMediaMeta,
  VideoMetaMap,
  VideoMetaRecord,
  WatchHistoryRecord,
} from '@/utils/mediaIndex'
import type { ActorWorksCacheEntry } from '@/utils/superSearch'
import { useEventListener, useStorage } from '@vueuse/core'
import { defineStore } from 'pinia'
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import { openCreateLibraryCollectionDialog } from '@/components/CustomSectionDialog'
import { openIndexFolderPicker } from '@/components/IndexFolderPicker'
import {
  clampWallPage,
  DEFAULT_WALL_PAGE_SIZE,
  getWallTotalPages,
  normalizeWallPageSize,
} from '@/pages/library/components/wallPagination'
import { folderPathResolver } from '@/utils/driveFolderPath'
import { appLogger } from '@/utils/logger'
import { fetchReplacedMigrationsFromMcpBridge, mcpBridgeLiveState } from '@/utils/mcpBridge'
import {
  ACTOR_MERGE_GROUPS_STORAGE_KEY,
  addEntriesToMediaPlaylist,
  addManualEntryActors,
  aggregateLibraryEntries,
  aggregateLibraryEntriesAsync,
  analyzeDuplicateGroupsInWorker,
  appendFidsToManualCollection,
  applyBatchPlaylistSelection,
  applyManualEntryActors,
  buildLibraryIndex,
  buildPlaylistMembershipIndex,
  buildWatchHistoryIndex,
  clampAdMaxDurationSec,
  clampAdMaxSizeMB,
  clearMediaPlaylistItemsRecord,
  clearNonJunkFiles,
  clearNonJunkFolders,
  COLLECTION_CUSTOM_META_STORAGE_KEY,
  createEmptyNonJunkWhitelist,
  createManualCollectionRecord,
  createMediaPlaylistRecord,
  DEFAULT_LIBRARY_AD_MATCH_MODE,
  DEFAULT_LIBRARY_AD_MAX_DURATION_SEC,
  DEFAULT_LIBRARY_AD_MAX_SIZE_MB,
  deleteMediaPlaylistRecord,
  detectEntryUncensoredKind,
  dissolveManualCollectionRecord,
  FOLDER_LABELS_STORAGE_KEY,
  FOLDER_RULES_STORAGE_KEY,
  isAdLibraryEntry,
  isAdVideo,
  isHardJunkLibraryEntry,
  isLtxFileName,
  MANUAL_AV_BINDINGS_STORAGE_KEY,
  MANUAL_COLLECTIONS_STORAGE_KEY,
  MANUAL_ENTRY_ACTORS_STORAGE_KEY,
  MANUAL_MULTI_PART_STORAGE_KEY,
  MANUAL_NOT_MULTI_PART_STORAGE_KEY,
  MEDIA_PLAYLISTS_STORAGE_KEY,
  needsCinemaFolderFallback,
  needsCinemaMetaEnrichment,
  NON_JUNK_WHITELIST_STORAGE_KEY,
  normalizeAdMatchMode,
  parseCollectionMediaKey,
  parsePlaylistViewId,
  pullVideoMetaFromFileDesc,
  pushVideoMetaToFileDesc,
  readFolderRuleFromDrive,
  readStoredFolderLabels,
  readStoredFolderRules,
  readStoredVideoMetaMap,
  readWatchHistoryFromStorage,
  recordWatchHistoryToStorage,
  removeEntriesFromMediaPlaylist,
  removeFidsFromManualCollection,
  removeManualEntryActor,
  removeNonJunkFiles,
  removeNonJunkFolders,
  removeWatchHistoryRecords,
  replaceNonJunkFolders,
  resolveEffectiveFolderRule,
  resolveEffectiveNonJunkCids,
  sanitizeActorMergeGroups,
  sanitizeCollectionCustomMeta,
  sanitizeFolderLabelsMap,
  sanitizeFolderRulesMap,
  sanitizeManualAvBindings,
  sanitizeManualCollections,
  sanitizeManualEntryActorsMap,
  sanitizeManualMultiPartMap,
  sanitizeManualNotMultiPartKeys,
  sanitizeMediaPlaylists,
  sanitizeNonJunkWhitelist,
  sanitizeWatchHistory,
  syncDriveFolderLabels,
  toggleMediaPlaylistPinned,
  UNGROUPED_COLLECTION_CIDS_STORAGE_KEY,
  updateManualCollectionRecord,
  updateMediaPlaylistRecord,
  upsertNonJunkFiles,
  upsertNonJunkFolders,
  VIDEO_META_UPDATED_EVENT,
  WATCH_HISTORY_STORAGE_KEY,
  WATCH_HISTORY_UPDATED_EVENT,
  writeFolderRuleToDrive,
  writeWatchHistoryToStorage,
} from '@/utils/mediaIndex'
import { goToPlayer } from '@/utils/route'
import { Scheduler } from '@/utils/scheduler'
import {
  applyPreservedMtimes,
  loadPreservedMtimeMap,
  loadVideoIndexSnapshot,
  migrateLocalDataForReplacedFiles,
  normalizeActorKey,
  parseLedgerMigrationPairs,
  saveVideoIndexSnapshot,
} from '@/utils/superSearch'
import {
  getConfiguredIndexRootCids,
  userSettings,
  useUserSetting,
} from '@/utils/userSettings'
import { createLibraryActorAndNotes } from './mediaLibrary/createLibraryActorAndNotes'
import { createLibraryMutations } from './mediaLibrary/createLibraryMutations'
import { createLibraryScrape, isCinemaEntry, isScrapableEntry } from './mediaLibrary/createLibraryScrape'
import { createLibrarySync } from './mediaLibrary/createLibrarySync'

export type { BackgroundScrapeState, MediaImagePickerTarget } from './mediaLibrary/types'

const logger = appLogger.sub('MediaLibraryStore')

export const useMediaLibraryStore = defineStore('mediaLibrary', () => {
  const initialized = shallowRef(false)
  const initializing = shallowRef(false)
  const indexing = shallowRef(false)
  const indexProgress = shallowRef<IndexProgress>({
    pages: 0,
    fetched: 0,
    total: 0,
    mode: 'full',
  })
  const indexError = shallowRef<unknown>(null)
  const lastIndexedAt = shallowRef(0)
  const snapshotMeta = shallowRef({
    rootCids: ['0'],
    lastFullSyncAt: 0,
    lastSyncAt: 0,
  })

  const videos = shallowRef<IndexedVideo[]>([])
  const metaMap = shallowRef<Map<string, UnifiedMediaMeta>>(new Map())
  const actorWorks = shallowRef<ActorWorksCacheEntry[]>([])
  const markerDocs = shallowRef<Record<string, MarkerDoc>>({})
  const entries = shallowRef<LibraryEntry[]>([])
  const libraryIndex = shallowRef<LibraryIndex>(buildLibraryIndex([]))

  const filter = reactive<LibraryFilterState>({
    view: 'all',
    keyword: '',
    actor: undefined,
    genre: undefined,
    director: undefined,
    publisher: undefined,
    year: undefined,
    driveLabel: undefined,
    autoTag: undefined,
    scrapeStatus: 'all',
    recentDays: undefined,
    onlyStarred: false,
    onlyMarked: false,
    onlyLtx: false,
    onlyUncensored: false,
    uncensoredKind: undefined,
    sortBy: 'mtime',
    sortAsc: false,
  })

  const aspectMode = useStorage<'landscape' | 'portrait'>('115Master_library_aspect', 'landscape')
  const density = useStorage<'compact' | 'comfortable' | 'relaxed'>('115Master_library_density', 'comfortable')
  const wallPageSize = useStorage<number>('115Master_library_wall_page_size', DEFAULT_WALL_PAGE_SIZE)
  const initialWallPageSize = normalizeWallPageSize(wallPageSize.value)
  if (wallPageSize.value !== initialWallPageSize)
    wallPageSize.value = initialWallPageSize
  const wallPage = shallowRef(1)
  const hideAdVideos = useStorage<boolean>('115Master_library_hide_ad_videos', true)
  const dedupePreferNewest = useStorage<boolean>('115Master_library_dedupe_prefer_newest', false)
  const adMaxDurationSec = useStorage<number>('115Master_library_ad_max_duration_sec', DEFAULT_LIBRARY_AD_MAX_DURATION_SEC)
  const adMaxSizeMB = useStorage<number>('115Master_library_ad_max_size_mb', DEFAULT_LIBRARY_AD_MAX_SIZE_MB)
  const adMatchMode = useStorage<AdVideoMatchMode>('115Master_library_ad_match_mode', DEFAULT_LIBRARY_AD_MATCH_MODE)
  const initialAdDuration = clampAdMaxDurationSec(adMaxDurationSec.value)
  if (adMaxDurationSec.value !== initialAdDuration)
    adMaxDurationSec.value = initialAdDuration
  const initialAdSize = clampAdMaxSizeMB(adMaxSizeMB.value)
  if (adMaxSizeMB.value !== initialAdSize)
    adMaxSizeMB.value = initialAdSize
  const initialAdMatchMode = normalizeAdMatchMode(adMatchMode.value)
  if (adMatchMode.value !== initialAdMatchMode)
    adMatchMode.value = initialAdMatchMode

  const hiddenActorKeys = useStorage<string[]>('115Master_library_hidden_actors', [])
  const hiddenActorKeySet = computed(() => new Set(hiddenActorKeys.value))
  const favoriteActorKeys = useStorage<string[]>('115Master_library_favorite_actors', [])
  const favoriteActorKeySet = computed(() => new Set(favoriteActorKeys.value))
  const actorNotes = useStorage<Record<string, string>>('115Master_library_actor_notes_v1', {})
  const mediaNotes = useStorage<Record<string, string>>('115Master_library_media_notes_v1', {})
  const customCollections = useStorage<Record<string, CollectionCustomMeta>>(COLLECTION_CUSTOM_META_STORAGE_KEY, {})
  const manualCollections = useStorage<ManualCollection[]>(MANUAL_COLLECTIONS_STORAGE_KEY, [])
  const sanitizedManualCollections = sanitizeManualCollections(manualCollections.value)
  if (JSON.stringify(sanitizedManualCollections) !== JSON.stringify(manualCollections.value))
    manualCollections.value = sanitizedManualCollections
  const ungroupedCollectionCids = useStorage<string[]>(UNGROUPED_COLLECTION_CIDS_STORAGE_KEY, [])
  const ungroupedCollectionCidSet = computed(() => new Set(ungroupedCollectionCids.value))
  const manualAvBindings = useStorage<Record<string, string>>(MANUAL_AV_BINDINGS_STORAGE_KEY, {})
  const sanitizedManualBindings = sanitizeManualAvBindings(manualAvBindings.value)
  if (JSON.stringify(sanitizedManualBindings) !== JSON.stringify(manualAvBindings.value))
    manualAvBindings.value = sanitizedManualBindings
  const manualMultiPartMap = useStorage<ManualMultiPartMap>(MANUAL_MULTI_PART_STORAGE_KEY, {})
  const sanitizedManualMultiPart = sanitizeManualMultiPartMap(manualMultiPartMap.value)
  if (JSON.stringify(sanitizedManualMultiPart) !== JSON.stringify(manualMultiPartMap.value))
    manualMultiPartMap.value = sanitizedManualMultiPart
  const manualNotMultiPartKeys = useStorage<string[]>(MANUAL_NOT_MULTI_PART_STORAGE_KEY, [])
  const sanitizedManualNotMultiPart = sanitizeManualNotMultiPartKeys(manualNotMultiPartKeys.value)
  if (JSON.stringify(sanitizedManualNotMultiPart) !== JSON.stringify(manualNotMultiPartKeys.value))
    manualNotMultiPartKeys.value = sanitizedManualNotMultiPart
  const manualEntryActorsMap = useStorage<ManualEntryActorsMap>(MANUAL_ENTRY_ACTORS_STORAGE_KEY, {})
  const sanitizedManualEntryActors = sanitizeManualEntryActorsMap(manualEntryActorsMap.value)
  if (JSON.stringify(sanitizedManualEntryActors) !== JSON.stringify(manualEntryActorsMap.value))
    manualEntryActorsMap.value = sanitizedManualEntryActors
  const customActorMerges = useStorage<CustomActorMergeGroup[]>(ACTOR_MERGE_GROUPS_STORAGE_KEY, [])
  const sanitizedActorMerges = sanitizeActorMergeGroups(customActorMerges.value)
  if (JSON.stringify(sanitizedActorMerges) !== JSON.stringify(customActorMerges.value))
    customActorMerges.value = sanitizedActorMerges
  const playlists = useStorage<MediaPlaylist[]>(MEDIA_PLAYLISTS_STORAGE_KEY, [])
  const sanitizedPlaylists = sanitizeMediaPlaylists(playlists.value)
  if (JSON.stringify(sanitizedPlaylists) !== JSON.stringify(playlists.value))
    playlists.value = sanitizedPlaylists
  const watchHistory = useStorage<WatchHistoryRecord[]>(WATCH_HISTORY_STORAGE_KEY, [])
  const sanitizedWatchHistory = sanitizeWatchHistory(watchHistory.value)
  if (JSON.stringify(sanitizedWatchHistory) !== JSON.stringify(watchHistory.value))
    watchHistory.value = sanitizedWatchHistory
  if (typeof window !== 'undefined') {
    useEventListener(window, WATCH_HISTORY_UPDATED_EVENT, (event: Event) => {
      const next = sanitizeWatchHistory((event as CustomEvent<WatchHistoryRecord[]>).detail ?? readWatchHistoryFromStorage())
      if (JSON.stringify(next) !== JSON.stringify(watchHistory.value))
        watchHistory.value = next
    })
  }
  const playlistPickerOpen = shallowRef(false)
  const playlistPickerEntries = shallowRef<LibraryEntry[]>([])
  const playlistFormTarget = shallowRef<
    | {
      mode: 'create'
      initialName?: string
      initialDescription?: string
      initialEntries?: LibraryEntry[]
    }
    | { mode: 'edit', playlistId: string }
    | null
  >(null)
  const rawNonJunkWhitelist = useStorage<NonJunkWhitelistState>(
    NON_JUNK_WHITELIST_STORAGE_KEY,
    createEmptyNonJunkWhitelist(),
  )
  const nonJunkDialogOpen = shallowRef(false)
  const nonJunkWhitelist = computed(() => sanitizeNonJunkWhitelist(rawNonJunkWhitelist.value))
  const nonJunkFiles = computed(() =>
    Object.values(nonJunkWhitelist.value.files).sort((a, b) => b.addedAt - a.addedAt),
  )
  const nonJunkFolders = computed(() =>
    Object.values(nonJunkWhitelist.value.folders).sort((a, b) => b.addedAt - a.addedAt),
  )
  const nonJunkFidSet = computed(() => new Set(Object.keys(nonJunkWhitelist.value.files)))
  const rawFolderLabels = useStorage<FolderLabelsMap>(FOLDER_LABELS_STORAGE_KEY, {})
  const rawFolderRules = useStorage<FolderRulesMap>(FOLDER_RULES_STORAGE_KEY, {})
  const folderLabels = computed(() => sanitizeFolderLabelsMap(rawFolderLabels.value))
  const folderRules = computed(() => sanitizeFolderRulesMap(rawFolderRules.value))
  const videoMetaMap = ref<VideoMetaMap>(readStoredVideoMetaMap())
  if (typeof window !== 'undefined') {
    useEventListener(window, VIDEO_META_UPDATED_EVENT, () => {
      videoMetaMap.value = readStoredVideoMetaMap()
    })
  }
  const dedupeProtectedFids = computed(() => {
    const set = new Set<string>()
    for (const [fid, meta] of Object.entries(videoMetaMap.value)) {
      if (meta?.keep === true)
        set.add(fid)
    }
    return set
  })
  const dedupeFolderPolicyByCid = computed(() => {
    const map = new Map<string, FolderDedupePolicy>()
    const rules = folderRules.value
    if (Object.keys(rules).length === 0)
      return map
    void folderPathResolver.version.value
    const cids = new Set<string>(Object.keys(rules))
    for (const v of videos.value) {
      if (v.cid && v.cid !== '0')
        cids.add(v.cid)
    }
    const lookup = (id: string) => folderPathResolver.getCached(id) ?? undefined
    for (const cid of cids) {
      const effective = resolveEffectiveFolderRule(cid, rules, lookup)
      if (effective.rule?.dedupe)
        map.set(cid, effective.rule.dedupe)
    }
    return map
  })
  const directNonJunkCidSet = computed(() => {
    const cids = new Set(Object.keys(nonJunkWhitelist.value.folders))
    for (const [cid, rule] of Object.entries(folderRules.value)) {
      if (rule.notJunk)
        cids.add(cid)
    }
    return cids
  })
  let prevEffectiveNonJunkCids = new Set<string>()
  const effectiveNonJunkCidSet = computed(() => {
    const folders: typeof nonJunkWhitelist.value.folders = { ...nonJunkWhitelist.value.folders }
    for (const [cid, rule] of Object.entries(folderRules.value)) {
      if (rule.notJunk && !folders[cid]) {
        const cached = folderPathResolver.getCached(cid)
        folders[cid] = {
          cid,
          name: cached?.name || `目录 #${cid}`,
          path: cached?.fullPath || '',
          addedAt: rule.updatedAt || 0,
        }
      }
    }
    if (Object.keys(folders).length === 0) {
      if (prevEffectiveNonJunkCids.size > 0)
        prevEffectiveNonJunkCids = new Set<string>()
      return prevEffectiveNonJunkCids
    }
    void folderPathResolver.version.value
    const next = resolveEffectiveNonJunkCids(folders, folderPathResolver.getAllCached())
    if (next.size === prevEffectiveNonJunkCids.size) {
      let identical = true
      for (const cid of next) {
        if (!prevEffectiveNonJunkCids.has(cid)) {
          identical = false
          break
        }
      }
      if (identical)
        return prevEffectiveNonJunkCids
    }
    prevEffectiveNonJunkCids = next
    return next
  })
  const indexRootFolders = useUserSetting('indexRootFolders')
  const enableCinemaLibrary = useUserSetting('enableCinemaLibrary')
  const customSections = useUserSetting('customSections')

  watch(enableCinemaLibrary, (enabled) => {
    if (!enabled && filter.view === 'cinema')
      filter.view = 'all'
  })
  const scrollTop = shallowRef(0)
  const tagRailOpen = ref(false)
  const wallSelectionMode = shallowRef(false)
  const breadcrumbOrigin = shallowRef<'default' | 'actors'>('default')
  const actorAvatars = shallowRef<Record<string, string>>({})
  const customCoverKeys = shallowRef<Set<string>>(new Set())
  const customCoverVersions = shallowRef<Record<string, number>>({})
  const customAvatarUrls = shallowRef<Record<string, string>>({})
  const imagePickerTarget = shallowRef<MediaImagePickerTarget | null>(null)
  const playerOverlayPickCode = shallowRef<string | null>(null)
  const playerOverlayStartTime = shallowRef<number | null>(null)
  const playerOverlayMarkersOnly = shallowRef(false)
  const scrapingKeys = shallowRef<Set<string>>(new Set())
  const viewportScrapingKeys = shallowRef<Set<string>>(new Set())
  const missedScrapeKeys = shallowRef<Set<string>>(new Set())

  const bgScrapeState = shallowRef<BackgroundScrapeState>('idle')
  const bgScrapeReason = shallowRef('')
  const bgScrapeProcessed = shallowRef(0)

  const duplicateGroups = shallowRef<DuplicateGroup[]>([])
  const duplicateAnalyzing = shallowRef(false)
  const duplicateAnalyzedAt = shallowRef(0)
  const duplicateStale = shallowRef(true)

  const attemptedScrapeKeys = new Set<string>()
  const checkedAvatarActors = new Set<string>()
  const prefetchedCollectionCids = new Set<string>()
  const scrapeScheduler = new Scheduler<ScrapeResult>({
    maxConcurrent: 2,
    maxQueueLength: 200,
  })

  let dupController: AbortController | null = null
  let dupIdleTimer: ReturnType<typeof setTimeout> | null = null
  let folderRebuildTimer: ReturnType<typeof setTimeout> | null = null
  let deferredIndexTimer: ReturnType<typeof setTimeout> | null = null
  let rebuildSeq = 0

  const actorAndNotes = createLibraryActorAndNotes({
    libraryIndex,
    filter,
    customActorMerges,
    hiddenActorKeys,
    hiddenActorKeySet,
    favoriteActorKeys,
    favoriteActorKeySet,
    actorNotes,
    mediaNotes,
    actorAvatars,
    customCoverKeys,
    customCoverVersions,
    customAvatarUrls,
    imagePickerTarget,
    checkedAvatarActors,
    rebuildIndexOnly: () => rebuildIndexOnly(),
    logger,
  })
  const {
    matchActorAvatars,
    matchSpecificActorAvatars,
    pauseActorAvatarMatch,
    isActorHidden,
    hideActor,
    unhideActor,
    isActorFavorite,
    toggleFavoriteActor,
    getActorNote,
    setActorNote,
    getMediaNote,
    setMediaNote,
    syncMediaNoteFromDrive,
    resolveActorStorageKey,
    getActorAvatarCandidates,
    getActorAvatarUrl,
    proxyFailedActorAvatar,
    setActorAvatarFallback,
    openCoverPicker,
    openAvatarPicker,
    closeImagePicker,
    bumpCustomCoverVersion,
    applyCustomCover,
    resetCustomCover,
    applyCustomAvatar,
    resetCustomAvatar,
    getActorMergeGroup,
    mergeActors,
    unmergeActorAlias,
    dissolveActorMergeGroup,
  } = actorAndNotes

  async function runDuplicateAnalysis(force = false): Promise<DuplicateGroup[]> {
    if (!force && !duplicateStale.value && duplicateAnalyzedAt.value > 0)
      return duplicateGroups.value

    if (dupIdleTimer) {
      clearTimeout(dupIdleTimer)
      dupIdleTimer = null
    }

    dupController?.abort()
    const controller = new AbortController()
    dupController = controller
    duplicateAnalyzing.value = true

    try {
      const result = await analyzeDuplicateGroupsInWorker(
        videos.value,
        entries.value,
        markerDocs.value,
        {
          chunkSize: 200,
          signal: controller.signal,
          manualMultiPartMap: manualMultiPartMap.value,
          manualNotMultiPartKeys: manualNotMultiPartKeys.value,
        },
      )
      if (controller.signal.aborted)
        return duplicateGroups.value
      duplicateGroups.value = result
      duplicateAnalyzedAt.value = Date.now()
      duplicateStale.value = false
      return result
    }
    catch (error) {
      if (!controller.signal.aborted)
        logger.warn('后台重复影片分析失败', error)
      return duplicateGroups.value
    }
    finally {
      if (dupController === controller) {
        duplicateAnalyzing.value = false
        dupController = null
      }
    }
  }

  function scheduleBackgroundDuplicateAnalysis(delayMs = 12000) {
    if (dupIdleTimer)
      clearTimeout(dupIdleTimer)
    if (videos.value.length === 0) {
      duplicateGroups.value = []
      duplicateStale.value = false
      return
    }

    dupIdleTimer = setTimeout(() => {
      dupIdleTimer = null
      if (indexing.value) {
        scheduleBackgroundDuplicateAnalysis(1500)
        return
      }
      if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => {
          void runDuplicateAnalysis()
        }, { timeout: 4000 })
      }
      else {
        void runDuplicateAnalysis()
      }
    }, delayMs)
  }

  function ensureActorAvatarsMatched(targetNames?: string[]) {
    if (targetNames && targetNames.length > 0) {
      void matchSpecificActorAvatars(targetNames)
      return
    }
    void matchActorAvatars(libraryIndex.value.actorStats)
  }

  function applyMarkerDoc(pickCode: string, doc: MarkerDoc | null) {
    if (!pickCode)
      return
    const prevDoc = markerDocs.value[pickCode]
    const prevCount = prevDoc?.markers?.filter(marker => !marker.deleted).length ?? 0
    const nextCount = doc?.markers?.filter(marker => !marker.deleted).length ?? 0

    const nextDocs = { ...markerDocs.value }
    if (doc)
      nextDocs[pickCode] = doc
    else
      delete nextDocs[pickCode]
    markerDocs.value = nextDocs

    if (prevCount !== nextCount && videos.value.length > 0)
      rebuildEntries({ preserveDuplicates: true })
  }

  function buildAggregateOptions() {
    const excludedRootCids = new Set(getConfiguredIndexRootCids(indexRootFolders.value))
    return {
      excludedRootCids,
      ungroupedCids: ungroupedCollectionCidSet.value,
      customCollections: customCollections.value,
      manualAvBindings: manualAvBindings.value,
      manualCollections: manualCollections.value,
      folderNameLookup: (cid: string) => folderPathResolver.getCached(cid)?.name,
      folderPathLookup: (cid: string) => folderPathResolver.getCached(cid) ?? undefined,
      folderLabels: folderLabels.value,
      folderRules: folderRules.value,
    }
  }

  function commitEntries(nextEntries: LibraryEntry[], options: { preserveDuplicates?: boolean } = {}) {
    const enrichedEntries = applyManualEntryActors(nextEntries, manualEntryActorsMap.value)
    const nextIndex = buildLibraryIndex(enrichedEntries, actorWorks.value, customActorMerges.value)
    entries.value = enrichedEntries
    libraryIndex.value = nextIndex
    if (!options.preserveDuplicates) {
      duplicateStale.value = true
      scheduleBackgroundDuplicateAnalysis()
    }

    const missingFolderCids: string[] = []
    for (const item of nextEntries) {
      if (item.kind === 'collection') {
        const parsed = parseCollectionMediaKey(item.mediaKey)
        if (!parsed || parsed.kind !== 'folder')
          continue
        const cid = parsed.id
        if (!cid || prefetchedCollectionCids.has(cid) || folderPathResolver.getCached(cid))
          continue
        prefetchedCollectionCids.add(cid)
        missingFolderCids.push(cid)
        continue
      }
      if (isCinemaEntry(item)) {
        const primaryFile = item.files[0]
        const cid = primaryFile?.cid?.trim()
        if (
          cid
          && cid !== '0'
          && primaryFile
          && needsCinemaFolderFallback(primaryFile.name)
          && !prefetchedCollectionCids.has(cid)
          && !folderPathResolver.getCached(cid)
        ) {
          prefetchedCollectionCids.add(cid)
          missingFolderCids.push(cid)
        }
      }
    }
    if (missingFolderCids.length > 0)
      folderPathResolver.prefetch(missingFolderCids)
  }

  function clearDeferredIndexTimer() {
    if (deferredIndexTimer) {
      clearTimeout(deferredIndexTimer)
      deferredIndexTimer = null
    }
  }

  function rebuildEntries(options: { preserveDuplicates?: boolean } = {}) {
    rebuildSeq += 1
    clearDeferredIndexTimer()
    if (folderRebuildTimer) {
      clearTimeout(folderRebuildTimer)
      folderRebuildTimer = null
    }
    const nextEntries = aggregateLibraryEntries(
      videos.value,
      metaMap.value,
      markerDocs.value,
      buildAggregateOptions(),
    )
    commitEntries(nextEntries, options)
  }

  async function rebuildEntriesAsync(options: { preserveDuplicates?: boolean } = {}) {
    const seq = ++rebuildSeq
    clearDeferredIndexTimer()
    if (folderRebuildTimer) {
      clearTimeout(folderRebuildTimer)
      folderRebuildTimer = null
    }
    const nextEntries = await aggregateLibraryEntriesAsync(
      videos.value,
      metaMap.value,
      markerDocs.value,
      buildAggregateOptions(),
    )
    if (seq !== rebuildSeq)
      return
    commitEntries(nextEntries, options)
  }

  function rebuildIndexOnly() {
    clearDeferredIndexTimer()
    if (entries.value.length === 0)
      return
    libraryIndex.value = buildLibraryIndex(entries.value, actorWorks.value, customActorMerges.value)
  }

  function upsertActorWorks(entry: ActorWorksCacheEntry) {
    const targetKey = normalizeActorKey(entry.actorKey || entry.name)
    if (!targetKey)
      return
    const next = [...actorWorks.value]
    const existingIndex = next.findIndex(item => normalizeActorKey(item.actorKey || item.name) === targetKey)
    if (existingIndex >= 0)
      next[existingIndex] = entry
    else
      next.push(entry)
    actorWorks.value = next
    rebuildIndexOnly()
  }

  function scheduleDeferredIndexRefresh(delayMs = 3000) {
    clearDeferredIndexTimer()
    deferredIndexTimer = setTimeout(() => {
      deferredIndexTimer = null
      if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => {
          rebuildIndexOnly()
        }, { timeout: 1500 })
      }
      else {
        rebuildIndexOnly()
      }
    }, delayMs)
  }

  function patchEntryMeta(mediaKey: string, meta: UnifiedMediaMeta): boolean {
    const existing = libraryIndex.value.entryMap.get(mediaKey)
    if (!existing)
      return false
    const entryIndex = entries.value.findIndex(item => item.mediaKey === mediaKey)
    if (entryIndex < 0)
      return false

    const nextKind = existing.kind === 'collection'
      ? 'collection'
      : (existing.kind === 'movie' || existing.kind === 'tv')
          ? existing.kind
          : (meta.kind ?? existing.kind)
    const nextExternalId = existing.kind === 'collection'
      ? undefined
      : (meta.externalId ?? existing.externalId)
    const nextUncensoredKind = detectEntryUncensoredKind({
      kind: nextKind,
      externalId: nextExternalId,
      files: existing.files,
      meta,
      driveLabels: existing.driveLabels,
    })
    const nextIsLtx = nextUncensoredKind === 'ltx' || existing.files.some(file => isLtxFileName(file.name))

    const nextEntry: LibraryEntry = {
      ...existing,
      kind: nextKind,
      externalId: nextExternalId,
      meta,
      ...(nextIsLtx ? { isLtx: true } : {}),
      ...(nextUncensoredKind ? { uncensoredKind: nextUncensoredKind } : {}),
    }
    if (!nextIsLtx)
      delete nextEntry.isLtx
    if (!nextUncensoredKind)
      delete nextEntry.uncensoredKind

    const nextEntries = entries.value.slice()
    nextEntries[entryIndex] = nextEntry
    entries.value = nextEntries
    libraryIndex.value.patchEntry(nextEntry)
    return true
  }

  function scheduleFolderRebuild(delayMs = 450, resetExisting = true) {
    if (!resetExisting && folderRebuildTimer)
      return
    if (folderRebuildTimer)
      clearTimeout(folderRebuildTimer)
    folderRebuildTimer = setTimeout(() => {
      folderRebuildTimer = null
      void rebuildEntriesAsync({ preserveDuplicates: true })
    }, delayMs)
  }

  let folderVersionTimer: ReturnType<typeof globalThis.setTimeout> | undefined
  watch(
    () => folderPathResolver.version.value,
    () => {
      if (folderVersionTimer !== undefined)
        globalThis.clearTimeout(folderVersionTimer)
      folderVersionTimer = globalThis.setTimeout(() => {
        folderVersionTimer = undefined
        const patchedCollections = new Map<number, LibraryEntry>()
        let hasResolvableCinema = false

        entries.value.forEach((item, index) => {
          if (item.kind === 'collection') {
            const parsed = parseCollectionMediaKey(item.mediaKey)
            if (!parsed || parsed.kind !== 'folder')
              return
            const cid = parsed.id
            const cachedName = folderPathResolver.getCached(cid)?.name?.trim()
            if (!cachedName)
              return
            const customTitle = customCollections.value[cid]?.title?.trim()
            if (!customTitle && item.meta && item.meta.title !== cachedName) {
              patchedCollections.set(index, {
                ...item,
                meta: {
                  ...item.meta,
                  title: cachedName,
                },
              })
            }
            return
          }
          if (!hasResolvableCinema && isCinemaEntry(item) && item.meta === null) {
            const primaryFile = item.files[0]
            if (primaryFile && needsCinemaFolderFallback(primaryFile.name))
              hasResolvableCinema = Boolean(folderPathResolver.getCached(primaryFile.cid)?.name?.trim())
          }
        })

        if (patchedCollections.size > 0) {
          const nextEntries = entries.value.slice()
          patchedCollections.forEach((updated, index) => {
            nextEntries[index] = updated
            libraryIndex.value.patchEntry(updated)
          })
          entries.value = nextEntries
        }

        if (hasResolvableCinema) {
          if (!folderPathResolver.isBusy())
            scheduleFolderRebuild(450, true)
          else
            scheduleFolderRebuild(3000, false)
        }
      }, 800)
    },
  )

  const adFilterOptions = computed<Required<AdVideoDetectOptions>>(() => ({
    maxDurationSec: clampAdMaxDurationSec(adMaxDurationSec.value),
    maxSizeMB: clampAdMaxSizeMB(adMaxSizeMB.value),
    matchMode: normalizeAdMatchMode(adMatchMode.value),
    excludeStarred: true,
    excludedFids: nonJunkFidSet.value,
    excludedCids: effectiveNonJunkCidSet.value,
  }))

  watch(
    [() => nonJunkFolders.value.length, videos, adMaxSizeMB, adMaxDurationSec, adMatchMode],
    ([folderCount, list]) => {
      if (folderCount === 0 || list.length === 0)
        return
      const rawOptions: AdVideoDetectOptions = {
        maxDurationSec: clampAdMaxDurationSec(adMaxDurationSec.value),
        maxSizeMB: clampAdMaxSizeMB(adMaxSizeMB.value),
        matchMode: normalizeAdMatchMode(adMatchMode.value),
        excludeStarred: true,
      }
      const missingCids = new Set<string>()
      for (const folder of nonJunkFolders.value) {
        if (folder.cid && folder.cid !== '0' && !folderPathResolver.getCached(folder.cid))
          missingCids.add(folder.cid)
      }
      for (const video of list) {
        if (
          video.cid
          && video.cid !== '0'
          && !folderPathResolver.getCached(video.cid)
          && isAdVideo(video, rawOptions)
        ) {
          missingCids.add(video.cid)
        }
      }
      if (missingCids.size > 0)
        folderPathResolver.prefetch(missingCids)
    },
    { immediate: true },
  )
  const adEntryKeySet = computed(() =>
    new Set(
      entries.value
        .filter(entry => isAdLibraryEntry(entry, adFilterOptions.value))
        .map(entry => entry.mediaKey),
    ),
  )
  const hardJunkEntryKeySet = computed(() =>
    new Set(
      entries.value
        .filter(entry => isHardJunkLibraryEntry(entry))
        .map(entry => entry.mediaKey),
    ),
  )
  const excludedWallEntryKeySet = computed(() =>
    hideAdVideos.value ? adEntryKeySet.value : hardJunkEntryKeySet.value,
  )
  const adEntryCount = computed(() => adEntryKeySet.value.size)
  const visibleEntries = computed(() =>
    entries.value.filter(entry => !excludedWallEntryKeySet.value.has(entry.mediaKey)),
  )
  const totalVisibleEntryCount = computed(() => visibleEntries.value.length)
  const playlistMembership = computed(() =>
    buildPlaylistMembershipIndex(playlists.value, entries.value, libraryIndex.value.entryMap),
  )
  const watchHistoryIndex = computed(() =>
    buildWatchHistoryIndex(watchHistory.value, entries.value),
  )
  const historyCount = computed(() => {
    let count = 0
    for (const key of watchHistoryIndex.value.entryKeys) {
      if (!excludedWallEntryKeySet.value.has(key))
        count += 1
    }
    return count
  })
  const playlistCounts = computed<Record<string, number>>(() => {
    const counts: Record<string, number> = {}
    for (const playlist of playlists.value) {
      const resolved = playlistMembership.value.resolvedEntriesByPlaylistId.get(playlist.id) ?? []
      counts[playlist.id] = resolved.filter(entry => !excludedWallEntryKeySet.value.has(entry.mediaKey)).length
    }
    return counts
  })
  const filteredEntries = computed(() => {
    const activePlaylistId = parsePlaylistViewId(filter.view)
    const isHistory = filter.view === 'history'
    return libraryIndex.value.query(
      filter,
      {
        ...(activePlaylistId
          ? {
              includeKeys: playlistMembership.value.entryKeysByPlaylistId.get(activePlaylistId) ?? new Set<string>(),
              playlistOrderMap: playlistMembership.value.orderMapByPlaylistId.get(activePlaylistId),
            }
          : {}),
        ...(isHistory
          ? {
              includeKeys: watchHistoryIndex.value.entryKeys,
              historyOrderMap: watchHistoryIndex.value.orderMap,
            }
          : {}),
        excludeKeys: excludedWallEntryKeySet.value,
        mediaNotes: mediaNotes.value,
        actorNotes: actorNotes.value,
      },
    )
  })
  const visibleEntryStats = computed(() => {
    let visibleEntryCount = 0
    let cinemaCount = 0
    let ltxCount = 0
    let uncensoredCount = 0
    let scrapedCount = 0
    let starredCount = 0
    let markedCount = 0
    const sectionCounts: Record<string, number> = {}

    for (const entry of visibleEntries.value) {
      if (entry.sectionId) {
        sectionCounts[entry.sectionId] = (sectionCounts[entry.sectionId] ?? 0) + 1
      }
      else if (isCinemaEntry(entry) || entry.collectionScope === 'cinema') {
        cinemaCount += 1
      }
      else {
        visibleEntryCount += 1
      }

      if (entry.isLtx)
        ltxCount += 1
      if (entry.uncensoredKind)
        uncensoredCount += 1
      if (entry.meta !== null)
        scrapedCount += 1
      if (entry.starred)
        starredCount += 1
      if (entry.markerCount > 0)
        markedCount += 1
    }

    return {
      visibleEntryCount,
      cinemaCount,
      ltxCount,
      uncensoredCount,
      sectionCounts,
      scrapedCount,
      starredCount,
      markedCount,
    }
  })

  const visibleEntryCount = computed(() => visibleEntryStats.value.visibleEntryCount)
  const cinemaCount = computed(() => visibleEntryStats.value.cinemaCount)
  const ltxCount = computed(() => visibleEntryStats.value.ltxCount)
  const uncensoredCount = computed(() => visibleEntryStats.value.uncensoredCount)
  const sectionCounts = computed<Record<string, number>>(() => visibleEntryStats.value.sectionCounts)

  function commitAdThresholds(next?: { maxDurationSec?: unknown, maxSizeMB?: unknown, matchMode?: unknown }) {
    const duration = clampAdMaxDurationSec(
      next && 'maxDurationSec' in next ? next.maxDurationSec : adMaxDurationSec.value,
    )
    if (adMaxDurationSec.value !== duration)
      adMaxDurationSec.value = duration

    const size = clampAdMaxSizeMB(
      next && 'maxSizeMB' in next ? next.maxSizeMB : adMaxSizeMB.value,
    )
    if (adMaxSizeMB.value !== size)
      adMaxSizeMB.value = size

    const mode = normalizeAdMatchMode(
      next && 'matchMode' in next ? next.matchMode : adMatchMode.value,
    )
    if (adMatchMode.value !== mode)
      adMatchMode.value = mode
  }

  const {
    applyFileStar,
    applyFilesStar,
    applyFileLabels,
    applyFilesLabels,
    applyFileRename,
    applyFileMove,
    applyMovedFiles,
    applyFilesDelete,
    applyFileDelete,
  } = createLibraryMutations({
    videos,
    snapshotMeta,
    duplicateGroups,
    duplicateAnalyzedAt,
    duplicateStale,
    duplicateAnalyzing,
    rebuildEntries,
    logger,
  })

  function setBreadcrumbOrigin(origin: 'default' | 'actors') {
    breadcrumbOrigin.value = origin
  }

  function selectActor(name?: string) {
    filter.actor = !name || filter.actor === name ? undefined : name
    if (!filter.actor)
      breadcrumbOrigin.value = 'default'
  }

  function setActorFilter(name: string, options?: { fromActorsWall?: boolean }) {
    resetFilters()
    filter.actor = name
    breadcrumbOrigin.value = options?.fromActorsWall ? 'actors' : 'default'
  }

  function isSoleSubFilterOnView(
    targetView: LibraryView,
    activeKey: 'genre' | 'driveLabel',
  ): boolean {
    return (
      filter.view === targetView
      && !filter.actor
      && !filter.autoTag
      && !filter.director
      && !filter.publisher
      && !filter.uncensoredKind
      && filter.year === undefined
      && !filter.keyword.trim()
      && !filter.onlyStarred
      && !filter.onlyMarked
      && !filter.onlyLtx
      && !filter.onlyUncensored
      && filter.scrapeStatus === 'all'
      && filter.recentDays === undefined
      && (activeKey === 'genre' ? !filter.driveLabel : !filter.genre)
    )
  }

  function selectGenre(name?: string) {
    filter.genre = !name || filter.genre === name ? undefined : name
  }

  function selectGenreGlobal(name: string, options?: { preserveCinema?: boolean }) {
    const targetView: LibraryView = options?.preserveCinema ? 'cinema' : 'all'
    if (filter.genre === name && isSoleSubFilterOnView(targetView, 'genre')) {
      filter.genre = undefined
      return
    }
    resetFilters()
    if (options?.preserveCinema)
      setView('cinema')
    filter.genre = name
    scrollTop.value = 0
  }

  function selectPublisher(name?: string) {
    filter.publisher = !name || filter.publisher === name ? undefined : name
  }

  function selectDriveLabel(labelId?: string) {
    filter.driveLabel = !labelId || filter.driveLabel === labelId ? undefined : labelId
  }

  function selectDriveLabelGlobal(labelId: string) {
    if (filter.driveLabel === labelId && isSoleSubFilterOnView('all', 'driveLabel')) {
      filter.driveLabel = undefined
      return
    }
    resetFilters()
    filter.driveLabel = labelId
    scrollTop.value = 0
  }

  function selectAutoTag(tagId?: AutoTagId) {
    filter.autoTag = !tagId || filter.autoTag === tagId ? undefined : tagId
  }

  function selectUncensoredKind(kind?: UncensoredKind) {
    filter.uncensoredKind = !kind || filter.uncensoredKind === kind ? undefined : kind
  }

  function setTagRailOpen(open: boolean) {
    tagRailOpen.value = open
  }

  function toggleTagRail() {
    tagRailOpen.value = !tagRailOpen.value
  }

  function setWallSelectionMode(active: boolean) {
    wallSelectionMode.value = active
  }

  function toggleWallSelectionMode() {
    wallSelectionMode.value = !wallSelectionMode.value
  }

  function setView(view: LibraryView) {
    const prevView = filter.view
    filter.view = view
    if (view !== 'all')
      breadcrumbOrigin.value = 'default'
    if (view !== prevView)
      wallSelectionMode.value = false
    const isPlaylist = view.startsWith('playlist:')
    const wasPlaylist = prevView.startsWith('playlist:')
    const isHistory = view === 'history'
    const wasHistory = prevView === 'history'
    if (view === 'cinema' || prevView === 'cinema' || view.startsWith('section:') || isPlaylist || wasPlaylist || isHistory || wasHistory) {
      filter.actor = undefined
      filter.keyword = ''
      resetSubFilters()
    }
    if (isHistory && view !== prevView) {
      filter.sortBy = 'watchedAt'
      filter.sortAsc = false
    }
    else if (isPlaylist && view !== prevView) {
      filter.sortBy = 'playlistOrder'
      filter.sortAsc = false
    }
    else if (
      (!isPlaylist && wasPlaylist && filter.sortBy === 'playlistOrder')
      || (!isHistory && wasHistory && filter.sortBy === 'watchedAt')
    ) {
      filter.sortBy = 'mtime'
      filter.sortAsc = false
    }
    if (view === 'starred')
      filter.onlyStarred = false
    if (view === 'marked')
      filter.onlyMarked = false
  }

  function resetSubFilters() {
    filter.genre = undefined
    filter.director = undefined
    filter.publisher = undefined
    filter.year = undefined
    filter.driveLabel = undefined
    filter.autoTag = undefined
    filter.scrapeStatus = 'all'
    filter.recentDays = undefined
    filter.onlyStarred = false
    filter.onlyMarked = false
    filter.onlyLtx = false
    filter.onlyUncensored = false
    filter.uncensoredKind = undefined
  }

  function resetFilters() {
    filter.view = 'all'
    filter.keyword = ''
    filter.actor = undefined
    breadcrumbOrigin.value = 'default'
    resetSubFilters()
  }

  function getEntry(mediaKey: string): LibraryEntry | undefined {
    return libraryIndex.value.entryMap.get(mediaKey)
  }

  function openPlayerOverlay(
    pickCode: string,
    startTime?: number,
    options?: { forceOverlay?: boolean, markersOnly?: boolean },
  ) {
    if (!pickCode)
      return
    recordWatchHistoryToStorage({ pickCode })
    const markersOnly = Boolean(options?.markersOnly)
    if (!options?.forceOverlay && userSettings.value.playerOpenMode === 'newTab') {
      void goToPlayer({ pickCode }, true, startTime, { markersOnly })
      return
    }
    playerOverlayPickCode.value = pickCode
    playerOverlayStartTime.value = typeof startTime === 'number' && Number.isFinite(startTime) && startTime > 0
      ? Math.floor(startTime)
      : null
    playerOverlayMarkersOnly.value = markersOnly
  }

  function closePlayerOverlay() {
    playerOverlayPickCode.value = null
    playerOverlayStartTime.value = null
    playerOverlayMarkersOnly.value = false
  }

  function getEntryWatchHistory(mediaKey: string): WatchHistoryRecord | undefined {
    return watchHistoryIndex.value.latestRecordByMediaKey.get(mediaKey)
  }

  function removeEntriesFromWatchHistory(targetEntries: readonly LibraryEntry[]): number {
    const pickCodes = new Set<string>()
    const fids = new Set<string>()
    for (const entry of targetEntries) {
      for (const file of entry.files) {
        if (file.pickCode)
          pickCodes.add(file.pickCode)
        if (file.fid)
          fids.add(file.fid)
      }
    }
    if (pickCodes.size === 0 && fids.size === 0)
      return 0
    const before = watchHistory.value.length
    const next = removeWatchHistoryRecords(watchHistory.value, pickCodes, fids)
    watchHistory.value = writeWatchHistoryToStorage(next)
    return Math.max(0, before - watchHistory.value.length)
  }

  function clearWatchHistory() {
    watchHistory.value = writeWatchHistoryToStorage([])
  }

  function saveCollectionMeta(
    cid: string,
    patch: {
      title?: string
      overview?: string
      genres?: string[]
      actors?: string[]
    },
  ) {
    const sanitized = sanitizeCollectionCustomMeta(cid, patch)
    const next = { ...customCollections.value }
    if (sanitized)
      next[sanitized.cid] = sanitized
    else
      delete next[cid.trim()]
    customCollections.value = next
    rebuildEntries({ preserveDuplicates: true })
  }

  function isCollectionUngrouped(cid: string): boolean {
    return ungroupedCollectionCidSet.value.has(cid.trim())
  }

  function setCollectionUngrouped(cid: string, ungrouped: boolean) {
    const normalizedCid = cid.trim()
    if (!normalizedCid)
      return
    const next = new Set(ungroupedCollectionCids.value)
    if (ungrouped)
      next.add(normalizedCid)
    else
      next.delete(normalizedCid)
    ungroupedCollectionCids.value = Array.from(next)
    rebuildEntries()
  }

  function createManualCollection(input: CreateManualCollectionInput): ManualCollection | null {
    const { collections, created } = createManualCollectionRecord(manualCollections.value, input)
    if (!created)
      return null
    manualCollections.value = collections
    rebuildEntries({ preserveDuplicates: true })
    return created
  }

  function appendToManualCollection(collectionId: string, fids: string[]) {
    manualCollections.value = appendFidsToManualCollection(manualCollections.value, collectionId, fids)
    rebuildEntries({ preserveDuplicates: true })
  }

  function updateManualCollectionMeta(
    collectionId: string,
    patch: {
      title?: string
      overview?: string
      genres?: string[]
      actors?: string[]
      coverUrl?: string
      coverReferer?: string
    },
  ) {
    manualCollections.value = updateManualCollectionRecord(manualCollections.value, collectionId, patch)
    rebuildEntries({ preserveDuplicates: true })
  }

  function removeFilesFromManualCollection(collectionId: string, fids: string[]): boolean {
    const next = removeFidsFromManualCollection(manualCollections.value, collectionId, fids)
    const stillExists = next.some(item => item.id === collectionId)
    manualCollections.value = next
    rebuildEntries({ preserveDuplicates: true })
    return stillExists
  }

  function dissolveManualCollection(collectionId: string) {
    manualCollections.value = dissolveManualCollectionRecord(manualCollections.value, collectionId)
    rebuildEntries({ preserveDuplicates: true })
  }

  function getEntryPlaylists(mediaKey: string): MediaPlaylist[] {
    return playlistMembership.value.playlistsByMediaKey.get(mediaKey) ?? []
  }

  function getPlaylistEntries(playlistId: string): LibraryEntry[] {
    return playlistMembership.value.resolvedEntriesByPlaylistId.get(playlistId) ?? []
  }

  function getSectionEntries(sectionId: string): LibraryEntry[] {
    return entries.value.filter(entry => entry.sectionId === sectionId)
  }

  function openAddToPlaylistDialog(targetEntries: readonly LibraryEntry[]) {
    const valid = targetEntries.filter(entry => Boolean(entry?.mediaKey))
    if (valid.length === 0)
      return
    playlistPickerEntries.value = [...valid]
    playlistPickerOpen.value = true
  }

  function closeAddToPlaylistDialog() {
    playlistPickerOpen.value = false
    playlistPickerEntries.value = []
  }

  function openCreatePlaylistDialog(preset?: {
    initialName?: string
    initialDescription?: string
    initialEntries?: readonly LibraryEntry[]
  }) {
    playlistFormTarget.value = {
      mode: 'create',
      ...(preset?.initialName ? { initialName: preset.initialName } : {}),
      ...(preset?.initialDescription ? { initialDescription: preset.initialDescription } : {}),
      ...(preset?.initialEntries?.length ? { initialEntries: [...preset.initialEntries] } : {}),
    }
  }

  function openEditPlaylistDialog(playlistId: string) {
    if (!playlists.value.some(item => item.id === playlistId))
      return
    playlistFormTarget.value = { mode: 'edit', playlistId }
  }

  function closePlaylistFormDialog() {
    playlistFormTarget.value = null
  }

  function isNonJunkFile(fid: string): boolean {
    return nonJunkFidSet.value.has(fid)
  }

  function isNonJunkFolder(cid: string): boolean {
    return Boolean(cid && cid !== '0' && effectiveNonJunkCidSet.value.has(cid))
  }

  function isDirectNonJunkFolder(cid: string): boolean {
    return Boolean(cid && cid !== '0' && directNonJunkCidSet.value.has(cid))
  }

  function markFilesAsNonJunk(files: ReadonlyArray<{ fid: string, cid?: string, name?: string }>): number {
    const res = upsertNonJunkFiles(nonJunkWhitelist.value, files)
    rawNonJunkWhitelist.value = res.state
    return res.addedCount
  }

  function unmarkFilesAsNonJunk(fids: Iterable<string>): number {
    const res = removeNonJunkFiles(nonJunkWhitelist.value, fids)
    rawNonJunkWhitelist.value = res.state
    return res.removedCount
  }

  function clearAllNonJunkFiles() {
    rawNonJunkWhitelist.value = clearNonJunkFiles(nonJunkWhitelist.value)
  }

  function markFoldersAsNonJunk(folders: ReadonlyArray<{ cid: string, name?: string, path?: string }>): number {
    const uncachedCids: string[] = []
    const enriched = folders.map((item) => {
      const cached = folderPathResolver.getCached(item.cid)
      if (!cached && item.cid && item.cid !== '0')
        uncachedCids.push(item.cid)
      return {
        cid: item.cid,
        name: item.name?.trim() || cached?.name || '',
        path: item.path?.trim() || cached?.fullPath || item.name?.trim() || '',
      }
    })
    const res = upsertNonJunkFolders(nonJunkWhitelist.value, enriched)
    rawNonJunkWhitelist.value = res.state
    if (uncachedCids.length > 0)
      folderPathResolver.prefetch(uncachedCids)
    return res.addedCount
  }

  function unmarkFoldersAsNonJunk(cids: Iterable<string>): number {
    const res = removeNonJunkFolders(nonJunkWhitelist.value, cids)
    rawNonJunkWhitelist.value = res.state
    return res.removedCount
  }

  function clearAllNonJunkFolders() {
    rawNonJunkWhitelist.value = clearNonJunkFolders(nonJunkWhitelist.value)
  }

  async function pickNonJunkFolders(): Promise<boolean> {
    const initialFolders = nonJunkFolders.value.map((folder) => {
      const cached = folderPathResolver.getCached(folder.cid)
      return {
        cid: folder.cid,
        name: cached?.name || folder.name,
        path: cached?.fullPath || folder.path || folder.name,
        category: 'jav' as const,
      }
    })
    const picked = await openIndexFolderPicker({
      title: '选择非垃圾视频白名单目录（可多选）',
      description: '选中的目录（及其子目录）下的所有视频均不会被列为疑似广告/垃圾视频，也不会在展示墙被自动隐藏。',
      fixedCategory: 'jav',
      selectedLabel: '已选白名单目录',
      emptyHint: '（暂未添加白名单目录）',
      clearText: '清空',
      initialFolders,
    })
    if (picked === null)
      return false
    rawNonJunkWhitelist.value = replaceNonJunkFolders(nonJunkWhitelist.value, picked)
    const missing = picked.map(item => item.cid).filter(cid => cid && cid !== '0' && !folderPathResolver.getCached(cid))
    if (missing.length > 0)
      folderPathResolver.prefetch(missing)
    return true
  }

  function openNonJunkWhitelistDialog() {
    nonJunkDialogOpen.value = true
  }

  function closeNonJunkWhitelistDialog() {
    nonJunkDialogOpen.value = false
  }

  function createPlaylist(input: {
    name: string
    description?: string
    pinnedToSider?: boolean
    entries?: readonly LibraryEntry[]
  }): MediaPlaylist | null {
    const { playlists: next, created } = createMediaPlaylistRecord(playlists.value, input)
    if (!created)
      return null
    playlists.value = next
    return created
  }

  function updatePlaylist(
    playlistId: string,
    patch: {
      name?: string
      description?: string
      pinnedToSider?: boolean
      items?: readonly MediaPlaylistItem[]
    },
  ) {
    playlists.value = updateMediaPlaylistRecord(playlists.value, playlistId, patch)
  }

  function togglePlaylistPinned(playlistId: string): boolean {
    const { playlists: next, pinned } = toggleMediaPlaylistPinned(playlists.value, playlistId)
    playlists.value = next
    return pinned
  }

  function deletePlaylist(playlistId: string) {
    playlists.value = deleteMediaPlaylistRecord(playlists.value, playlistId)
    if (filter.view === `playlist:${playlistId}`)
      setView('all')
  }

  function clearPlaylistItems(playlistId: string) {
    playlists.value = clearMediaPlaylistItemsRecord(playlists.value, playlistId)
  }

  function addEntriesToPlaylist(playlistId: string, targetEntries: readonly LibraryEntry[]): number {
    const { playlists: next, addedCount } = addEntriesToMediaPlaylist(playlists.value, playlistId, targetEntries)
    playlists.value = next
    return addedCount
  }

  function removeEntriesFromPlaylist(playlistId: string, targetEntries: readonly LibraryEntry[]): number {
    const { playlists: next, removedCount } = removeEntriesFromMediaPlaylist(playlists.value, playlistId, targetEntries)
    playlists.value = next
    return removedCount
  }

  function applyPlaylistSelection(
    targetEntries: readonly LibraryEntry[],
    changes: ReadonlyArray<{ playlistId: string, action: 'add' | 'remove' }>,
  ) {
    playlists.value = applyBatchPlaylistSelection(playlists.value, targetEntries, changes)
  }

  const wallTotalPages = computed(() =>
    getWallTotalPages(filteredEntries.value.length, wallPageSize.value),
  )

  function setWallPage(page: number) {
    const next = clampWallPage(page, filteredEntries.value.length, wallPageSize.value)
    if (wallPage.value !== next)
      wallPage.value = next
    scrollTop.value = 0
  }

  function setWallPageSize(size: number) {
    const next = normalizeWallPageSize(size)
    if (wallPageSize.value !== next)
      wallPageSize.value = next
    wallPage.value = 1
    scrollTop.value = 0
  }

  watch(
    [
      () => filter.view,
      () => filter.keyword,
      () => filter.actor,
      () => filter.genre,
      () => filter.director,
      () => filter.publisher,
      () => filter.year,
      () => filter.driveLabel,
      () => filter.scrapeStatus,
      () => filter.recentDays,
      () => filter.onlyStarred,
      () => filter.onlyMarked,
      () => filter.onlyLtx,
      () => filter.onlyUncensored,
      () => filter.uncensoredKind,
      () => filter.sortBy,
      () => filter.sortAsc,
      hideAdVideos,
      adMaxDurationSec,
      adMaxSizeMB,
      adMatchMode,
    ],
    () => {
      wallPage.value = 1
      scrollTop.value = 0
    },
  )

  watch(wallTotalPages, (total) => {
    if (wallPage.value > total)
      wallPage.value = total
  })

  const scrapedCount = computed(() => visibleEntryStats.value.scrapedCount)
  const starredCount = computed(() => visibleEntryStats.value.starredCount)
  const markedCount = computed(() => visibleEntryStats.value.markedCount)
  const scrapingCount = computed(() => scrapingKeys.value.size)
  const missedScrapeCount = computed(() => missedScrapeKeys.value.size)
  const bgScrapePendingCount = computed(() =>
    visibleEntries.value.filter(entry =>
      isScrapableEntry(entry)
      && (
        (entry.meta === null && !missedScrapeKeys.value.has(entry.mediaKey))
        || ((entry.kind === 'movie' || entry.kind === 'tv') && needsCinemaMetaEnrichment(entry.meta))
      ),
    ).length,
  )

  const {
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
  } = createLibraryScrape({
    videos,
    metaMap,
    libraryIndex,
    visibleEntries,
    filteredEntries,
    manualAvBindings,
    scrapingKeys,
    viewportScrapingKeys,
    missedScrapeKeys,
    attemptedScrapeKeys,
    bgScrapeState,
    bgScrapeReason,
    bgScrapeProcessed,
    bgScrapePendingCount,
    scrapeScheduler,
    rebuildEntries,
    patchEntryMeta,
    scheduleDeferredIndexRefresh,
    bumpCustomCoverVersion,
    logger,
  })

  const {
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
  } = createLibrarySync({
    initialized,
    initializing,
    indexing,
    indexProgress,
    indexError,
    lastIndexedAt,
    snapshotMeta,
    videos,
    metaMap,
    actorWorks,
    markerDocs,
    entries,
    filter,
    indexRootFolders,
    enableCinemaLibrary,
    customSections,
    manualAvBindings,
    playlists,
    missedScrapeKeys,
    customCoverKeys,
    customAvatarUrls,
    applyFilesStar,
    rebuildEntries,
    rebuildEntriesAsync,
    rebuildIndexOnly,
    enqueueScrape,
    logger,
  })

  async function createCustomSectionOrPlaylist(
    initialKind: CustomSectionDialogKind = 'section',
  ): Promise<{ kind: 'section' | 'playlist', id: string, name: string } | null> {
    const result = await openCreateLibraryCollectionDialog({ initialKind })
    if (!result)
      return null

    if (result.kind === 'section') {
      const created = await addCustomSectionDirect(result.section)
      return {
        kind: 'section',
        id: created.id,
        name: created.name,
      }
    }

    const created = createPlaylist({
      name: result.name,
      description: result.description,
    })
    if (!created)
      return null
    setView(`playlist:${created.id}`)
    return {
      kind: 'playlist',
      id: created.id,
      name: created.name,
    }
  }

  async function syncReplacedMigrationsFromMcpBridge(): Promise<void> {
    if (!userSettings.value.enableMcpBridge)
      return
    try {
      const payload = await fetchReplacedMigrationsFromMcpBridge()
      if (!payload || payload.migrations.length === 0)
        return

      const pairs = parseLedgerMigrationPairs(payload)
      if (pairs.length === 0)
        return

      const summary = await migrateLocalDataForReplacedFiles(pairs, { existingVideos: videos.value })
      const preservedMap = loadPreservedMtimeMap()
      const hasMtimeUpdate = videos.value.some((v) => {
        const preserved = preservedMap[v.fid]
        return Boolean(preserved && preserved > 0 && v.mtime !== preserved)
      })
      if (!hasMtimeUpdate && summary.preservedMtimeCount === 0 && summary.migratedLocalKeysCount === 0 && summary.migratedCoversCount === 0)
        return

      videos.value = applyPreservedMtimes(videos.value, preservedMap)
        .sort((a, b) => b.mtime - a.mtime)

      const snap = await loadVideoIndexSnapshot()
      if (snap) {
        await saveVideoIndexSnapshot({
          ...snap,
          items: applyPreservedMtimes(snap.items, preservedMap).sort((a, b) => b.mtime - a.mtime),
        })
      }

      if (summary.migratedLocalKeysCount > 0 && typeof localStorage !== 'undefined') {
        try {
          const rawAv = localStorage.getItem(MANUAL_AV_BINDINGS_STORAGE_KEY)
          if (rawAv)
            manualAvBindings.value = sanitizeManualAvBindings(JSON.parse(rawAv))
          const rawActors = localStorage.getItem(MANUAL_ENTRY_ACTORS_STORAGE_KEY)
          if (rawActors)
            manualEntryActorsMap.value = sanitizeManualEntryActorsMap(JSON.parse(rawActors))
          const rawPl = localStorage.getItem(MEDIA_PLAYLISTS_STORAGE_KEY)
          if (rawPl)
            playlists.value = sanitizeMediaPlaylists(JSON.parse(rawPl))
          const rawCol = localStorage.getItem(MANUAL_COLLECTIONS_STORAGE_KEY)
          if (rawCol)
            manualCollections.value = sanitizeManualCollections(JSON.parse(rawCol))
          const rawWh = localStorage.getItem(WATCH_HISTORY_STORAGE_KEY)
          if (rawWh)
            watchHistory.value = sanitizeWatchHistory(JSON.parse(rawWh))
        }
        catch {
          // 忽略本地状态刷新异常
        }
      }

      await rebuildEntriesAsync()
    }
    catch {
      // 本地桥接不可达或解析失败时静默跳过
    }
  }

  watch(() => mcpBridgeLiveState.value.status, (status) => {
    if (status === 'online' && initialized.value)
      void syncReplacedMigrationsFromMcpBridge()
  })

  watch(initialized, (ready) => {
    if (ready && userSettings.value.enableMcpBridge)
      void syncReplacedMigrationsFromMcpBridge()
  })

  return {
    initialized,
    initializing,
    indexing,
    indexProgress,
    indexError,
    lastIndexedAt,
    videos,
    markerDocs,
    entries,
    actorWorks,
    metaMap,
    libraryIndex,
    upsertActorWorks,
    filter,
    aspectMode,
    density,
    wallPage,
    wallPageSize,
    wallTotalPages,
    setWallPage,
    setWallPageSize,
    hideAdVideos,
    dedupePreferNewest,
    adMaxDurationSec,
    adMaxSizeMB,
    adMatchMode,
    adFilterOptions,
    adEntryCount,
    totalVisibleEntryCount,
    visibleEntryCount,
    cinemaCount,
    sectionCounts,
    commitAdThresholds,
    hiddenActorKeys,
    hiddenActorKeySet,
    favoriteActorKeys,
    favoriteActorKeySet,
    actorNotes,
    mediaNotes,
    getActorNote,
    setActorNote,
    getMediaNote,
    setMediaNote,
    syncMediaNoteFromDrive,
    scrollTop,
    tagRailOpen,
    wallSelectionMode,
    actorAvatars,
    customCoverKeys,
    customCoverVersions,
    customAvatarUrls,
    imagePickerTarget,
    playerOverlayPickCode,
    playerOverlayStartTime,
    playerOverlayMarkersOnly,
    scrapingKeys,
    scrapingCount,
    missedScrapeCount,
    bgScrapeState,
    bgScrapeReason,
    bgScrapeProcessed,
    bgScrapePendingCount,
    duplicateGroups,
    duplicateAnalyzing,
    duplicateAnalyzedAt,
    duplicateStale,
    filteredEntries,
    scrapedCount,
    starredCount,
    markedCount,
    ltxCount,
    uncensoredCount,
    init,
    syncIndex,
    indexRootFolders,
    enableCinemaLibrary,
    customSections,
    configureIndexRootFolders,
    configureCategoryFolders,
    addCustomSectionDirect,
    createCustomSection,
    createCustomSectionOrPlaylist,
    editCustomSection,
    deleteCustomSection,
    scheduleOfflineIncrementalSync,
    refreshLocalContext,
    reloadFromCache,
    runDuplicateAnalysis,
    enqueueScrape,
    cancelScrape,
    enrichCinemaMeta,
    rescrape,
    manualAvBindings,
    getManualAvBinding,
    resetManualMatch,
    manualMultiPartMap,
    manualNotMultiPartKeys,
    setManualMultiPart: (mediaKey: string, fids: string[]) => {
      const normalizedKey = mediaKey.trim()
      if (!normalizedKey)
        return
      const next: ManualMultiPartMap = { ...manualMultiPartMap.value }
      const uniqueFids = Array.from(new Set(fids.map(f => f.trim()).filter(Boolean)))
      if (uniqueFids.length < 2)
        delete next[normalizedKey]
      else
        next[normalizedKey] = uniqueFids
      manualMultiPartMap.value = sanitizeManualMultiPartMap(next)
      if (manualNotMultiPartKeys.value.includes(normalizedKey)) {
        manualNotMultiPartKeys.value = manualNotMultiPartKeys.value.filter(k => k !== normalizedKey)
      }
      duplicateStale.value = true
      if (uniqueFids.length >= 2 && duplicateGroups.value.length > 0) {
        const confirmedSet = new Set(uniqueFids)
        duplicateGroups.value = duplicateGroups.value.filter(group =>
          group.kind === 'sha1'
          || !group.files.every(file => confirmedSet.has(file.fid)),
        )
      }
    },
    addFidsToManualMultiPart: (mediaKey: string, fids: string[]) => {
      const normalizedKey = mediaKey.trim()
      if (!normalizedKey)
        return
      const existing = manualMultiPartMap.value[normalizedKey] ?? []
      const merged = Array.from(new Set([...existing, ...fids.map(f => f.trim()).filter(Boolean)]))
      if (merged.length < 2)
        return
      manualMultiPartMap.value = sanitizeManualMultiPartMap({
        ...manualMultiPartMap.value,
        [normalizedKey]: merged,
      })
      if (manualNotMultiPartKeys.value.includes(normalizedKey)) {
        manualNotMultiPartKeys.value = manualNotMultiPartKeys.value.filter(k => k !== normalizedKey)
      }
      duplicateStale.value = true
      if (duplicateGroups.value.length > 0) {
        const confirmedSet = new Set(merged)
        duplicateGroups.value = duplicateGroups.value.filter(group =>
          group.kind === 'sha1'
          || !group.files.every(file => confirmedSet.has(file.fid)),
        )
      }
    },
    clearManualMultiPart: (mediaKey: string) => {
      const normalizedKey = mediaKey.trim()
      if (!normalizedKey || !manualMultiPartMap.value[normalizedKey])
        return
      const next: ManualMultiPartMap = { ...manualMultiPartMap.value }
      delete next[normalizedKey]
      manualMultiPartMap.value = next
      duplicateStale.value = true
    },
    markAsSuspectedDuplicate: (mediaKey: string, options?: { forceOverrideAuto?: boolean }) => {
      const normalizedKey = mediaKey.trim()
      if (!normalizedKey)
        return
      if (manualMultiPartMap.value[normalizedKey]) {
        const next: ManualMultiPartMap = { ...manualMultiPartMap.value }
        delete next[normalizedKey]
        manualMultiPartMap.value = next
      }
      if (options?.forceOverrideAuto && !manualNotMultiPartKeys.value.includes(normalizedKey)) {
        manualNotMultiPartKeys.value = sanitizeManualNotMultiPartKeys([
          ...manualNotMultiPartKeys.value,
          normalizedKey,
        ])
      }
      duplicateStale.value = true
    },
    getEntryManualActors: (mediaKey: string) => {
      return manualEntryActorsMap.value[mediaKey.trim()] ?? []
    },
    addEntryActors: (mediaKey: string, names: string[]) => {
      const { nextMap, added } = addManualEntryActors(manualEntryActorsMap.value, mediaKey, names)
      if (added.length === 0)
        return []
      manualEntryActorsMap.value = nextMap
      rebuildEntries({ preserveDuplicates: true })
      void actorAndNotes.matchSpecificActorAvatars(added)
      return added
    },
    removeEntryManualActor: (mediaKey: string, actorName: string) => {
      const { nextMap, removed } = removeManualEntryActor(manualEntryActorsMap.value, mediaKey, actorName)
      if (!removed)
        return false
      manualEntryActorsMap.value = nextMap
      rebuildEntries({ preserveDuplicates: true })
      return true
    },
    startBackgroundScrape,
    pauseBackgroundScrape,
    resumeBackgroundScrape,
    stopBackgroundScrape,
    retryMissedScrapes,
    applyFileStar,
    applyFilesStar,
    applyFileLabels,
    applyFilesLabels,
    applyFileRename,
    applyFileMove,
    applyMovedFiles,
    applyFileDelete,
    applyFilesDelete,
    isActorHidden,
    hideActor,
    unhideActor,
    isActorFavorite,
    toggleFavoriteActor,
    selectActor,
    setActorFilter,
    breadcrumbOrigin,
    setBreadcrumbOrigin,
    selectGenre,
    selectGenreGlobal,
    selectPublisher,
    selectDriveLabel,
    selectDriveLabelGlobal,
    selectAutoTag,
    selectUncensoredKind,
    setTagRailOpen,
    toggleTagRail,
    setWallSelectionMode,
    toggleWallSelectionMode,
    setView,
    resetSubFilters,
    resetFilters,
    getEntry,
    resolveActorStorageKey,
    getActorAvatarCandidates,
    getActorAvatarUrl,
    proxyFailedActorAvatar,
    setActorAvatarFallback,
    openCoverPicker,
    openAvatarPicker,
    closeImagePicker,
    openPlayerOverlay,
    closePlayerOverlay,
    watchHistory,
    historyCount,
    getEntryWatchHistory,
    removeEntriesFromWatchHistory,
    clearWatchHistory,
    customCollections,
    manualCollections,
    ungroupedCollectionCids,
    playlists,
    playlistMembership,
    playlistCounts,
    playlistPickerOpen,
    playlistPickerEntries,
    playlistFormTarget,
    getEntryPlaylists,
    getPlaylistEntries,
    getSectionEntries,
    openAddToPlaylistDialog,
    closeAddToPlaylistDialog,
    openCreatePlaylistDialog,
    openEditPlaylistDialog,
    closePlaylistFormDialog,
    createPlaylist,
    updatePlaylist,
    togglePlaylistPinned,
    deletePlaylist,
    clearPlaylistItems,
    addEntriesToPlaylist,
    removeEntriesFromPlaylist,
    applyPlaylistSelection,
    saveCollectionMeta,
    isCollectionUngrouped,
    setCollectionUngrouped,
    createManualCollection,
    appendToManualCollection,
    updateManualCollectionMeta,
    removeFilesFromManualCollection,
    dissolveManualCollection,
    applyCustomCover,
    resetCustomCover,
    applyCustomAvatar,
    resetCustomAvatar,
    customActorMerges,
    getActorMergeGroup,
    mergeActors,
    unmergeActorAlias,
    dissolveActorMergeGroup,
    ensureActorAvatarsMatched,
    pauseActorAvatarMatch,
    applyMarkerDoc,
    nonJunkDialogOpen,
    nonJunkFiles,
    nonJunkFolders,
    nonJunkFidSet,
    directNonJunkCidSet,
    effectiveNonJunkCidSet,
    isNonJunkFile,
    isNonJunkFolder,
    isDirectNonJunkFolder,
    markFilesAsNonJunk,
    unmarkFilesAsNonJunk,
    clearAllNonJunkFiles,
    markFoldersAsNonJunk,
    unmarkFoldersAsNonJunk,
    clearAllNonJunkFolders,
    pickNonJunkFolders,
    openNonJunkWhitelistDialog,
    closeNonJunkWhitelistDialog,
    folderLabels,
    folderRules,
    syncFolderLabels: async () => {
      const res = await syncDriveFolderLabels()
      rawFolderLabels.value = res.folderLabels
      if (videos.value.length > 0)
        rebuildEntries({ preserveDuplicates: true })
      return res
    },
    saveFolderRule: async (cid: string, rule: FolderMetaRule | null) => {
      const res = await writeFolderRuleToDrive(cid, rule)
      rawFolderRules.value = readStoredFolderRules()
      if (videos.value.length > 0)
        rebuildEntries()
      return res
    },
    refreshFolderRule: async (cid: string) => {
      const res = await readFolderRuleFromDrive(cid)
      rawFolderRules.value = readStoredFolderRules()
      if (videos.value.length > 0)
        rebuildEntries()
      return res
    },
    reloadFolderMetaFromStorage: () => {
      rawFolderLabels.value = readStoredFolderLabels()
      rawFolderRules.value = readStoredFolderRules()
      if (videos.value.length > 0)
        rebuildEntries({ preserveDuplicates: true })
    },
    videoMetaMap,
    dedupeProtectedFids,
    dedupeFolderPolicyByCid,
    updateVideoMeta: async (fid: string, patch: Partial<VideoMetaRecord>) => {
      const res = await pushVideoMetaToFileDesc(fid, patch)
      videoMetaMap.value = readStoredVideoMetaMap()
      return res
    },
    refreshVideoMeta: async (fid: string) => {
      const meta = await pullVideoMetaFromFileDesc(fid)
      videoMetaMap.value = readStoredVideoMetaMap()
      return meta
    },
    reloadVideoMetaFromStorage: () => {
      videoMetaMap.value = readStoredVideoMetaMap()
    },
  }
})
