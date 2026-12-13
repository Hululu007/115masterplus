import type { Actor } from '@/utils/jav/jav'
import type { MediaKind, UnifiedMediaMeta } from '@/utils/mediaIndex'
import { useAsyncState } from '@vueuse/core'
import { computed, ref, watch } from 'vue'
import { actressFaceDB } from '@/utils/actressFaceDB'
import { javCache } from '@/utils/cache/javCache'
import { normalizeAvNumber } from '@/utils/jav/avNumber'
import { appLogger } from '@/utils/logger'
import {
  cinemaCache,
  javInfoToUnifiedMeta,
  parseCinemaTitle,
  readAllCachedJavMeta,
} from '@/utils/mediaIndex'
import { normalizeActorName } from './actorFaces'

export interface LibraryMetaLoadOptions {
  meta?: UnifiedMediaMeta | null
  avNumber?: string
  mediaKey?: string
  kind?: MediaKind
  fileName?: string
  parentFolderName?: string
}

const logger = appLogger.sub('DataMovieInfo')

/** 按演员名读取文件列表共用的 gfriends 头像库（复用本地缓存）。 */
async function loadGfriendsActorFaces(actorNames: string[]): Promise<Actor[]> {
  logger.info('开始读取文件列表演员头像', actorNames.length)

  try {
    await actressFaceDB.init()
    const actors: Actor[] = (await Promise.all(actorNames.map(async (name) => {
      const actress = await actressFaceDB.findActress(name, 'name')
      return actress
        ? { name, face: actress.url }
        : null
    }))).flatMap(actor => actor ? [actor] : [])

    logger.info('文件列表演员头像读取完成', actors.length)
    return actors
  }
  catch (error) {
    logger.warn('文件列表演员头像读取失败', error)
    return []
  }
}

/** 仅从影视库详情数据或本地缓存解析影片元数据，绝不发起外部页面抓取请求。 */
async function resolveLocalMeta(opts?: LibraryMetaLoadOptions): Promise<UnifiedMediaMeta | null> {
  if (!opts)
    return null

  // 1. 优先直接使用影视库详情页已有的完整元数据
  if (opts.meta)
    return opts.meta

  // 2. 按番号查询本地 javCache（先查 Fusion 融合键，再兜底扫描本地缓存）
  if (opts.avNumber) {
    const upper = opts.avNumber.trim().toUpperCase()
    if (upper) {
      try {
        const cached = await javCache.get(`Fusion:${upper}`)
        if (cached?.value) {
          return javInfoToUnifiedMeta(upper, cached.value, cached.updatedAt || Date.now())
        }
      }
      catch (error) {
        logger.warn('读取 Fusion 本地缓存失败', upper, error)
      }

      try {
        const normalized = normalizeAvNumber(upper)
        const all = await readAllCachedJavMeta()
        const hit = all.get(`jav:${normalized}`)
        if (hit)
          return hit
      }
      catch (error) {
        logger.warn('读取全部本地番号缓存失败', upper, error)
      }
    }
  }

  /** 3. 院线影视按 mediaKey 或文件名解析键查询本地 cinemaCache */
  const parsed = opts.fileName
    ? parseCinemaTitle(opts.fileName, opts.parentFolderName)
    : null
  const parsedMediaKey = parsed
    ? (parsed.year ? `${parsed.mediaType}:${parsed.normalizedKey}:${parsed.year}` : `${parsed.mediaType}:${parsed.normalizedKey}`)
    : ''
  const mediaKey = opts.mediaKey || parsedMediaKey
  if (mediaKey) {
    try {
      const cached = await cinemaCache.get(mediaKey)
      if (cached?.value)
        return cached.value
    }
    catch (error) {
      logger.warn('读取本地院线影视缓存失败', mediaKey, error)
    }
  }

  return null
}

export function useDataMovieInfo() {
  const gfriendsActorFaces = ref<Actor[]>([])
  let currentKey = ''
  let dataVersion = 0
  let gfriendsActorFaceLoadKey = ''
  let completedGfriendsActorFaceLoadKey = ''
  let gfriendsActorFaceLoad: Promise<void> | null = null

  const libraryMetaState = useAsyncState(resolveLocalMeta, null, {
    immediate: false,
  })

  const metaActorNames = computed(() =>
    Array.from(new Set(
      (libraryMetaState.state.value?.actors ?? [])
        .map(actor => actor.name.trim())
        .filter(Boolean),
    )),
  )

  const preloadGfriendsActorFaces = (): Promise<void> => {
    const actorNames = metaActorNames.value
    if (!currentKey || actorNames.length === 0)
      return Promise.resolve()

    const requestKey = `${currentKey}\u0000${actorNames.slice().sort().join('\u0000')}`
    if (completedGfriendsActorFaceLoadKey === requestKey)
      return Promise.resolve()
    if (gfriendsActorFaceLoad && gfriendsActorFaceLoadKey === requestKey)
      return gfriendsActorFaceLoad

    const loadVersion = dataVersion
    gfriendsActorFaceLoadKey = requestKey
    gfriendsActorFaceLoad = loadGfriendsActorFaces(actorNames)
      .then((actors) => {
        if (loadVersion !== dataVersion || gfriendsActorFaceLoadKey !== requestKey)
          return
        gfriendsActorFaces.value = actors
        completedGfriendsActorFaceLoadKey = requestKey
      })
      .catch((error) => {
        logger.warn('文件列表演员头像预加载失败', currentKey, error)
      })
      .finally(() => {
        if (gfriendsActorFaceLoadKey === requestKey)
          gfriendsActorFaceLoad = null
      })
    return gfriendsActorFaceLoad
  }

  watch(metaActorNames, () => {
    void preloadGfriendsActorFaces()
  })

  const clear = () => {
    dataVersion += 1
    currentKey = ''
    gfriendsActorFaces.value = []
    gfriendsActorFaceLoadKey = ''
    completedGfriendsActorFaceLoadKey = ''
    gfriendsActorFaceLoad = null
    libraryMetaState.state.value = null
    libraryMetaState.error.value = undefined
  }

  const loadLibraryMeta = (opts: LibraryMetaLoadOptions) => {
    clear()
    currentKey = opts.meta?.mediaKey || opts.mediaKey || opts.avNumber?.trim().toUpperCase() || opts.fileName || ''
    logger.info('开始读取播放器本地影片详情', currentKey)
    void libraryMetaState.execute(0, opts)
  }

  return {
    libraryMetaState,
    gfriendsActorFaces,
    clear,
    loadLibraryMeta,
  }
}

export { normalizeActorName }
