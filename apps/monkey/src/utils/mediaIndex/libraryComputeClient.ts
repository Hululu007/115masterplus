import type { DuplicateGroup } from './deduplicator'
import type { AggregateLibraryOptions } from './entryAggregator'
import type {
  LibraryComputeRequest,
  LibraryComputeResponse,
  SerializableAggregateOptions,
} from './libraryCompute.protocol'
import type { ManualMultiPartMap } from './multiPartStore'
import type {
  CollectionCustomMeta,
  IndexedVideo,
  LibraryEntry,
  ManualCollection,
  UnifiedMediaMeta,
} from './types'
import type { MarkerDoc } from '@/utils/markers/types'
import { toRaw } from 'vue'
import { analyzeDuplicateGroupsAsync } from './deduplicator'
import { aggregateLibraryEntries } from './entryAggregator'
import LibraryComputeWorker from './libraryCompute.worker?worker&inline'

const WORKER_MIN_VIDEOS = 300
const WORKER_START_TIMEOUT_MS = 1_500
const WORKER_TASK_TIMEOUT_MS = 30_000

let workerPromise: Promise<Worker | null> | null = null
let activeWorker: Worker | null = null
let nextRequestId = 1

function isWorkerSupported(): boolean {
  if (import.meta.env.DEV || import.meta.env.MODE === 'test')
    return false
  return typeof Worker !== 'undefined'
}

function sendWorkerRequest(
  worker: Worker,
  request: LibraryComputeRequest,
  options: { signal?: AbortSignal, timeoutMs?: number } = {},
): Promise<LibraryComputeResponse> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof globalThis.setTimeout> | undefined

    function cleanup() {
      worker.removeEventListener('message', handleMessage)
      worker.removeEventListener('error', handleError)
      worker.removeEventListener('messageerror', handleMessageError)
      options.signal?.removeEventListener('abort', handleAbort)
      if (timer !== undefined)
        globalThis.clearTimeout(timer)
    }

    function fail(cause: unknown) {
      cleanup()
      reject(cause)
    }

    function handleMessage(event: MessageEvent<LibraryComputeResponse>) {
      if (event.data.id !== request.id)
        return
      cleanup()
      if (event.data.type === 'error') {
        reject(new Error(event.data.message))
        return
      }
      resolve(event.data)
    }

    function handleError(event: ErrorEvent) {
      fail(event.error ?? new Error(event.message || 'LibraryCompute Worker 异常'))
    }

    function handleMessageError() {
      fail(new Error('LibraryCompute Worker 消息无法解析'))
    }

    function handleAbort() {
      fail(options.signal?.reason ?? new DOMException('计算已取消', 'AbortError'))
    }

    if (options.signal?.aborted) {
      handleAbort()
      return
    }

    worker.addEventListener('message', handleMessage)
    worker.addEventListener('error', handleError)
    worker.addEventListener('messageerror', handleMessageError)
    options.signal?.addEventListener('abort', handleAbort, { once: true })

    if (options.timeoutMs !== undefined) {
      timer = globalThis.setTimeout(
        () => fail(new Error('LibraryCompute Worker 响应超时')),
        options.timeoutMs,
      )
    }

    try {
      worker.postMessage(request)
    }
    catch (cause) {
      fail(cause)
    }
  })
}

async function getReadyWorker(signal?: AbortSignal): Promise<Worker | null> {
  if (!isWorkerSupported())
    return null
  if (activeWorker)
    return activeWorker
  if (workerPromise)
    return workerPromise

  workerPromise = (async () => {
    const worker = new LibraryComputeWorker()
    try {
      const response = await sendWorkerRequest(
        worker,
        { id: nextRequestId++, type: 'ping' },
        { signal, timeoutMs: WORKER_START_TIMEOUT_MS },
      )
      if (response.type !== 'ready')
        throw new Error('LibraryCompute Worker 握手失败')
      activeWorker = worker
      return worker
    }
    catch {
      worker.terminate()
      activeWorker = null
      workerPromise = null
      return null
    }
  })()

  return workerPromise
}

function toPlainRecord<T>(record: Readonly<Record<string, T>> | undefined): Record<string, T> | undefined {
  if (!record)
    return undefined
  const raw = toRaw(record)
  if (Object.keys(raw).length === 0)
    return {}
  return JSON.parse(JSON.stringify(raw)) as Record<string, T>
}

function toPlainMarkerDocs(markerDocs: Record<string, MarkerDoc>): Record<string, MarkerDoc> {
  const rawDocs = toRaw(markerDocs)
  const plain: Record<string, MarkerDoc> = {}
  for (const [key, doc] of Object.entries(rawDocs))
    plain[key] = toRaw(doc)
  return plain
}

function collectFolderNames(
  videos: IndexedVideo[],
  lookup?: (cid: string) => string | undefined,
): Record<string, string> | undefined {
  if (!lookup)
    return undefined
  const folderNames: Record<string, string> = {}
  const seen = new Set<string>()
  for (const video of videos) {
    const cid = video.cid?.trim()
    if (!cid || cid === '0' || seen.has(cid))
      continue
    seen.add(cid)
    const name = lookup(cid)
    if (name !== undefined)
      folderNames[cid] = name
  }
  return folderNames
}

