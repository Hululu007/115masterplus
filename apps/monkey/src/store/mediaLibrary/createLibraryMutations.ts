import type { ShallowRef } from 'vue'
import type { DuplicateGroup, IndexedVideo, IndexedVideoLabel } from '@/utils/mediaIndex'
import { getAvNumber } from '@/utils/getNumber'
import { pruneDuplicateGroupsByFids, saveVideoIndexSnapshot } from '@/utils/mediaIndex'

const PERSIST_DEBOUNCE_MS = 600
export const LIBRARY_STAR_SYNC_STORAGE_KEY = '115Master_library_star_sync_v1'

export interface ApplyFilesStarOptions {
  skipBroadcast?: boolean
  skipPersist?: boolean
  immediatePersist?: boolean
}

/** 跨标签广播文件星标变更，保持独立播放页与影视库标签页同步 */
export function broadcastFilesStarSync(fids: string[], starred: boolean) {
  if (fids.length === 0 || typeof localStorage === 'undefined')
    return
  try {
    localStorage.setItem(
      LIBRARY_STAR_SYNC_STORAGE_KEY,
      JSON.stringify({ fids, starred, at: Date.now() }),
    )
  }
  catch {
    // 忽略 storage 不可用或配额异常
  }
}

export interface LibraryMutationsContext {
  videos: ShallowRef<IndexedVideo[]>
  snapshotMeta: ShallowRef<{
    rootCids: string[]
    lastFullSyncAt: number
    lastSyncAt: number
  }>
  duplicateGroups: ShallowRef<DuplicateGroup[]>
  duplicateAnalyzedAt: ShallowRef<number>
  duplicateStale: ShallowRef<boolean>
  duplicateAnalyzing: ShallowRef<boolean>
  rebuildEntries: (options?: { preserveDuplicates?: boolean }) => void
  logger: { warn: (...args: unknown[]) => void }
}

/** 让出一帧渲染时间，避免索引重建阻塞按钮点击与弹窗关闭动画 */
function yieldToMainThread(): Promise<void> {
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function')
    return Promise.resolve()
  return new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => {
      setTimeout(resolve, 0)
    })
  })
}

