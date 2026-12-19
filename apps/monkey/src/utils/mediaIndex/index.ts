export {
  ACTOR_MERGE_GROUPS_STORAGE_KEY,
  mergeActorGroups,
  normalizeActorMergeKey,
  removeActorMergeGroup,
  removeAliasFromActorMergeGroup,
  sanitizeActorMergeGroups,
} from './actorMergeStore'
export type { CustomActorMergeGroup } from './actorMergeStore'
export {
  actorProfileCache,
  fetchActorProfile,
  parseAvBaseActorProfile,
  parseJavBusActorProfile,
  parseMinnanoActorProfile,
} from './actorProfileFetcher'
export type { ActorProfile, FetchActorProfileOptions } from './actorProfileFetcher'
export {
  AUTO_TAG_DEFINITIONS,
  detectEntryAutoTags,
  getAutoTagDefinition,
  getAutoTagLabel,
  groupAutoTagFacets,
} from './autoTags'
export type {
  AutoTagCategory,
  AutoTagDefinition,
  AutoTagFacetCount,
  AutoTagGroup,
  AutoTagId,
} from './autoTags'
export {
  CINEMA_META_SCHEMA_VERSION,
  cinemaCache,
  DEFAULT_TMDB_API_BASE,
  DEFAULT_TMDB_IMAGE_BASE,
  enrichCinemaMetaByExternalId,
  needsCinemaMetaEnrichment,
  normalizeTmdbImageUrl,
  readAllCachedCinemaMeta,
  resolveTmdbApiBase,
  saveCinemaMeta,
  scrapeCinemaMetaDetailed,
  searchTmdbPersonAvatars,
} from './cinemaScraper'
export type { TmdbPersonAvatarCandidate } from './cinemaScraper'
export {
  buildCinemaSearchQueries,
  needsCinemaFolderFallback,
  parseCinemaTitle,
} from './cinemaTitleParser'
export type { ParsedCinemaTitle } from './cinemaTitleParser'
export {
  appendFidsToManualCollection,
  COLLECTION_CUSTOM_META_STORAGE_KEY,
  createManualCollectionRecord,
  dissolveManualCollectionRecord,
  MANUAL_COLLECTIONS_STORAGE_KEY,
  normalizeCollectionTags,
  parseCollectionMediaKey,
  removeFidsFromManualCollection,
  sanitizeCollectionCustomMeta,
  sanitizeManualCollections,
  UNGROUPED_COLLECTION_CIDS_STORAGE_KEY,
  updateManualCollectionRecord,
} from './collectionStore'
export type { CreateManualCollectionInput, ParsedCollectionMediaKey } from './collectionStore'
export {
  analyzeDuplicateGroups,
  analyzeDuplicateGroupsAsync,
  applyDedupeKeepStrategy,
  dedupeEntryDisplayTags,
  detectEntryUncensoredKind,
  detectFileUncensoredKind,
  getUncensoredBadgeMeta,
  hasUniformSha1,
  isExplicitAdDuplicateGroup,
  isLadaFileName,
  isLtxFileName,
  isSameFolderEpisodeGroup,
  isSuspectedMultiPartGroup,
  normalizeDisplayTagKey,
  pruneDuplicateGroupsByFids,
  scoreEntryFilesForDedupe,
  scoreFileForKeep,
  selectSmartRedundantFids,
} from './deduplicator'
export type {
  DedupeKeepOptions,
  DuplicateFileCandidate,
  DuplicateGroup,
  DuplicateKind,
  UncensoredBadgeMeta,
} from './deduplicator'
export {
  decodeFolderRuleFromDesc,
  encodeFolderRuleIntoDesc,
  extractUserNoteFromFolderDesc,
  FOLDER_LABELS_STORAGE_KEY,
  FOLDER_META_END,
  FOLDER_META_START,
  FOLDER_RULES_STORAGE_KEY,
  MAX_FOLDER_DESC_LENGTH,
  resolveEffectiveFolderRule,
  resolveFolderAncestorChain,
  resolveInheritedFolderLabels,
  sanitizeFolderLabelsMap,
  sanitizeFolderMetaRule,
  sanitizeFolderRulesMap,
} from './folderMeta'
export type {
  EffectiveFolderRuleResult,
  FolderCompressPolicy,
  FolderDedupePolicy,
  FolderLabelsMap,
  FolderMetaRule,
  FolderRuleMode,
  FolderRulesMap,
} from './folderMeta'
export {
  readFolderRuleFromDrive,
  readStoredFolderLabels,
  readStoredFolderRules,
  syncDriveFolderLabels,
  writeFolderRuleToDrive,
  writeStoredFolderLabels,
  writeStoredFolderRules,
} from './folderMetaSync'
export {
  AD_DURATION_MAX_SEC,
  AD_DURATION_MIN_SEC,
  AD_IMAGE_SEARCH_KEYWORDS,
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
  isArchiveFile,
  isHardJunkLibraryEntry,
  isHardJunkVideoName,
  JUNK_EXTENSION_GROUPS,
  normalizeAdMatchMode,
  scanDriveEmptyFolders,
  scanDriveFolders,
  scanDriveJunkFiles,
} from './junkScanner'
export type {
  AdVideoCandidate,
  AdVideoDetectOptions,
  AdVideoMatchMode,
  JunkCategory,
  JunkFileItem,
  JunkScannerDriveApi,
} from './junkScanner'
export { aggregateLibraryEntries, buildLibraryIndex } from './libraryAggregator'
export type {
  AggregateLibraryOptions,
  LibraryIndex,
  LibraryQueryOptions,
  YearFacetCount,
} from './libraryAggregator'
export {
  aggregateLibraryEntriesAsync,
  analyzeDuplicateGroupsInWorker,
} from './libraryComputeClient'
export {
  addManualEntryActors,
  applyManualEntryActors,
  MANUAL_ENTRY_ACTORS_STORAGE_KEY,
  removeManualEntryActor,
  sanitizeManualEntryActorsMap,
} from './manualEntryActorsStore'
export type { ManualEntryActorsMap } from './manualEntryActorsStore'
export {
  MANUAL_AV_BINDINGS_STORAGE_KEY,
  normalizeManualAvNumber,
  sanitizeManualAvBindings,
} from './manualMatchStore'
export {
  fetchMediaComments,
  mediaCommentsCache,
  mergeAndSortComments,
  parseDoubanCommentsHtml,
  parseFanzaReviewsHtml,
  parseJavDbReviewsHtml,
  parseJavLibraryCommentsHtml,
  parseMgStageReviewsHtml,
  parseTmdbReviewsJson,
} from './mediaComments'
export type {
  MediaCommentItem,
  MediaCommentsBundle,
  MediaCommentSortBy,
  MediaCommentSource,
  MediaCommentSourceStatus,
} from './mediaComments'
export {
  ACTOR_AVATAR_COMPRESS_OPTIONS,
  collectLocalAvatarCandidates,
  collectLocalCoverCandidates,
  compressCustomAvatar,
  compressCustomCover,
  fetchCandidateBlob,
  MAX_UPLOAD_IMAGE_BYTES,
  probeRemoteAvatarCandidates,
  probeRemoteCoverCandidates,
  searchAvatarCandidatesByKeyword,
  validateUploadImageFile,
} from './mediaPicker'
export type {
  ImageCandidateItem,
} from './mediaPicker'
export {
  isExactConfirmedMultiPartFiles,
  MANUAL_MULTI_PART_STORAGE_KEY,
  MANUAL_NOT_MULTI_PART_STORAGE_KEY,
  sanitizeManualMultiPartMap,
  sanitizeManualNotMultiPartKeys,
  splitMultiPartFiles,
} from './multiPartStore'
export type { ManualMultiPartMap } from './multiPartStore'
export {
  installNativeDeleteCapture,
  NATIVE_DELETE_SYNC_STORAGE_KEY,
  removeFidsFromVideoIndex,
} from './nativeDeleteSync'
export {
  clearNonJunkFiles,
  clearNonJunkFolders,
  createEmptyNonJunkWhitelist,
  mergeNonJunkWhitelists,
  NON_JUNK_WHITELIST_STORAGE_KEY,
  removeNonJunkFiles,
  removeNonJunkFolders,
  replaceNonJunkFolders,
  resolveEffectiveNonJunkCids,
  sanitizeNonJunkWhitelist,
  upsertNonJunkFiles,
  upsertNonJunkFolders,
} from './nonJunkStore'
export type {
  NonJunkFileRecord,
  NonJunkFolderPathHint,
  NonJunkFolderRecord,
  NonJunkWhitelistState,
} from './nonJunkStore'
export {
  addEntriesToMediaPlaylist,
  applyBatchPlaylistSelection,
  buildPlaylistMembershipIndex,
  clearMediaPlaylistItemsRecord,
  createMediaPlaylistRecord,
  deleteMediaPlaylistRecord,
  MAX_PLAYLIST_DESCRIPTION_LENGTH,
  MAX_PLAYLIST_NAME_LENGTH,
  MEDIA_PLAYLISTS_STORAGE_KEY,
  mergeMediaPlaylists,
  parsePlaylistViewId,
  removeEntriesFromMediaPlaylist,
  sanitizeMediaPlaylists,
  toggleMediaPlaylistPinned,
  updateMediaPlaylistRecord,
} from './playlistStore'
export type {
  CreateMediaPlaylistInput,
  PlaylistMembershipIndex,
  PlaylistSelectionChange,
  UpdateMediaPlaylistPatch,
} from './playlistStore'
export {
  COMPANION_OR_JUNK_EXTENSIONS,
  evaluateParentFolderSafety,
  PROTECTED_FOLDER_NAMES,
  safeDeleteFiles,
  VIDEO_EXTENSIONS,
} from './safeDelete'
export type {
  EvaluateParentFolderParams,
  ParentFolderDecision,
  SafeDeleteDriveApi,
  SafeDeleteFileInput,
  SafeDeleteProgress,
  SafeDeleteResult,
} from './safeDelete'
export {
  getCoverCandidates,
  invalidatePosterThumbMemoryCache,
  javInfoToUnifiedMeta,
  loadCachedPosterThumbUrl,
  loadCustomFullCoverUrl,
  loadPosterThumbUrl,
  readAllCachedJavMeta,
  scrapeJavMeta,
  scrapeJavMetaDetailed,
  shouldCropRightHalfForPortrait,
} from './scraperRegistry'
export type { PosterThumbResource, ScrapeResult } from './scraperRegistry'
export type {
  ActorFacetStat,
  CollectionCustomMeta,
  DriveLabelFacetCount,
  FacetCount,
  IndexedVideo,
  IndexedVideoLabel,
  IndexProgress,
  LibraryEntry,
  LibraryFileItem,
  LibraryFilterState,
  LibraryRecentDays,
  LibraryScrapeFilter,
  LibrarySortBy,
  LibraryView,
  ManualCollection,
  ManualCollectionScope,
  MediaActor,
  MediaCoverCandidate,
  MediaKind,
  MediaPlaylist,
  MediaPlaylistItem,
  MediaPreview,
  UncensoredKind,
  UnifiedMediaMeta,
  VideoIndexSnapshot,
} from './types'
export {
  clearAllScrapeMissed,
  clearScrapeMissed,
  clearVideoIndexSnapshot,
  customMediaCache,
  DEFAULT_SCRAPE_MISS_TTL_MS,
  getCustomAvatar,
  getCustomCover,
  isScrapeMissed,
  loadVideoIndexSnapshot,
  markScrapeMissed,
  posterThumbCache,
  readActiveScrapeMissKeys,
  readAllCustomAvatars,
  readAllCustomMediaKeys,
  readCustomCoverKeys,
  removeCustomAvatar,
  removeCustomCover,
  requestPersistentStorage,
  saveCustomAvatar,
  saveCustomCover,
  saveVideoIndexSnapshot,
  SCRAPE_MISS_RULE_VERSION,
  scrapeMissCache,
} from './videoIndexStore'
export type {
  CustomAvatarRecord,
  CustomCoverRecord,
  CustomMediaRecord,
  ScrapeMissEntry,
} from './videoIndexStore'
export {
  decodeVideoMetaFromDesc,
  encodeVideoMetaIntoDesc,
  MAX_VIDEO_DESC_LENGTH,
  pullVideoMetaFromFileDesc,
  pushVideoMetaToFileDesc,
  readStoredVideoMetaMap,
  sanitizeVideoMeta,
  sanitizeVideoMetaMap,
  stripVideoMetaBlock,
  syncVideoMetaFromRawDesc,
  upsertStoredVideoMeta,
  VIDEO_META_END,
  VIDEO_META_START,
  VIDEO_META_STORAGE_KEY,
  VIDEO_META_UPDATED_EVENT,
  writeStoredVideoMetaMap,
} from './videoMeta'
export type {
  VideoMetaMap,
  VideoMetaRecord,
} from './videoMeta'
export {
  buildWatchHistoryIndex,
  formatRelativeWatchTime,
  MAX_WATCH_HISTORY_ITEMS,
  readWatchHistoryFromStorage,
  recordWatchHistoryToStorage,
  removeWatchHistoryRecords,
  sanitizeWatchHistory,
  upsertWatchHistoryRecord,
  WATCH_HISTORY_STORAGE_KEY,
  WATCH_HISTORY_UPDATED_EVENT,
  writeWatchHistoryToStorage,
} from './watchHistoryStore'
export type {
  RecordWatchHistoryInput,
  WatchHistoryIndex,
  WatchHistoryRecord,
} from './watchHistoryStore'
export { syncDriveVideoIndex } from '@/utils/superSearch'
export type { SyncVideoIndexOptions } from '@/utils/superSearch'
