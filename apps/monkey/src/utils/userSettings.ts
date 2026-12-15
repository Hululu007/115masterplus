import type { ShallowRef } from 'vue'
import type { ThemeMode } from './theme'
import type { AppLocale, LocaleSetting } from '@/i18n/types'
import { GM_getValue, GM_setValue } from '$'
import { effectScope, shallowRef, watch } from 'vue'
import { appLogger } from './logger'

export type { AppLocale, LocaleSetting }

/** 原生 115 目录跳转目标版本 */
export type NativeFolderTarget = 'new' | 'legacy'

/** 播放器打开方式（当前窗口浮窗 / 新页面） */
export type PlayerOpenMode = 'overlay' | 'newTab'

/** 播放器锐化引擎模式（自动优先 CAS / 仅 SVG） */
export type SharpnessEngineSetting = 'auto' | 'svg'

/** 索引与刮削目录归属分类 */
export type IndexRootCategory = 'jav' | 'cinema'

/** 自建侧边栏目专属刮削模式 */
export type CustomScrapeMode = 'jav' | 'cinema' | 'folder_collection' | 'none'

/** 索引与刮削根目录项 */
export interface IndexRootFolder {
  cid: string
  name: string
  path: string
  category?: IndexRootCategory
}

/** 用户自建侧边栏目 */
export interface CustomLibrarySection {
  id: string
  name: string
  folders: IndexRootFolder[]
  scrapeMode: CustomScrapeMode
  createdAt: number
}

/** 索引扫描目标（带优先级与栏目归属） */
export interface RootScanTarget {
  cid: string
  category: IndexRootCategory
  sectionId?: string
  customScrapeMode?: CustomScrapeMode
  priority: number
}

/** 用户设置接口 */
export interface Settings {
  /** 启动文件列表预览 */
  enableFilelistPreview: boolean
  /** 文件列表每个视频的预览截图张数 */
  filelistPreviewCount: number
  /** 显示番号资料 */
  enableAvInfo: boolean
  /** 官方页面的番号资料使用紧凑样式 */
  compactAvInfo: boolean
  /** 显示演员头像 */
  enableActressFaces: boolean
  /** 播放器打开方式（浮窗播放 / 新页面播放） */
  playerOpenMode: PlayerOpenMode
  /** 显示播放页影片详情 */
  enablePlayerMovieInfo: boolean
  /** 将播放打点同步到 115 原生文件备注 */
  syncMarkersToFileDesc: boolean
  /** 启用 FANZA / DMM 官方源（需日本 IP） */
  enableFanzaSource: boolean
  /** 原生 115 目录跳转目标（新版 / 旧版） */
  nativeFolderTarget: NativeFolderTarget
  /** 指定索引与刮削根目录（空数组表示全盘） */
  indexRootFolders: IndexRootFolder[]
  /** 是否在侧边栏启用「院线影视」栏目（默认开启） */
  enableCinemaLibrary: boolean
  /** 用户自建侧边栏目列表 */
  customSections: CustomLibrarySection[]
  /** TMDB API Key（可选，支持 v3 Key 或 v4 Bearer Token；留空默认走内置免 Key 加速代理并支持豆瓣兜底） */
  tmdbApiKey: string
  /** TMDB API 自定义反代地址（可选，如 https://tmdb-proxy.example.com；留空默认使用内置 Cloudflare 加速反代） */
  tmdbProxyUrl: string
  /** 主题模式：跟随系统 / 浅色 / 深色 */
  theme: ThemeMode
  /** 界面语言：跟随系统 / 简体中文 / 繁體中文 / English / 日本語 */
  language: LocaleSetting
  /** 播放器画面锐化强度（0–100，默认 0 关闭） */
  playerSharpness: number
  /** 播放器锐化引擎（auto=WebGL CAS 优先并自动回退 SVG / svg=仅 SVG） */
  playerSharpnessEngine: SharpnessEngineSetting
  /** 是否启用本地 MCP 桥接（自动向本机 mcp-115 同步登录态与刮削索引） */
  enableMcpBridge: boolean
  /** 本地 MCP 桥接端口（默认 26315） */
  mcpBridgePort: number
}

export type UserSettingKey = keyof Settings

/** 默认设置 */
const DEFAULT_SETTINGS: Settings = {
  enableFilelistPreview: true,
  filelistPreviewCount: 6,
  enableAvInfo: true,
  compactAvInfo: false,
  enableActressFaces: true,
  playerOpenMode: 'overlay',
  enablePlayerMovieInfo: true,
  syncMarkersToFileDesc: true,
  enableFanzaSource: false,
  nativeFolderTarget: 'new',
  indexRootFolders: [],
  enableCinemaLibrary: true,
  customSections: [],
  tmdbApiKey: '',
  tmdbProxyUrl: '',
  theme: 'system',
  language: 'auto',
  playerSharpness: 0,
  playerSharpnessEngine: 'auto',
  enableMcpBridge: false,
  mcpBridgePort: 26315,
}

/** 监听任务接口 */
interface WatchTask<K extends keyof Settings> {
  key: K
  callback: (oldValue: Settings[K], newValue: Settings[K]) => void
}

