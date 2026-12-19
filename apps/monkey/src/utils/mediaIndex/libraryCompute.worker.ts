/// <reference lib="webworker" />

import type { LibraryComputeRequest, LibraryComputeResponse } from './libraryCompute.protocol'
import { analyzeDuplicateGroups } from './deduplicator'
import { aggregateLibraryEntries } from './entryAggregator'

const scope = globalThis as unknown as DedicatedWorkerGlobalScope

function publish(message: LibraryComputeResponse) {
  scope.postMessage(message)
}

scope.onmessage = (event: MessageEvent<LibraryComputeRequest>) => {
  const payload = event.data

  try {
    if (payload.type === 'ping') {
      publish({ id: payload.id, type: 'ready' })
      return
    }

    if (payload.type === 'aggregate') {
      const folderNames = payload.options.folderNames
      const entries = aggregateLibraryEntries(
        payload.videos,
        new Map(payload.metaEntries),
        payload.markerDocs,
        {
          excludedRootCids: payload.options.excludedRootCids
            ? new Set(payload.options.excludedRootCids)
            : undefined,
          ungroupedCids: payload.options.ungroupedCids
            ? new Set(payload.options.ungroupedCids)
            : undefined,
          customCollections: payload.options.customCollections,
          manualAvBindings: payload.options.manualAvBindings,
          manualCollections: payload.options.manualCollections,
          folderNameLookup: folderNames ? cid => folderNames[cid] : undefined,
          folderPathLookup: payload.options.folderPaths ? cid => payload.options.folderPaths?.[cid] : undefined,
          folderLabels: payload.options.folderLabels,
          folderRules: payload.options.folderRules,
        },
      )
      publish({ id: payload.id, type: 'aggregate', entries })
      return
    }

    if (payload.type === 'duplicates') {
      const groups = analyzeDuplicateGroups(
        payload.videos,
        payload.entries,
        payload.markerDocs,
        {
          manualMultiPartMap: payload.manualMultiPartMap,
          manualNotMultiPartKeys: payload.manualNotMultiPartKeys,
        },
      )
      publish({ id: payload.id, type: 'duplicates', groups })
    }
  }
  catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    publish({ id: payload.id, type: 'error', message })
  }
}