export function createLibraryMutations(ctx: LibraryMutationsContext) {
  let persistTimer: ReturnType<typeof setTimeout> | null = null
  let idleHandle: number | null = null
  let persistDirty = false
  let pagehideBound = false

  async function persistVideosSnapshot() {
    persistDirty = false
    if (persistTimer) {
      clearTimeout(persistTimer)
      persistTimer = null
    }
    if (idleHandle !== null && typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
      window.cancelIdleCallback(idleHandle)
      idleHandle = null
    }
    if (ctx.videos.value.length === 0 && ctx.snapshotMeta.value.lastFullSyncAt === 0)
      return
    try {
      await saveVideoIndexSnapshot({
        schemaVersion: 1,
        rootCids: ctx.snapshotMeta.value.rootCids,
        lastFullSyncAt: ctx.snapshotMeta.value.lastFullSyncAt || Date.now(),
        lastSyncAt: ctx.snapshotMeta.value.lastSyncAt || Date.now(),
        items: ctx.videos.value,
      })
    }
    catch (error) {
      ctx.logger.warn('回写视频索引快照失败', error)
    }
  }

  function ensurePagehideFlush() {
    if (pagehideBound || typeof window === 'undefined')
      return
    pagehideBound = true
    window.addEventListener('pagehide', () => {
      if (persistDirty)
        void persistVideosSnapshot()
    })
  }

  /** 防抖并在浏览器空闲期合并写入 IndexedDB，避免连续操作重复序列化全量索引 */
  function schedulePersistVideosSnapshot() {
    ensurePagehideFlush()
    persistDirty = true
    if (persistTimer) {
      clearTimeout(persistTimer)
      persistTimer = null
    }
    if (idleHandle !== null && typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
      window.cancelIdleCallback(idleHandle)
      idleHandle = null
    }
    persistTimer = setTimeout(() => {
      persistTimer = null
      if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        idleHandle = window.requestIdleCallback(() => {
          idleHandle = null
          void persistVideosSnapshot()
        }, { timeout: 1500 })
      }
      else {
        void persistVideosSnapshot()
      }
    }, PERSIST_DEBOUNCE_MS)
  }

  async function applyFilesStar(fids: string[], starred: boolean, options?: ApplyFilesStarOptions) {
    if (fids.length === 0)
      return
    const fidSet = new Set(fids)
    let changed = false
    const next = ctx.videos.value.map((video) => {
      if (!fidSet.has(video.fid))
        return video
      if (Boolean(video.starred) === starred)
        return video
      changed = true
      if (starred)
        return { ...video, starred: true }
      const { starred: _removed, ...rest } = video
      return rest
    })
    if (!changed)
      return
    ctx.videos.value = next
    await yieldToMainThread()
    ctx.rebuildEntries({ preserveDuplicates: true })
    if (!options?.skipPersist) {
      if (options?.immediatePersist)
        await persistVideosSnapshot()
      else
        schedulePersistVideosSnapshot()
    }
    if (!options?.skipBroadcast)
      broadcastFilesStarSync(fids, starred)
  }

  async function applyFileStar(fid: string, starred: boolean, options?: ApplyFilesStarOptions) {
    await applyFilesStar([fid], starred, options)
  }

  async function applyFilesLabels(updates: Array<{ fid: string, labels: IndexedVideoLabel[] }>) {
    if (updates.length === 0)
      return
    const updateMap = new Map(updates.map(item => [item.fid, item.labels]))
    let changed = false
    const next = ctx.videos.value.map((video) => {
      const labels = updateMap.get(video.fid)
      if (!labels)
        return video
      changed = true
      if (labels.length > 0)
        return { ...video, labels }
      const { labels: _removed, ...rest } = video
      return rest
    })
    if (!changed)
      return
    ctx.videos.value = next
    await yieldToMainThread()
    ctx.rebuildEntries({ preserveDuplicates: true })
    schedulePersistVideosSnapshot()
  }

  async function applyFileLabels(fid: string, labels: IndexedVideoLabel[]) {
    await applyFilesLabels([{ fid, labels }])
  }

  async function applyFileRename(fid: string, nextName: string) {
    let changed = false
    const next = ctx.videos.value.map((video) => {
      if (video.fid !== fid)
        return video
      changed = true
      return {
        ...video,
        name: nextName,
        avNumber: getAvNumber(nextName) || null,
      }
    })
    if (!changed)
      return
    ctx.videos.value = next
    await yieldToMainThread()
    ctx.rebuildEntries()
    schedulePersistVideosSnapshot()
  }

  async function applyFileMove(fid: string, nextCid: string) {
    await applyMovedFiles([{ fid, targetCid: nextCid }])
  }

  async function applyMovedFiles(moves: Array<{ fid: string, targetCid: string }>) {
    if (moves.length === 0)
      return
    const moveMap = new Map(moves.map(item => [item.fid, item.targetCid]))
    let changed = false
    const next = ctx.videos.value.map((video) => {
      const targetCid = moveMap.get(video.fid)
      if (!targetCid || video.cid === targetCid)
        return video
      changed = true
      return { ...video, cid: targetCid }
    })
    if (!changed)
      return
    ctx.videos.value = next
    await yieldToMainThread()
    ctx.rebuildEntries()
    schedulePersistVideosSnapshot()
  }

  async function applyFilesDelete(fids: string[]) {
    if (fids.length === 0)
      return
    const fidSet = new Set(fids)
    const next = ctx.videos.value.filter(video => !fidSet.has(video.fid))
    if (next.length === ctx.videos.value.length)
      return
    const canPruneInPlace = ctx.duplicateAnalyzedAt.value > 0
      && !ctx.duplicateStale.value
      && !ctx.duplicateAnalyzing.value
    ctx.videos.value = next
    await yieldToMainThread()
    ctx.rebuildEntries({ preserveDuplicates: canPruneInPlace })
    ctx.duplicateGroups.value = pruneDuplicateGroupsByFids(ctx.duplicateGroups.value, fidSet)
    schedulePersistVideosSnapshot()
  }

  async function applyFileDelete(fid: string) {
    await applyFilesDelete([fid])
  }

  return {
    persistVideosSnapshot,
    applyFileStar,
    applyFilesStar,
    applyFileLabels,
    applyFilesLabels,
    applyFileRename,
    applyFileMove,
    applyMovedFiles,
    applyFilesDelete,
    applyFileDelete,
  }
}