/** 任意监听任务 */
type AnyWatchTask = WatchTask<keyof Settings>

/**
 * 用户设置
 */
export class UserSettings {
  value: Settings
  private readonly logger = appLogger.sub('UserSettings')
  private watchTasks: AnyWatchTask[] = []
  constructor() {
    this.value = this.create()
  }

  /** 监听设置 */
  watch<K extends keyof Settings>(
    key: K,
    callback: (oldValue: Settings[K], newValue: Settings[K]) => void,
  ) {
    const watchTask = {
      key,
      callback,
    }
    this.watchTasks.push(watchTask as unknown as AnyWatchTask)

    /** 返回取消监听的函数 */
    return () => {
      const index = this.watchTasks.indexOf(watchTask as unknown as AnyWatchTask)
      if (index > -1) {
        this.watchTasks.splice(index, 1)
      }
    }
  }

  /** 创建用户设置 */
  private create() {
    const namespace = 'USER_SETTINGS'
    const value = GM_getValue(namespace) ?? {}
    const userSettings = { ...DEFAULT_SETTINGS, ...value }
    const proxy = new Proxy(userSettings, {
      get: (target, key) => {
        return target[key]
      },
      set: (target, key, newValue) => {
        /**
         * ================================================================================
         * 步骤1：持久化用户设置
         * ================================================================================
         * 目标：同步内存、GM 存储和运行时监听者。
         * 操作：
         * 1) 保存新值到 USER_SETTINGS
         * 2) 通知同一设置的监听者
         */
        this.logger.info('开始更新用户设置', String(key))

        const oldValue = target[key]
        target[key] = newValue
        GM_setValue(namespace, target)
        // 触发相关的watch回调
        this.watchTasks.forEach((task) => {
          if (task.key === key) {
            (task.callback as (oldValue: unknown, newValue: unknown) => void)(oldValue, newValue)
          }
        })

        this.logger.info('用户设置更新完成', String(key))
        return true
      },
    })
    return proxy
  }
}

/** 用户设置实例 */
export const userSettings = new UserSettings()

/** 每个设置键只保留一份 Vue 响应式状态。 */
const userSettingRefs = new Map<UserSettingKey, unknown>()

/** 共享监听使用独立作用域，不随首次调用它的组件卸载。 */
const userSettingScope = effectScope(true)

/**
 * 在 Vue 组件中双向绑定一项 GM 用户设置。
 */
export function useUserSetting<K extends UserSettingKey>(key: K): ShallowRef<Settings[K]> {
  const cachedState = userSettingRefs.get(key) as ShallowRef<Settings[K]> | undefined
  if (cachedState)
    return cachedState

  const logger = appLogger.sub('useUserSetting')

  /**
   * ================================================================================
   * 步骤1：建立共享设置状态
   * ================================================================================
   * 目标：同一设置键在脚本生命周期内只注册一次双向监听。
   * 操作：
   * 1) 创建按键缓存的 shallowRef
   * 2) 在独立作用域绑定用户设置与 Vue 状态
   */
  logger.info('开始创建共享用户设置状态', key)

  /** 1.1 创建当前设置键的唯一响应式状态 */
  const state = shallowRef(userSettings.value[key]) as unknown as ShallowRef<Settings[K]>

  // 1.2 在脚本级独立作用域建立双向监听
  userSettingScope.run(() => {
    userSettings.watch(key, (_, value) => {
      state.value = value
    })

    watch(state, (value) => {
      if (userSettings.value[key] !== value)
        userSettings.value[key] = value
    }, { flush: 'sync' })
  })

  // 1.3 缓存共享状态，供后续组件复用
  userSettingRefs.set(key, state)

  logger.info('共享用户设置状态创建完成', key)
  return state
}

/** 规范化并去重索引根目录配置（过滤无效与根目录 cid='0'） */
export function normalizeIndexRootFolders(raw: unknown): IndexRootFolder[] {
  if (!Array.isArray(raw))
    return []

  const seen = new Set<string>()
  const result: IndexRootFolder[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object')
      continue
    const record = item as Partial<IndexRootFolder>
    const cid = typeof record.cid === 'string' ? record.cid.trim() : ''
    if (!cid || cid === '0' || seen.has(cid))
      continue
    seen.add(cid)
    const name = typeof record.name === 'string' && record.name.trim()
      ? record.name.trim()
      : `目录 ${cid}`
    const path = typeof record.path === 'string' && record.path.trim()
      ? record.path.trim()
      : name
    const category: IndexRootCategory = record.category === 'cinema' ? 'cinema' : 'jav'
    result.push({ cid, name, path, category })
  }
  return result
}

/** 获取生效的索引根目录 cid 列表（未配置时回退全盘 ['0']） */
export function getConfiguredIndexRootCids(
  folders: ReadonlyArray<IndexRootFolder> = userSettings.value.indexRootFolders,
): string[] {
  const normalized = normalizeIndexRootFolders(folders)
  return normalized.length > 0 ? normalized.map(folder => folder.cid) : ['0']
}