function collectFolderPaths(
  videos: IndexedVideo[],
  lookup?: AggregateLibraryOptions['folderPathLookup'],
): Record<string, { name: string, fullPath?: string, ancestorCids?: string[] }> | undefined {
  if (!lookup)
    return undefined
  const folderPaths: Record<string, { name: string, fullPath?: string, ancestorCids?: string[] }> = {}
  const seen = new Set<string>()
  for (const video of videos) {
    const cid = video.cid?.trim()
    if (!cid || cid === '0' || seen.has(cid))
      continue
    seen.add(cid)
    const info = lookup(cid)
    if (info) {
      folderPaths[cid] = {
        name: info.name,
        ...(info.fullPath ? { fullPath: info.fullPath } : {}),
        ...(info.ancestorCids?.length ? { ancestorCids: [...info.ancestorCids] } : {}),
      }
    }
  }
  return folderPaths
}

function serializeAggregateOptions(
  videos: IndexedVideo[],
  options?: AggregateLibraryOptions,
): SerializableAggregateOptions {
  const plainManualCollections = options?.manualCollections?.length
    ? JSON.parse(JSON.stringify(toRaw(options.manualCollections))) as ManualCollection[]
    : undefined

  return {
    ...(options?.excludedRootCids ? { excludedRootCids: Array.from(options.excludedRootCids) } : {}),
    ...(options?.ungroupedCids ? { ungroupedCids: Array.from(options.ungroupedCids) } : {}),
    ...(options?.customCollections ? { customCollections: toPlainRecord<CollectionCustomMeta>(options.customCollections) } : {}),
    ...(options?.manualAvBindings ? { manualAvBindings: toPlainRecord<string>(options.manualAvBindings) } : {}),
    ...(plainManualCollections ? { manualCollections: plainManualCollections } : {}),
    ...(options?.folderNameLookup ? { folderNames: collectFolderNames(videos, options.folderNameLookup) } : {}),
    ...(options?.folderPathLookup ? { folderPaths: collectFolderPaths(videos, options.folderPathLookup) } : {}),
    ...(options?.folderLabels ? { folderLabels: JSON.parse(JSON.stringify(toRaw(options.folderLabels))) } : {}),
    ...(options?.folderRules ? { folderRules: JSON.parse(JSON.stringify(toRaw(options.folderRules))) } : {}),
  }
}

/** 优先在 Inline Web Worker 中聚合影视库条目，小库或 Worker 不可用时自动回退主线程 */
export async function aggregateLibraryEntriesAsync(
  videos: IndexedVideo[],
  metaMap: Map<string, UnifiedMediaMeta>,
  markerDocs: Record<string, MarkerDoc>,
  options?: AggregateLibraryOptions,
  signal?: AbortSignal,
): Promise<LibraryEntry[]> {
  if (signal?.aborted)
    throw signal.reason ?? new DOMException('聚合已取消', 'AbortError')

  if (videos.length >= WORKER_MIN_VIDEOS) {
    const worker = await getReadyWorker(signal)
    if (worker) {
      try {
        const response = await sendWorkerRequest(
          worker,
          {
            id: nextRequestId++,
            type: 'aggregate',
            videos: videos.map(video => toRaw(video)),
            metaEntries: Array.from(metaMap.entries(), ([key, meta]) => [key, toRaw(meta)]),
            markerDocs: toPlainMarkerDocs(markerDocs),
            options: serializeAggregateOptions(videos, options),
          },
          { signal, timeoutMs: WORKER_TASK_TIMEOUT_MS },
        )
        if (response.type === 'aggregate')
          return response.entries
      }
      catch (cause) {
        if (signal?.aborted)
          throw cause
      }
    }
  }

  return aggregateLibraryEntries(videos, metaMap, markerDocs, options)
}

function toPlainManualMultiPartMap(map?: ManualMultiPartMap): ManualMultiPartMap | undefined {
  if (!map)
    return undefined
  const out: ManualMultiPartMap = {}
  for (const [key, fids] of Object.entries(map))
    out[key] = [...fids]
  return out
}

/** 优先在 Inline Web Worker 中分析重复影片，不可用时回退主线程分片分析 */
export async function analyzeDuplicateGroupsInWorker(
  videos: IndexedVideo[],
  entries: LibraryEntry[],
  markerDocs: Record<string, MarkerDoc>,
  options: {
    chunkSize?: number
    signal?: AbortSignal
    manualMultiPartMap?: ManualMultiPartMap
    manualNotMultiPartKeys?: string[]
  } = {},
): Promise<DuplicateGroup[]> {
  const signal = options.signal
  if (signal?.aborted)
    throw signal.reason ?? new DOMException('分析已取消', 'AbortError')

  if (videos.length >= WORKER_MIN_VIDEOS) {
    const worker = await getReadyWorker(signal)
    if (worker) {
      try {
        const plainMultiPartMap = toPlainManualMultiPartMap(options.manualMultiPartMap)
        const plainNotMultiPartKeys = options.manualNotMultiPartKeys?.length
          ? [...options.manualNotMultiPartKeys]
          : undefined
        const response = await sendWorkerRequest(
          worker,
          {
            id: nextRequestId++,
            type: 'duplicates',
            videos: videos.map(video => toRaw(video)),
            entries: entries.map(entry => toRaw(entry)),
            markerDocs: toPlainMarkerDocs(markerDocs),
            ...(plainMultiPartMap ? { manualMultiPartMap: plainMultiPartMap } : {}),
            ...(plainNotMultiPartKeys ? { manualNotMultiPartKeys: plainNotMultiPartKeys } : {}),
          },
          { signal, timeoutMs: WORKER_TASK_TIMEOUT_MS },
        )
        if (response.type === 'duplicates')
          return response.groups
      }
      catch (cause) {
        if (signal?.aborted)
          throw cause
      }
    }
  }

  return analyzeDuplicateGroupsAsync(videos, entries, markerDocs, options)
}
