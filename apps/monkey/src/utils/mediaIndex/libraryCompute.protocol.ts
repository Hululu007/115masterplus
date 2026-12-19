import type { DuplicateGroup } from './deduplicator'
import type { FolderPathLookupEntry } from './entryAggregator'
import type { FolderLabelsMap, FolderRulesMap } from './folderMeta'
import type { ManualMultiPartMap } from './multiPartStore'
import type {
  CollectionCustomMeta,
  IndexedVideo,
  LibraryEntry,
  ManualCollection,
  UnifiedMediaMeta,
} from './types'
import type { MarkerDoc } from '@/utils/markers/types'

export interface SerializableAggregateOptions {
  excludedRootCids?: string[]
  ungroupedCids?: string[]
  customCollections?: Record<string, CollectionCustomMeta>
  manualAvBindings?: Record<string, string>
  manualCollections?: ManualCollection[]
  folderNames?: Record<string, string>
  folderPaths?: Record<string, FolderPathLookupEntry>
  folderLabels?: FolderLabelsMap
  folderRules?: FolderRulesMap
}

export type LibraryComputeRequest
  = | { id: number, type: 'ping' }
    | {
      id: number
      type: 'aggregate'
      videos: IndexedVideo[]
      metaEntries: Array<[string, UnifiedMediaMeta]>
      markerDocs: Record<string, MarkerDoc>
      options: SerializableAggregateOptions
    }
    | {
      id: number
      type: 'duplicates'
      videos: IndexedVideo[]
      entries: LibraryEntry[]
      markerDocs: Record<string, MarkerDoc>
      manualMultiPartMap?: ManualMultiPartMap
      manualNotMultiPartKeys?: string[]
    }

export type LibraryComputeResponse
  = | { id: number, type: 'ready' }
    | { id: number, type: 'aggregate', entries: LibraryEntry[] }
    | { id: number, type: 'duplicates', groups: DuplicateGroup[] }
    | { id: number, type: 'error', message: string }