/** 获取生效的索引根目录分类映射（cid -> 'jav' | 'cinema'） */
export function getConfiguredIndexRootCategoryMap(
  folders: ReadonlyArray<IndexRootFolder> = userSettings.value.indexRootFolders,
): Map<string, IndexRootCategory> {
  const map = new Map<string, IndexRootCategory>()
  for (const folder of normalizeIndexRootFolders(folders))
    map.set(folder.cid, folder.category ?? 'jav')
  return map
}

/** 按分类筛选索引根目录 */
export function getIndexFoldersByCategory(
  folders: ReadonlyArray<IndexRootFolder>,
  category: IndexRootCategory,
): IndexRootFolder[] {
  return normalizeIndexRootFolders(folders).filter(
    folder => (folder.category ?? 'jav') === category,
  )
}

/** 仅替换指定分类的索引根目录，保留其他分类配置 */
export function replaceIndexFoldersForCategory(
  allFolders: ReadonlyArray<IndexRootFolder>,
  category: IndexRootCategory,
  nextCategoryFolders: ReadonlyArray<IndexRootFolder>,
): IndexRootFolder[] {
  const others = normalizeIndexRootFolders(allFolders).filter(
    folder => (folder.category ?? 'jav') !== category,
  )
  const replaced = normalizeIndexRootFolders(
    nextCategoryFolders.map(folder => ({ ...folder, category })),
  )
  return normalizeIndexRootFolders([...others, ...replaced])
}

/** 规范化用户自建侧边栏目列表 */
export function normalizeCustomSections(raw: unknown): CustomLibrarySection[] {
  if (!Array.isArray(raw))
    return []

  const seenIds = new Set<string>()
  const validModes = new Set<CustomScrapeMode>(['jav', 'cinema', 'folder_collection', 'none'])
  const result: CustomLibrarySection[] = []

  for (const item of raw) {
    if (!item || typeof item !== 'object')
      continue
    const record = item as Partial<CustomLibrarySection>
    const id = typeof record.id === 'string' ? record.id.trim() : ''
    const name = typeof record.name === 'string' ? record.name.trim() : ''
    if (!id || !name || seenIds.has(id))
      continue
    seenIds.add(id)
    const scrapeMode: CustomScrapeMode = validModes.has(record.scrapeMode as CustomScrapeMode)
      ? (record.scrapeMode as CustomScrapeMode)
      : 'none'
    const folderCategory: IndexRootCategory = scrapeMode === 'cinema' ? 'cinema' : 'jav'
    const folders = normalizeIndexRootFolders(record.folders).map(folder => ({
      ...folder,
      category: folderCategory,
    }))
    if (folders.length === 0)
      continue
    result.push({
      id,
      name,
      folders,
      scrapeMode,
      createdAt: typeof record.createdAt === 'number' ? record.createdAt : Date.now(),
    })
  }
  return result
}

/** 构建带优先级与配置签名的索引扫描计划（低优先级全盘/AV 先扫，院线与自建栏目后扫且不被覆盖） */
export function buildRootScanPlan(
  config: Pick<Settings, 'indexRootFolders' | 'enableCinemaLibrary' | 'customSections'> = userSettings.value,
): {
  targets: RootScanTarget[]
  rootCids: string[]
  signature: string
} {
  const javFolders = getIndexFoldersByCategory(config.indexRootFolders, 'jav')
  const cinemaFolders = config.enableCinemaLibrary
    ? getIndexFoldersByCategory(config.indexRootFolders, 'cinema')
    : []
  const sections = normalizeCustomSections(config.customSections)

  const targets: RootScanTarget[] = []
  if (javFolders.length > 0) {
    for (const folder of javFolders)
      targets.push({ cid: folder.cid, category: 'jav', priority: 1 })
  }
  else {
    targets.push({ cid: '0', category: 'jav', priority: 0 })
  }

  for (const folder of cinemaFolders)
    targets.push({ cid: folder.cid, category: 'cinema', priority: 2 })

  for (const section of sections) {
    const category: IndexRootCategory = section.scrapeMode === 'cinema' ? 'cinema' : 'jav'
    for (const folder of section.folders) {
      targets.push({
        cid: folder.cid,
        category,
        sectionId: section.id,
        customScrapeMode: section.scrapeMode,
        priority: 3,
      })
    }
  }

  const rootCids = Array.from(new Set(targets.map(t => t.cid)))
  const signature = targets
    .map(t => `${t.cid}:${t.category}:${t.sectionId ?? ''}:${t.customScrapeMode ?? ''}`)
    .join('|')

  return { targets, rootCids, signature }
}

/** 根据用户设置构造原生 115 目录跳转链接 */
export function buildNativeFolderUrl(
  cid: string,
  target: NativeFolderTarget = userSettings.value.nativeFolderTarget,
): string {
  const encodedCid = encodeURIComponent(cid || '0')
  return target === 'legacy'
    ? `https://115.com/?cid=${encodedCid}&offset=0&mode=wangpan`
    : `https://115.com/storage/allfiles?cid=${encodedCid}`
}
