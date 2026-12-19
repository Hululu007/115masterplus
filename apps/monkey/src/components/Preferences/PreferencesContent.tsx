import type { PropType } from 'vue'
import type { IconValue } from '@/icons'
import type { VideoCoverCacheStats } from '@/utils/cache/videoCoverCache'
import type {
  FolderCompressPolicy,
  FolderDedupePolicy,
  FolderMetaRule,
  FolderRuleMode,
  FolderRulesMap,
} from '@/utils/mediaIndex'
import type { IndexRootCategory, LocaleSetting, PlayerOpenMode } from '@/utils/userSettings'
import { GM_info } from '$'
import { format } from '@115master/utils'
import { defineComponent, onMounted, ref, shallowRef, watch } from 'vue'
import PKG from '@/../package.json'
import { openIndexFolderPicker } from '@/components/IndexFolderPicker'
import ThemeToggle from '@/components/ThemeToggle'
import { useDriveListMode } from '@/hooks/useDriveListMode'
import { SUPPORTED_LOCALES, t } from '@/i18n'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import {
  clearVideoCoverHistory,
  inspectVideoCoverCache,
  videoCoverCacheVersion,
} from '@/utils/cache/videoCoverCache'
import {
  downloadCacheArchiveFile,
  exportCacheArchive,
  formatBackupFilename,
  importInspectedBackup,
  inspectBackupFile,
  pickCacheArchiveSaveHandle,
  pruneOrphanScrapeCache,
  saveCacheArchiveToHandle,
} from '@/utils/cacheBackup'
import {
  pullCloudFolderSync,
  pushCloudFolderSync,
  readLastCloudSyncAt,
} from '@/utils/cloudFolderSync'
import { folderPathResolver } from '@/utils/driveFolderPath'
import {
  buildCompactLibraryIndexPayload,
  checkMcpBridgeStatus,
  DEFAULT_MCP_BRIDGE_PORT,
  launchLocalMcpBridge,
  normalizeMcpBridgePort,
  pushCookieToMcpBridge,
  pushLibraryIndexToMcpBridge,
} from '@/utils/mcpBridge'
import {
  readStoredFolderLabels,
  readStoredFolderRules,
  syncDriveFolderLabels,
  writeFolderRuleToDrive,
} from '@/utils/mediaIndex'
import {
  getIndexFoldersByCategory,
  replaceIndexFoldersForCategory,
  useUserSetting,
} from '@/utils/userSettings'
import AccountPreferences from './AccountPreferences'

/** 分类卡片：无透明实体卡片，层级对比清晰 */
const Card = defineComponent({
  name: 'PreferenceCard',
  props: {
    title: { type: String, required: true },
    hint: { type: String, default: '' },
    icon: { type: String as PropType<IconValue>, required: true },
    className: { type: String, default: '' },
  },
  setup(props, { slots }) {
    return () => (
      <section
        class={[
          'pref-card flex min-w-0 flex-col gap-3 rounded-xl border p-4',
          props.className,
        ]}
        aria-label={props.title}
      >
        <header class="flex items-center justify-between gap-2">
          <div class="flex min-w-0 items-center gap-2">
            <Icon name={props.icon} size="sm" class="pref-text-muted shrink-0" />
            <div class="min-w-0">
              <h3 class="text-base-content truncate text-sm leading-5 font-semibold">{props.title}</h3>
              {props.hint && <p class="pref-text-subtle truncate text-xs leading-4">{props.hint}</p>}
            </div>
          </div>
          {slots.extra?.()}
        </header>
        {slots.default?.()}
      </section>
    )
  },
})

const SettingToggle = defineComponent({
  name: 'SettingToggle',
  props: {
    icon: {
      type: String as PropType<IconValue>,
      required: true,
    },
    label: {
      type: String,
      required: true,
    },
    description: {
      type: String,
      default: '',
    },
    modelValue: {
      type: Boolean,
      required: true,
    },
  },
  emits: {
    'update:modelValue': (_value: boolean) => true,
  },
  setup(props, { emit }) {
    return () => (
      <label class="hover:bg-base-content/[0.06] flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-2 transition-colors">
        <div class="flex min-w-0 items-center gap-2.5">
          <Icon
            name={props.icon}
            size="sm"
            class={[
              'shrink-0 transition-colors',
              props.modelValue ? 'text-base-content' : 'pref-text-subtle',
            ]}
          />
          <div class="flex min-w-0 flex-col">
            <span class="text-base-content text-sm leading-5 font-medium">{props.label}</span>
            {props.description && (
              <span class="pref-text-subtle text-xs leading-4">{props.description}</span>
            )}
          </div>
        </div>
        <input
          type="checkbox"
          class="toggle toggle-primary toggle-sm shrink-0"
          checked={props.modelValue}
          onChange={event => emit('update:modelValue', (event.target as HTMLInputElement).checked)}
        />
      </label>
    )
  },
})

/** 宽大 / 紧凑布局极简示意指示 */
function renderLayoutWireframe(compact: boolean, active: boolean) {
  const tone = active ? 'bg-primary/80' : 'bg-base-content/40'
  const muted = active ? 'bg-primary/35' : 'bg-base-content/20'
  const surface = active
    ? 'pref-card border-primary/50'
    : 'pref-card'

  if (!compact) {
    return (
      <div
        aria-hidden="true"
        class={['flex h-7 items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-colors', surface]}
      >
        <div class={['h-4 w-3.5 shrink-0 rounded-xs', tone]} />
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <div class={['h-1.5 w-3/5 rounded-full', tone]} />
          <div class={['h-1 w-2/5 rounded-full', muted]} />
        </div>
        <div class="flex shrink-0 items-center gap-1">
          {[0, 1, 2].map(i => (
            <div key={i} class={['h-3 w-4 rounded-xs', muted]} />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div
      aria-hidden="true"
      class={['flex h-7 flex-col justify-center gap-1 rounded-lg border px-2.5 py-1.5 transition-colors', surface]}
    >
      {[0, 1].map(row => (
        <div key={row} class="flex w-full items-center gap-1.5">
          <div class={['size-1.5 shrink-0 rounded-xs', row === 0 ? tone : muted]} />
          <div class={['h-1 flex-1 rounded-full', row === 0 ? tone : muted]} />
          <div class={['h-1 w-5 shrink-0 rounded-full', muted]} />
        </div>
      ))}
    </div>
  )
}

const PreferencesContent = defineComponent({
  name: 'PreferencesContent',

  emits: {
    loggedOut: () => true,
  },

  setup(_, { emit }) {
    const mode = useDriveListMode()
    const enableFilelistPreview = useUserSetting('enableFilelistPreview')
    const previewCount = useUserSetting('filelistPreviewCount')
    const playerOpenMode = useUserSetting('playerOpenMode')
    const compactAvInfo = useUserSetting('compactAvInfo')
    const playerMovieInfo = useUserSetting('enablePlayerMovieInfo')
    const syncMarkersToFileDesc = useUserSetting('syncMarkersToFileDesc')
    const enableFanzaSource = useUserSetting('enableFanzaSource')
    const nativeFolderTarget = useUserSetting('nativeFolderTarget')
    const indexRootFolders = useUserSetting('indexRootFolders')
    const enableCinemaLibrary = useUserSetting('enableCinemaLibrary')
    const language = useUserSetting('language')
    const enableMcpBridge = useUserSetting('enableMcpBridge')
    const mcpBridgePort = useUserSetting('mcpBridgePort')
    const mcpStatus = shallowRef<'idle' | 'checking' | 'online' | 'offline'>('idle')
    const mcpStatusDetail = shallowRef<string | null>(null)
    const mcpSyncing = shallowRef(false)
    const mcpLaunching = shallowRef(false)

    /** 115 文件夹备注与标签云同步状态 */
    const cloudSyncBusy = shallowRef(false)
    const cloudSyncLastAt = shallowRef(readLastCloudSyncAt())
    const cloudSyncStatus = shallowRef<{ kind: 'info' | 'success' | 'error', text: string } | null>(null)
    const folderLabelSyncBusy = shallowRef(false)
    const folderLabelCount = shallowRef(Object.keys(readStoredFolderLabels()).length)
    const folderRulesMap = ref<FolderRulesMap>(readStoredFolderRules())
    const editingRuleCid = shallowRef('')
    const editingRuleName = shallowRef('')
    const editingRuleMode = shallowRef<FolderRuleMode | ''>('')
    const editingRuleNotJunk = shallowRef(false)
    const editingRuleActor = shallowRef('')
    const editingRuleTitle = shallowRef('')
    const editingRuleOverview = shallowRef('')
    const editingRuleDedupe = shallowRef<FolderDedupePolicy | ''>('')
    const editingRuleRot = shallowRef<string>('')
    const editingRuleSkipIntro = shallowRef<string>('')
    const editingRuleCompress = shallowRef<FolderCompressPolicy | ''>('')
    const editingRuleSaving = shallowRef(false)

    const refreshCloudFolderMetaState = () => {
      folderLabelCount.value = Object.keys(readStoredFolderLabels()).length
      folderRulesMap.value = readStoredFolderRules()
      cloudSyncLastAt.value = readLastCloudSyncAt()
    }

    const handlePushCloudSync = async () => {
      if (cloudSyncBusy.value)
        return
      cloudSyncBusy.value = true
      cloudSyncStatus.value = { kind: 'info', text: '正在将轻量配置写入 115 专用同步文件夹备注…' }
      try {
        const res = await pushCloudFolderSync()
        refreshCloudFolderMetaState()
        cloudSyncStatus.value = {
          kind: 'success',
          text: `已推送至 .115master_sync（${res.syncedSlots} 个槽位 / ${res.chunkCount} 个备注分片）`,
        }
      }
      catch (error) {
        cloudSyncStatus.value = {
          kind: 'error',
          text: `推送失败：${error instanceof Error ? error.message : '未知错误'}`,
        }
      }
      finally {
        cloudSyncBusy.value = false
      }
    }

    const handlePullCloudSync = async () => {
      if (cloudSyncBusy.value)
        return
      cloudSyncBusy.value = true
      cloudSyncStatus.value = { kind: 'info', text: '正在从 115 云端读取配置备注…' }
      try {
        const res = await pullCloudFolderSync('merge')
        refreshCloudFolderMetaState()
        if (!res.found) {
          cloudSyncStatus.value = { kind: 'info', text: '云端暂未找到 .115master_sync 同步目录，请先在源设备推送一次。' }
          return
        }
        try {
          useMediaLibraryStore().reloadFolderMetaFromStorage()
        }
        catch {
          // 非 Pinia 环境忽略
        }
        cloudSyncStatus.value = {
          kind: 'success',
          text: `已合并同步 ${res.summary.appliedSlots} 个槽位（收藏演员 ${res.summary.favoriteActorCount} · 片单 ${res.summary.playlistCount} · 目录规则 ${res.summary.folderRuleCount}）`,
        }
      }
      catch (error) {
        cloudSyncStatus.value = {
          kind: 'error',
          text: `拉取失败：${error instanceof Error ? error.message : '未知错误'}`,
        }
      }
      finally {
        cloudSyncBusy.value = false
      }
    }

    const handleSyncFolderLabels = async () => {
      if (folderLabelSyncBusy.value)
        return
      folderLabelSyncBusy.value = true
      cloudSyncStatus.value = { kind: 'info', text: '正在同步 115 文件夹标签（用于子视频向下继承）…' }
      try {
        let res: { folderCount: number, labelCount: number }
        try {
          const libStore = useMediaLibraryStore()
          res = await libStore.syncFolderLabels()
        }
        catch {
          res = await syncDriveFolderLabels()
        }
        refreshCloudFolderMetaState()
        cloudSyncStatus.value = {
          kind: 'success',
          text: `已同步 ${res.labelCount} 个标签，命中 ${res.folderCount} 个带标签文件夹（子视频已自动继承）`,
        }
      }
      catch (error) {
        cloudSyncStatus.value = {
          kind: 'error',
          text: `同步文件夹标签失败：${error instanceof Error ? error.message : '未知错误'}`,
        }
      }
      finally {
        folderLabelSyncBusy.value = false
      }
    }

    const loadFolderRuleIntoEditor = (cid: string, name?: string) => {
      const existing = folderRulesMap.value[cid]
      editingRuleCid.value = cid
      editingRuleName.value = name || folderPathResolver.getCached(cid)?.name || `目录 #${cid}`
      editingRuleMode.value = existing?.mode ?? ''
      editingRuleNotJunk.value = Boolean(existing?.notJunk)
      editingRuleActor.value = existing?.actor ?? ''
      editingRuleTitle.value = existing?.title ?? ''
      editingRuleOverview.value = existing?.overview ?? ''
      editingRuleDedupe.value = existing?.dedupe ?? ''
      editingRuleRot.value = existing?.rot !== undefined ? String(existing.rot) : ''
      editingRuleSkipIntro.value = existing?.skipIntro !== undefined ? String(existing.skipIntro) : ''
      editingRuleCompress.value = existing?.compress ?? ''
    }

    const handlePickFolderForRule = async () => {
      const picked = await openIndexFolderPicker({
        title: '选择要配置备注规则的 115 文件夹',
        description: '仅将首个选中的目录用于规则编辑，规则会无损写入该文件夹的 115 原生备注。',
        initialFolders: [],
        fixedCategory: 'jav',
        selectedLabel: '待配置目录',
        emptyHint: '请勾选一个目标文件夹后确定',
        clearText: '清空选择',
      })
      if (!picked || picked.length === 0)
        return
      const target = picked[0]
      if (!target?.cid || target.cid === '0')
        return
      loadFolderRuleIntoEditor(target.cid, target.name)
    }

    const handleSaveFolderRule = async (clear = false) => {
      const cid = editingRuleCid.value.trim()
      if (!cid || editingRuleSaving.value)
        return
      editingRuleSaving.value = true
      const parsedRot = editingRuleRot.value ? Number(editingRuleRot.value) : undefined
      const parsedSkipIntro = editingRuleSkipIntro.value.trim() ? Number(editingRuleSkipIntro.value.trim()) : undefined
      const nextRule: FolderMetaRule | null = clear
        ? null
        : {
            ...(editingRuleMode.value ? { mode: editingRuleMode.value } : {}),
            ...(editingRuleNotJunk.value ? { notJunk: true } : {}),
            ...(editingRuleActor.value.trim() ? { actor: editingRuleActor.value.trim() } : {}),
            ...(editingRuleTitle.value.trim() ? { title: editingRuleTitle.value.trim() } : {}),
            ...(editingRuleOverview.value.trim() ? { overview: editingRuleOverview.value.trim() } : {}),
            ...(editingRuleDedupe.value ? { dedupe: editingRuleDedupe.value } : {}),
            ...(parsedRot !== undefined && Number.isFinite(parsedRot) && parsedRot !== 0 ? { rot: parsedRot } : {}),
            ...(parsedSkipIntro !== undefined && Number.isFinite(parsedSkipIntro) && parsedSkipIntro > 0 ? { skipIntro: Math.round(parsedSkipIntro) } : {}),
            ...(editingRuleCompress.value ? { compress: editingRuleCompress.value } : {}),
          }
      try {
        try {
          await useMediaLibraryStore().saveFolderRule(cid, nextRule)
        }
        catch {
          await writeFolderRuleToDrive(cid, nextRule)
        }
        refreshCloudFolderMetaState()
        if (clear || !nextRule || (!nextRule.mode && !nextRule.notJunk && !nextRule.actor && !nextRule.title && !nextRule.overview))
          editingRuleCid.value = ''
        cloudSyncStatus.value = {
          kind: 'success',
          text: clear ? `已清除目录「${editingRuleName.value}」的规则备注` : `已写入目录「${editingRuleName.value}」的 115 备注规则`,
        }
      }
      catch (error) {
        cloudSyncStatus.value = {
          kind: 'error',
          text: `保存目录规则失败：${error instanceof Error ? error.message : '未知错误'}`,
        }
      }
      finally {
        editingRuleSaving.value = false
      }
    }
    const backupBusy = shallowRef(false)
    const exportIncludeCustomMedia = shallowRef(true)
    const exportIncludePosterThumbs = shallowRef(false)
    const backupStatus = shallowRef<{ kind: 'success' | 'error' | 'info', text: string } | null>(null)
    const backupFileInputRef = ref<HTMLInputElement | null>(null)
    const coverStats = shallowRef<VideoCoverCacheStats | null>(null)
    const coverClearing = shallowRef(false)
    const coverStatusText = shallowRef<string | null>(null)

    const refreshCoverStats = async () => {
      try {
        coverStats.value = await inspectVideoCoverCache()
      }
      catch {
        coverStats.value = { count: 0, totalBytes: 0 }
      }
    }

    const refreshMcpStatus = async () => {
      mcpStatus.value = 'checking'
      const res = await checkMcpBridgeStatus(mcpBridgePort.value)
      if (res.online) {
        mcpStatus.value = 'online'
        const idx = res.libraryIndex
        const cookieText = res.hasCookie ? 'Cookie 已就绪' : '未同步 Cookie（代理模式）'
        const idxText = idx?.loaded
          ? `已同步 ${idx.entryCount} 部作品 / ${idx.actorCount} 组演员别名`
          : '尚未同步影视库刮削索引'
        mcpStatusDetail.value = `已连接 · ${cookieText} · ${idxText}`
      }
      else {
        mcpStatus.value = 'offline'
        mcpStatusDetail.value = res.error || '未检测到本地 mcp-115 服务'
      }
    }

    const handleSyncMcpNow = async () => {
      if (mcpSyncing.value)
        return
      mcpSyncing.value = true
      mcpStatusDetail.value = '正在同步 Cookie 与影视库索引...'
      try {
        const cookieRes = await pushCookieToMcpBridge(mcpBridgePort.value)
        if (!cookieRes.ok && cookieRes.reason === 'bridge_error') {
          mcpStatus.value = 'offline'
          mcpStatusDetail.value = `Cookie 同步失败：${cookieRes.error || '请确认已启动本地 mcp-115'}`
          return
        }
        const libStore = useMediaLibraryStore()
        await libStore.init()
        const payload = buildCompactLibraryIndexPayload(
          libStore.entries,
          libStore.customActorMerges,
          libStore.favoriteActorKeys,
        )
        const idxRes = await pushLibraryIndexToMcpBridge(payload, mcpBridgePort.value)
        const entryCount = idxRes.summary?.entryCount ?? payload.entries.length
        const actorCount = idxRes.summary?.actorCount ?? 0
        if (idxRes.ok) {
          mcpStatus.value = 'online'
          mcpStatusDetail.value = cookieRes.ok
            ? `同步成功：Cookie 已写入，已同步 ${entryCount} 部作品 / ${actorCount} 组演员别名`
            : `索引已同步（${entryCount} 部作品 / ${actorCount} 组演员别名）；${cookieRes.error || 'Cookie 未自动写入（将使用代理模式）'}`
        }
        else if (cookieRes.ok) {
          mcpStatus.value = 'online'
          mcpStatusDetail.value = `Cookie 已同步，索引同步失败：${idxRes.error || '未知错误'}`
        }
        else {
          mcpStatus.value = 'offline'
          mcpStatusDetail.value = `同步失败：${idxRes.error || cookieRes.error || '请确认已启动本地 mcp-115'}`
        }
      }
      finally {
        mcpSyncing.value = false
      }
    }

    const handleLaunchMcpBridge = async () => {
      if (mcpLaunching.value)
        return
      mcpLaunching.value = true
      mcpStatus.value = 'checking'
      mcpStatusDetail.value = '正在唤起本地 mcp-115 服务（若浏览器弹窗请点击允许）...'
      try {
        launchLocalMcpBridge(mcpBridgePort.value)
        for (let attempt = 0; attempt < 6; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 1200))
          const res = await checkMcpBridgeStatus(mcpBridgePort.value)
          if (res.online) {
            await refreshMcpStatus()
            return
          }
        }
        mcpStatus.value = 'offline'
        mcpStatusDetail.value = '未检测到服务启动：如首次使用，请先在本机运行一次 tools/mcp-115/install-protocol-macos.command（或 Windows install-protocol-windows.cmd）注册 mcp115:// 协议。'
      }
      finally {
        mcpLaunching.value = false
      }
    }

    onMounted(() => {
      void refreshCoverStats()
      if (enableMcpBridge.value)
        void refreshMcpStatus()
    })

    watch(videoCoverCacheVersion, () => {
      void refreshCoverStats()
    })

    const handleClearVideoCoverHistory = async () => {
      if (coverClearing.value || backupBusy.value)
        return
      const confirmed = window.confirm(t('pref.coverCacheConfirm'))
      if (!confirmed)
        return

      coverClearing.value = true
      coverStatusText.value = t('pref.coverCacheClearing')
      try {
        const stats = await clearVideoCoverHistory()
        coverStats.value = { count: 0, totalBytes: 0 }
        const msg = stats.count > 0
          ? t('pref.coverCacheClearedCount', { count: stats.count, size: format.fileSize(stats.totalBytes) })
          : t('pref.coverCacheCleared')
        coverStatusText.value = msg
        backupStatus.value = { kind: 'success', text: msg }
      }
      catch (error) {
        const errText = t('pref.coverCacheFail', {
          error: error instanceof Error ? error.message : t('pref.backup.unknownError'),
        })
        coverStatusText.value = errText
        backupStatus.value = { kind: 'error', text: errText }
      }
      finally {
        coverClearing.value = false
      }
    }

    const triggerLibraryResync = () => {
      try {
        void useMediaLibraryStore().syncIndex('full')
      }
      catch {
        // 非 Pinia 挂载上下文中忽略即时同步
      }
    }

    const handlePickCategoryFolders = async (category: IndexRootCategory) => {
      const current = getIndexFoldersByCategory(indexRootFolders.value, category)
      const picked = await openIndexFolderPicker({
        title: category === 'cinema' ? t('pref.folders.cinemaPickTitle') : t('pref.folders.javPickTitle'),
        description: category === 'cinema'
          ? t('pref.folders.cinemaPickDesc')
          : t('pref.folders.javPickDesc'),
        initialFolders: current,
        fixedCategory: category,
      })
      if (picked === null)
        return
      indexRootFolders.value = replaceIndexFoldersForCategory(indexRootFolders.value, category, picked)
      triggerLibraryResync()
    }

    const handleRemoveCategoryFolder = (category: IndexRootCategory, cid: string) => {
      const next = getIndexFoldersByCategory(indexRootFolders.value, category).filter(item => item.cid !== cid)
      indexRootFolders.value = replaceIndexFoldersForCategory(indexRootFolders.value, category, next)
      triggerLibraryResync()
    }

    const handleResetCategoryFolders = (category: IndexRootCategory) => {
      indexRootFolders.value = replaceIndexFoldersForCategory(indexRootFolders.value, category, [])
      triggerLibraryResync()
    }

    const handleExportBackup = async () => {
      if (backupBusy.value)
        return
      backupBusy.value = true
      const suggestedFilename = formatBackupFilename(Date.now(), '115bak')
      try {
        /** 必须在进入异步打包前同步触发系统保存对话框，避免 Chromium 丢失用户手势激活 */
        const pickResult = await pickCacheArchiveSaveHandle(suggestedFilename)
        if (pickResult.status === 'cancelled') {
          backupStatus.value = null
          return
        }

        backupStatus.value = { kind: 'info', text: t('pref.backup.preparing') }
        const { blob, filename, sizeBytes, stats } = await exportCacheArchive({
          includeCustomMedia: exportIncludeCustomMedia.value,
          includePosterThumbs: exportIncludePosterThumbs.value,
          onProgress: (text) => {
            backupStatus.value = { kind: 'info', text }
          },
        })
        let savedFilename = filename
        if (pickResult.status === 'picked') {
          backupStatus.value = { kind: 'info', text: '正在写入备份文件…' }
          const saved = await saveCacheArchiveToHandle(pickResult.handle, blob, suggestedFilename)
          savedFilename = saved.filename
        }
        else {
          downloadCacheArchiveFile(blob, filename)
        }
        const mediaParts: string[] = []
        if (stats.customCoverCount > 0 || stats.customAvatarCount > 0)
          mediaParts.push(`自定义媒体 ${stats.customCoverCount + stats.customAvatarCount}`)
        if (stats.posterThumbCount > 0)
          mediaParts.push(`缩略图 ${stats.posterThumbCount}`)
        const mediaSuffix = mediaParts.length > 0 ? ` · ${mediaParts.join(' · ')}` : ''
        backupStatus.value = {
          kind: 'success',
          text: `已导出 ${savedFilename}：视频 ${stats.videoCount} · JAV ${stats.javMetaCount} · 院线 ${stats.cinemaMetaCount} · 目录 ${stats.folderPathCount}${mediaSuffix} (${format.fileSize(sizeBytes)})`,
        }
      }
      catch (error) {
        backupStatus.value = {
          kind: 'error',
          text: `导出失败：${error instanceof Error ? error.message : '未知错误'}`,
        }
      }
      finally {
        backupBusy.value = false
      }
    }

    const handleImportBackup = async (event: Event) => {
      const input = event.target as HTMLInputElement
      const file = input.files?.[0]
      input.value = ''
      if (!file || backupBusy.value)
        return

      backupBusy.value = true
      backupStatus.value = { kind: 'info', text: t('pref.backup.parsing') }
      try {
        const inspected = await inspectBackupFile(file)
        const preview = inspected.stats
        const mediaLines = inspected.format === 'archive'
          ? `、自定义封面 ${preview.customCoverCount} 张、自定义头像 ${preview.customAvatarCount} 个、海报缩略图 ${preview.posterThumbCount} 张`
          : ''
        const confirmed = window.confirm(
          `确认将备份数据合并导入当前设备吗？\n\n包含：视频索引 ${preview.videoCount} 条、JAV 刮削 ${preview.javMetaCount} 条、院线刮削 ${preview.cinemaMetaCount} 条、未命中记录 ${preview.scrapeMissCount} 条、演员资料 ${preview.actorProfileCount} 条、播放打点 ${preview.markerDocCount} 个、目录缓存 ${preview.folderPathCount} 条${mediaLines}。\n（将保留较新记录，不会清空现有数据）`,
        )
        if (!confirmed) {
          backupStatus.value = null
          return
        }

        const stats = await importInspectedBackup(inspected, {
          mode: 'merge',
          onProgress: (text) => {
            backupStatus.value = { kind: 'info', text }
          },
        })
        try {
          await useMediaLibraryStore().reloadFromCache()
        }
        catch {
          // 非 Pinia 挂载上下文中忽略即时 store 刷新
        }
        const importedMediaSuffix = (stats.customCoverCount + stats.customAvatarCount + stats.posterThumbCount) > 0
          ? ` · 图片 ${stats.customCoverCount + stats.customAvatarCount + stats.posterThumbCount}`
          : ''
        backupStatus.value = {
          kind: 'success',
          text: `导入完成：视频 ${stats.videoCount} · JAV ${stats.javMetaCount} · 院线 ${stats.cinemaMetaCount} · 打点 ${stats.markerDocCount} · 目录 ${stats.folderPathCount}${importedMediaSuffix}`,
        }
      }
      catch (error) {
        backupStatus.value = {
          kind: 'error',
          text: `导入失败：${error instanceof Error ? error.message : '文件解析失败'}`,
        }
      }
      finally {
        backupBusy.value = false
      }
    }

    const handlePruneOrphanCache = async () => {
      if (backupBusy.value)
        return
      const confirmed = window.confirm(t('pref.backup.pruneConfirm'))
      if (!confirmed)
        return

      backupBusy.value = true
      backupStatus.value = { kind: 'info', text: t('pref.backup.scanningOrphan') }
      try {
        const result = await pruneOrphanScrapeCache((text) => {
          backupStatus.value = { kind: 'info', text }
        })
        if (result.totalRemoved > 0) {
          try {
            await useMediaLibraryStore().reloadFromCache()
          }
          catch {
            // 非 Pinia 挂载上下文中忽略即时 store 刷新
          }
          backupStatus.value = {
            kind: 'success',
            text: `已清理孤立缓存 ${result.totalRemoved} 条（JAV ${result.removedJavMeta} · 院线 ${result.removedCinemaMeta} · 未命中 ${result.removedScrapeMisses} · 缩略图 ${result.removedPosterThumbs}，约释放 ${format.fileSize(result.freedBytes)}）`,
          }
        }
        else {
          backupStatus.value = {
            kind: 'info',
            text: t('pref.backup.noOrphan'),
          }
        }
      }
      catch (error) {
        backupStatus.value = {
          kind: 'error',
          text: `清理失败：${error instanceof Error ? error.message : '未知错误'}`,
        }
      }
      finally {
        backupBusy.value = false
      }
    }

    const layoutOption = (compact: boolean, label: string, text: string) => {
      const active = compactAvInfo.value === compact
      return (
        <label
          class={[
            'flex cursor-pointer flex-col gap-1.5 rounded-lg border p-2.5 transition-colors',
            active
              ? 'pref-surface-2 border-primary ring-primary/35 ring-1'
              : 'pref-surface-2-interactive',
          ]}
        >
          {renderLayoutWireframe(compact, active)}
          <div class="flex items-start justify-between gap-2 px-0.5">
            <div class="flex min-w-0 flex-col">
              <span class="text-base-content text-xs leading-4 font-semibold">{label}</span>
              <span class="pref-text-subtle mt-0.5 text-[11px] leading-4">{text}</span>
            </div>
            <input
              type="radio"
              name="layout-mode"
              class="radio radio-primary radio-xs mt-0.5 shrink-0"
              checked={active}
              onChange={() => compactAvInfo.value = compact}
            />
          </div>
        </label>
      )
    }

    const aboutLink = (href: string, icon: IconValue, label: string) => (
      <a
        class="pref-surface-2-interactive text-base-content flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors"
        href={href}
        target="_blank"
        rel="noreferrer"
      >
        <Icon name={icon} size="sm" class="pref-text-muted shrink-0" />
        <span class="truncate">{label}</span>
      </a>
    )

    return () => (
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:items-start">
        {/* 左栏：账号 · 显示与列表 · 功能增强 */}
        <div class="flex min-w-0 flex-col gap-4">
          <Card title={t('pref.card.account')} icon={I.ACCOUNT}>
            <AccountPreferences onLoggedOut={() => emit('loggedOut')} />
          </Card>

          <Card title={t('pref.card.display')} hint={t('pref.card.displayHint')} icon={I.GRID}>
            <div class="flex flex-col gap-3">
              <ThemeToggle />

              <label class="pref-divider flex items-center justify-between gap-3 border-t pt-3" for="app-language-select">
                <div class="flex min-w-0 flex-col">
                  <span class="text-base-content text-xs font-medium">{t('lang.label')}</span>
                  <span class="pref-text-subtle text-[11px] leading-4">{t('lang.hint')}</span>
                </div>
                <select
                  id="app-language-select"
                  aria-label={t('lang.label')}
                  class="select select-bordered select-xs pref-input-2 w-32 shrink-0 rounded-lg"
                  value={language.value}
                  onChange={event => language.value = (event.target as HTMLSelectElement).value as LocaleSetting}
                >
                  <option value="auto">{t('lang.auto')}</option>
                  {SUPPORTED_LOCALES.map(item => (
                    <option key={item.code} value={item.code}>{item.nativeLabel}</option>
                  ))}
                </select>
              </label>

              <div class="pref-divider border-t pt-3">
                <div class="grid grid-cols-2 gap-2">
                  {layoutOption(false, t('pref.layout.wide'), t('pref.layout.wideDesc'))}
                  {layoutOption(true, t('pref.layout.compact'), t('pref.layout.compactDesc'))}
                </div>
              </div>

              <div class="pref-divider grid grid-cols-2 gap-2.5 border-t pt-3">
                <label class="flex flex-col gap-1" for="drive-list-load-mode">
                  <span class="pref-text-muted text-xs font-medium">{t('pref.listMode')}</span>
                  <select
                    id="drive-list-load-mode"
                    aria-label={t('pref.listModeAria')}
                    class="select select-bordered select-xs pref-input-2 w-full rounded-lg"
                    value={mode.value}
                    onChange={event => mode.value = (event.target as HTMLSelectElement).value as typeof mode.value}
                  >
                    <option value="pagination">{t('pref.listMode.pagination')}</option>
                    <option value="infinite">{t('pref.listMode.infinite')}</option>
                  </select>
                </label>

                <label class="flex flex-col gap-1" for="native-folder-target">
                  <span class="pref-text-muted text-xs font-medium">{t('pref.nativeVersion')}</span>
                  <select
                    id="native-folder-target"
                    aria-label={t('pref.nativeVersion')}
                    class="select select-bordered select-xs pref-input-2 w-full rounded-lg"
                    value={nativeFolderTarget.value}
                    onChange={event => nativeFolderTarget.value = (event.target as HTMLSelectElement).value as typeof nativeFolderTarget.value}
                  >
                    <option value="new">{t('pref.nativeVersion.new')}</option>
                    <option value="legacy">{t('pref.nativeVersion.legacy')}</option>
                  </select>
                </label>
              </div>
            </div>
          </Card>

          <Card title={t('pref.card.features')} hint={t('pref.card.featuresHint')} icon={I.EXTENSION}>
            <div class="-mx-1 flex flex-col divide-y divide-[var(--pref-border-subtle)]">
              <SettingToggle
                icon={I.FILE_VIDEO}
                label={t('pref.preview')}
                description={t('pref.previewDesc')}
                modelValue={enableFilelistPreview.value}
                onUpdate:modelValue={value => enableFilelistPreview.value = value}
              />
              <label
                class={[
                  'hover:bg-base-content/[0.06] flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-2 transition-colors',
                  !enableFilelistPreview.value && 'opacity-50',
                ]}
                for="filelist-preview-count"
              >
                <div class="flex min-w-0 items-center gap-2.5">
                  <Icon name={I.FILE_VIDEO} size="sm" class="text-base-content shrink-0" />
                  <div class="flex min-w-0 flex-col">
                    <span class="text-base-content text-sm leading-5 font-medium">{t('pref.previewCount')}</span>
                    <span class="pref-text-subtle text-xs leading-4">{t('pref.previewCountDesc')}</span>
                  </div>
                </div>
                <select
                  id="filelist-preview-count"
                  class="select select-bordered select-xs pref-input-2 w-20 shrink-0 rounded-md"
                  value={previewCount.value}
                  disabled={!enableFilelistPreview.value}
                  onChange={event => previewCount.value = Number((event.target as HTMLSelectElement).value)}
                >
                  {[4, 5, 6, 8].map(n => <option key={n} value={n}>{t('pref.previewCountUnit', { n })}</option>)}
                </select>
              </label>

              <div class="hover:bg-base-content/[0.06] flex items-center justify-between gap-3 rounded-lg px-2 py-2 transition-colors">
                <div class="flex min-w-0 items-center gap-2.5">
                  <Icon name={I.DELETE} size="sm" class="text-base-content shrink-0" />
                  <div class="flex min-w-0 flex-col">
                    <span class="text-base-content text-sm leading-5 font-medium">{t('pref.coverCache')}</span>
                    <span class="pref-text-subtle text-xs leading-4">
                      {coverStatusText.value
                        || (coverStats.value === null
                          ? t('pref.coverCacheChecking')
                          : coverStats.value.count > 0
                            ? t('pref.coverCacheStats', { count: coverStats.value.count, size: format.fileSize(coverStats.value.totalBytes) })
                            : t('pref.coverCacheEmpty'))}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  class="btn btn-xs pref-surface-2-interactive text-base-content shrink-0 rounded-md border shadow-none"
                  disabled={coverClearing.value || backupBusy.value || (coverStats.value !== null && coverStats.value.count === 0)}
                  onClick={handleClearVideoCoverHistory}
                >
                  {coverClearing.value ? t('common.clearing') : t('common.clearHistory')}
                </button>
              </div>

              <label
                class="hover:bg-base-content/[0.06] flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-2 transition-colors"
                for="player-open-mode"
              >
                <div class="flex min-w-0 items-center gap-2.5">
                  <Icon name={I.PLAY} size="sm" class="text-base-content shrink-0" />
                  <div class="flex min-w-0 flex-col">
                    <span class="text-base-content text-sm leading-5 font-medium">{t('pref.playerOpenMode')}</span>
                    <span class="pref-text-subtle text-xs leading-4">{t('pref.playerOpenModeDesc')}</span>
                  </div>
                </div>
                <select
                  id="player-open-mode"
                  aria-label={t('pref.playerOpenMode')}
                  class="select select-bordered select-xs pref-input-2 w-28 shrink-0 rounded-md"
                  value={playerOpenMode.value}
                  onChange={event => playerOpenMode.value = (event.target as HTMLSelectElement).value as PlayerOpenMode}
                >
                  <option value="overlay">{t('pref.playerOpenMode.overlay')}</option>
                  <option value="newTab">{t('pref.playerOpenMode.newTab')}</option>
                </select>
              </label>

              <SettingToggle
                icon={I.PLAY}
                label={t('pref.playerMovieInfo')}
                description={t('pref.playerMovieInfoDesc')}
                modelValue={playerMovieInfo.value}
                onUpdate:modelValue={value => playerMovieInfo.value = value}
              />
              <SettingToggle
                icon={I.MARKER}
                label={t('pref.syncMarkers')}
                description={t('pref.syncMarkersDesc')}
                modelValue={syncMarkersToFileDesc.value}
                onUpdate:modelValue={value => syncMarkersToFileDesc.value = value}
              />
              <SettingToggle
                icon={I.DOCUMENT}
                label={t('pref.fanza')}
                description={t('pref.fanzaDesc')}
                modelValue={enableFanzaSource.value}
                onUpdate:modelValue={value => enableFanzaSource.value = value}
              />
            </div>
          </Card>
        </div>

        {/* 右栏：索引与刮削目录 · 缓存与数据同步 · 关于 */}
        <div class="flex min-w-0 flex-col gap-4">
          <Card title={t('pref.card.folders')} hint={t('pref.card.foldersHint')} icon={I.FOLDER_OPEN}>
            <div class="flex flex-col gap-3">
              {/* AV / 番号影视目录 */}
              <div class="pref-surface-2 flex flex-col gap-2 rounded-lg border p-3">
                <div class="flex items-center justify-between gap-2 text-xs">
                  <span class="text-base-content font-medium">{t('pref.folders.javTitle')}</span>
                  <span class="pref-text-subtle text-[11px] tabular-nums">
                    {getIndexFoldersByCategory(indexRootFolders.value, 'jav').length > 0
                      ? t('pref.folders.selectedCount', { n: getIndexFoldersByCategory(indexRootFolders.value, 'jav').length })
                      : t('pref.folders.fullScan')}
                  </span>
                </div>
                {getIndexFoldersByCategory(indexRootFolders.value, 'jav').length > 0
                  ? (
                      <div class="flex flex-wrap gap-1.5">
                        {getIndexFoldersByCategory(indexRootFolders.value, 'jav').map(folder => (
                          <span
                            key={folder.cid}
                            class="pref-surface-3 text-base-content inline-flex h-auto max-w-full items-center gap-1 rounded-md border py-0.5 pr-1 pl-2 text-[11px]"
                            title={folder.path}
                          >
                            <span class="max-w-32 truncate">{folder.name}</span>
                            <button
                              type="button"
                              class="pref-text-subtle hover:text-base-content rounded-sm p-0.5"
                              aria-label={t('common.remove', { name: folder.name })}
                              onClick={() => handleRemoveCategoryFolder('jav', folder.cid)}
                            >
                              <Icon name={I.CLOSE} size="xs" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )
                  : (
                      <p class="pref-text-subtle text-[11px]">
                        {t('pref.folders.javEmpty')}
                      </p>
                    )}
                <div class="flex gap-2 pt-0.5">
                  <button
                    type="button"
                    class="btn btn-xs pref-surface-3-interactive text-base-content flex-1 gap-1.5 rounded-lg border font-medium shadow-none"
                    onClick={() => handlePickCategoryFolders('jav')}
                  >
                    <Icon name={I.FOLDER_OPEN} size="xs" />
                    <span>{t('pref.folders.javPickBtn')}</span>
                  </button>
                  {getIndexFoldersByCategory(indexRootFolders.value, 'jav').length > 0 && (
                    <button
                      type="button"
                      class="btn btn-xs btn-ghost pref-text-muted rounded-lg"
                      onClick={() => handleResetCategoryFolders('jav')}
                    >
                      {t('pref.folders.javResetBtn')}
                    </button>
                  )}
                </div>
              </div>

              {/* 启用院线影视栏目开关 */}
              <SettingToggle
                icon={I.FILE_VIDEO}
                label={t('pref.folders.cinemaToggle')}
                description={t('pref.folders.cinemaToggleDesc')}
                modelValue={enableCinemaLibrary.value}
                onUpdate:modelValue={(value) => {
                  enableCinemaLibrary.value = value
                  triggerLibraryResync()
                }}
              />

              {/* 院线影视目录（开启后展示） */}
              {enableCinemaLibrary.value && (
                <div class="pref-surface-2 flex flex-col gap-2 rounded-lg border p-3">
                  <div class="flex items-center justify-between gap-2 text-xs">
                    <span class="text-base-content font-medium">{t('pref.folders.cinemaTitle')}</span>
                    <span class="pref-text-subtle text-[11px] tabular-nums">
                      {getIndexFoldersByCategory(indexRootFolders.value, 'cinema').length > 0
                        ? t('pref.folders.selectedCount', { n: getIndexFoldersByCategory(indexRootFolders.value, 'cinema').length })
                        : t('pref.folders.notConfigured')}
                    </span>
                  </div>
                  {getIndexFoldersByCategory(indexRootFolders.value, 'cinema').length > 0
                    ? (
                        <div class="flex flex-wrap gap-1.5">
                          {getIndexFoldersByCategory(indexRootFolders.value, 'cinema').map(folder => (
                            <span
                              key={folder.cid}
                              class="pref-surface-3 text-base-content inline-flex h-auto max-w-full items-center gap-1 rounded-md border py-0.5 pr-1 pl-2 text-[11px]"
                              title={folder.path}
                            >
                              <span class="max-w-32 truncate">{folder.name}</span>
                              <button
                                type="button"
                                class="pref-text-subtle hover:text-base-content rounded-sm p-0.5"
                                aria-label={t('common.remove', { name: folder.name })}
                                onClick={() => handleRemoveCategoryFolder('cinema', folder.cid)}
                              >
                                <Icon name={I.CLOSE} size="xs" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )
                    : (
                        <p class="pref-text-subtle text-[11px]">
                          {t('pref.folders.cinemaEmpty')}
                        </p>
                      )}
                  <div class="flex gap-2 pt-0.5">
                    <button
                      type="button"
                      class="btn btn-xs pref-surface-3-interactive text-base-content flex-1 gap-1.5 rounded-lg border font-medium shadow-none"
                      onClick={() => handlePickCategoryFolders('cinema')}
                    >
                      <Icon name={I.FOLDER_OPEN} size="xs" />
                      <span>{t('pref.folders.cinemaPickBtn')}</span>
                    </button>
                    {getIndexFoldersByCategory(indexRootFolders.value, 'cinema').length > 0 && (
                      <button
                        type="button"
                        class="btn btn-xs btn-ghost pref-text-muted rounded-lg"
                        onClick={() => handleResetCategoryFolders('cinema')}
                      >
                        {t('common.clear')}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </Card>

          <Card title={t('pref.card.backup')} hint={t('pref.card.backupHint')} icon={I.SORT_DATABASE}>
            <input
              ref={backupFileInputRef}
              type="file"
              accept=".115bak,.json,application/json"
              class="hidden"
              onChange={handleImportBackup}
            />
            <div class="flex flex-col gap-1.5 text-xs">
              <label class="text-base-content/90 flex cursor-pointer items-center gap-2 select-none">
                <input
                  type="checkbox"
                  class="checkbox checkbox-xs checkbox-primary shrink-0"
                  checked={exportIncludeCustomMedia.value}
                  onChange={event => exportIncludeCustomMedia.value = (event.target as HTMLInputElement).checked}
                />
                <span>{t('pref.backup.includeMedia')}</span>
              </label>
              <label class="text-base-content/90 flex cursor-pointer items-center gap-2 select-none">
                <input
                  type="checkbox"
                  class="checkbox checkbox-xs checkbox-primary shrink-0"
                  checked={exportIncludePosterThumbs.value}
                  onChange={event => exportIncludePosterThumbs.value = (event.target as HTMLInputElement).checked}
                />
                <span>{t('pref.backup.includeThumbs')}</span>
              </label>
            </div>
            <div class="flex gap-2 pt-1">
              <button
                type="button"
                class="btn btn-sm btn-primary flex-1 gap-1.5 rounded-lg shadow-none"
                disabled={backupBusy.value}
                onClick={handleExportBackup}
              >
                <Icon name={I.EXPORT} size="sm" />
                <span>{backupBusy.value ? t('common.processing') : t('pref.backup.exportBtn')}</span>
              </button>
              <button
                type="button"
                class="btn btn-sm pref-surface-2-interactive text-base-content flex-1 gap-1.5 rounded-lg border shadow-none"
                disabled={backupBusy.value}
                onClick={() => backupFileInputRef.value?.click()}
              >
                <Icon name={I.IMPORT} size="sm" />
                <span>{t('pref.backup.importBtn')}</span>
              </button>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <button
                type="button"
                class="btn btn-xs pref-surface-2-interactive text-base-content gap-1.5 rounded-lg border font-medium shadow-none"
                disabled={backupBusy.value || coverClearing.value}
                onClick={handlePruneOrphanCache}
              >
                <Icon name={I.DELETE} size="xs" />
                <span>{t('pref.backup.pruneBtn')}</span>
              </button>
              <button
                type="button"
                class="btn btn-xs pref-surface-2-interactive text-base-content gap-1.5 rounded-lg border font-medium shadow-none"
                disabled={coverClearing.value || backupBusy.value || (coverStats.value !== null && coverStats.value.count === 0)}
                onClick={handleClearVideoCoverHistory}
              >
                <Icon name={I.DELETE} size="xs" />
                <span>{coverClearing.value ? t('common.clearing') : t('pref.backup.clearCoverBtn')}</span>
              </button>
            </div>
            {backupStatus.value && (
              <p
                class={[
                  'text-[11px] leading-4',
                  backupStatus.value.kind === 'error'
                    ? 'text-error'
                    : backupStatus.value.kind === 'info'
                      ? 'text-info'
                      : 'text-success',
                ]}
              >
                {backupStatus.value.text}
              </p>
            )}

            <div class="pref-surface-2 flex flex-col gap-2.5 rounded-lg border p-3">
              <div class="flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="text-base-content text-xs font-medium">115 文件夹备注与标签云同步</div>
                  <p class="pref-text-subtle text-[11px] leading-4">
                    利用 115 文件夹备注同步收藏演员、片单、目录规则等配置（零上传、不占空间）
                  </p>
                </div>
                {cloudSyncLastAt.value > 0 && (
                  <span class="pref-text-subtle shrink-0 text-[10px] tabular-nums">
                    上次
                    {' '}
                    {new Date(cloudSyncLastAt.value).toLocaleString()}
                  </span>
                )}
              </div>

              <div class="flex flex-wrap gap-2">
                <button
                  type="button"
                  class="btn btn-xs btn-primary gap-1.5 rounded-lg shadow-none"
                  disabled={cloudSyncBusy.value}
                  onClick={handlePushCloudSync}
                >
                  <Icon name={I.EXPORT} size="xs" />
                  <span>{cloudSyncBusy.value ? t('common.processing') : '推送到 115 云端'}</span>
                </button>
                <button
                  type="button"
                  class="btn btn-xs pref-surface-3-interactive text-base-content gap-1.5 rounded-lg border font-medium shadow-none"
                  disabled={cloudSyncBusy.value}
                  onClick={handlePullCloudSync}
                >
                  <Icon name={I.IMPORT} size="xs" />
                  <span>从云端拉取合并</span>
                </button>
                <button
                  type="button"
                  class="btn btn-xs pref-surface-3-interactive text-base-content gap-1.5 rounded-lg border font-medium shadow-none"
                  disabled={folderLabelSyncBusy.value}
                  onClick={handleSyncFolderLabels}
                >
                  <Icon name={I.TAG} size="xs" />
                  <span>
                    {folderLabelSyncBusy.value
                      ? '同步中…'
                      : `同步文件夹标签 (${folderLabelCount.value})`}
                  </span>
                </button>
                <button
                  type="button"
                  class="btn btn-xs pref-surface-3-interactive text-base-content gap-1.5 rounded-lg border font-medium shadow-none"
                  onClick={handlePickFolderForRule}
                >
                  <Icon name={I.FOLDER_OPEN} size="xs" />
                  <span>配置目录规则备注</span>
                </button>
              </div>

              {Object.keys(folderRulesMap.value).length > 0 && (
                <div class="flex flex-wrap gap-1.5">
                  {Object.entries(folderRulesMap.value).map(([cid, rule]) => {
                    const name = folderPathResolver.getCached(cid)?.name || `#${cid}`
                    const tags: string[] = []
                    if (rule.mode)
                      tags.push(rule.mode)
                    if (rule.notJunk)
                      tags.push('白名单')
                    if (rule.dedupe === 'protect')
                      tags.push('保护区')
                    else if (rule.dedupe === 'prefer')
                      tags.push('优先保留')
                    else if (rule.dedupe === 'temp')
                      tags.push('临时区')
                    if (rule.rot !== undefined)
                      tags.push(`${rule.rot}°`)
                    if (rule.skipIntro !== undefined)
                      tags.push(`跳片头${rule.skipIntro}s`)
                    if (rule.compress)
                      tags.push(`压片:${rule.compress}`)
                    if (rule.actor)
                      tags.push(rule.actor)
                    return (
                      <button
                        key={cid}
                        type="button"
                        class="pref-surface-3 text-base-content inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] hover:opacity-85"
                        onClick={() => loadFolderRuleIntoEditor(cid, name)}
                      >
                        <span class="max-w-28 truncate font-medium">{name}</span>
                        {tags.length > 0 && (
                          <span class="pref-text-subtle text-[10px]">
                            (
                            {tags.join(' · ')}
                            )
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}

              {editingRuleCid.value && (
                <div class="pref-surface-3 flex flex-col gap-2 rounded-lg border p-2.5 text-xs">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-base-content truncate font-medium">
                      编辑目录规则：
                      {editingRuleName.value}
                    </span>
                    <button
                      type="button"
                      class="pref-text-subtle hover:text-base-content text-[11px]"
                      onClick={() => { editingRuleCid.value = '' }}
                    >
                      收起
                    </button>
                  </div>
                  <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label class="flex flex-col gap-1">
                      <span class="pref-text-subtle text-[11px]">刮削 / 归类模式</span>
                      <select
                        class="select select-xs select-bordered w-full"
                        value={editingRuleMode.value}
                        onChange={event => editingRuleMode.value = (event.target as HTMLSelectElement).value as FolderRuleMode | ''}
                      >
                        <option value="">默认（继承系统配置）</option>
                        <option value="cinema">院线影视（cinema）</option>
                        <option value="av">番号影视（av）</option>
                        <option value="collection">强制归拢为合集（collection）</option>
                        <option value="ignore">忽略索引（ignore）</option>
                      </select>
                    </label>
                    <label class="flex flex-col gap-1">
                      <span class="pref-text-subtle text-[11px]">关联演员（可选）</span>
                      <input
                        type="text"
                        class="input input-xs input-bordered w-full"
                        placeholder="如：城先梨乃"
                        value={editingRuleActor.value}
                        onInput={event => editingRuleActor.value = (event.target as HTMLInputElement).value}
                      />
                    </label>
                    <label class="flex flex-col gap-1">
                      <span class="pref-text-subtle text-[11px]">合集标题（可选）</span>
                      <input
                        type="text"
                        class="input input-xs input-bordered w-full"
                        placeholder="留空则使用目录原名"
                        value={editingRuleTitle.value}
                        onInput={event => editingRuleTitle.value = (event.target as HTMLInputElement).value}
                      />
                    </label>
                    <label class="flex items-center gap-2 self-end pb-1">
                      <input
                        type="checkbox"
                        class="checkbox checkbox-xs checkbox-primary"
                        checked={editingRuleNotJunk.value}
                        onChange={event => editingRuleNotJunk.value = (event.target as HTMLInputElement).checked}
                      />
                      <span class="text-base-content text-[11px]">加入清理白名单（notJunk）</span>
                    </label>
                  </div>
                  <label class="flex flex-col gap-1">
                    <span class="pref-text-subtle text-[11px]">合集简介（可选）</span>
                    <input
                      type="text"
                      class="input input-xs input-bordered w-full"
                      placeholder="写入 115 文件夹备注（无损保留原手写文字）"
                      value={editingRuleOverview.value}
                      onInput={event => editingRuleOverview.value = (event.target as HTMLInputElement).value}
                    />
                  </label>
                  <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label class="flex flex-col gap-1">
                      <span class="pref-text-subtle text-[11px]">去重区域策略</span>
                      <select
                        class="select select-xs select-bordered w-full"
                        value={editingRuleDedupe.value}
                        onChange={event => editingRuleDedupe.value = (event.target as HTMLSelectElement).value as FolderDedupePolicy | ''}
                      >
                        <option value="">默认（按体积与时间评分）</option>
                        <option value="protect">保护区（永不自动勾选删除）</option>
                        <option value="prefer">优先保留（同组优先保留）</option>
                        <option value="temp">临时区（同组优先淘汰）</option>
                      </select>
                    </label>
                    <label class="flex flex-col gap-1">
                      <span class="pref-text-subtle text-[11px]">压片策略（video-compressor）</span>
                      <select
                        class="select select-xs select-bordered w-full"
                        value={editingRuleCompress.value}
                        onChange={event => editingRuleCompress.value = (event.target as HTMLSelectElement).value as FolderCompressPolicy | ''}
                      >
                        <option value="">默认（跟随全局预设）</option>
                        <option value="skip">跳过压制（原盘典藏）</option>
                        <option value="L1">L1 平衡压制</option>
                        <option value="L2">L2 紧凑压制</option>
                      </select>
                    </label>
                    <label class="flex flex-col gap-1">
                      <span class="pref-text-subtle text-[11px]">目录默认旋转角度</span>
                      <select
                        class="select select-xs select-bordered w-full"
                        value={editingRuleRot.value}
                        onChange={event => editingRuleRot.value = (event.target as HTMLSelectElement).value}
                      >
                        <option value="">默认（0°）</option>
                        <option value="90">顺时针 90°</option>
                        <option value="180">旋转 180°</option>
                        <option value="270">顺时针 270°</option>
                        <option value="-90">逆时针 90°（-90°）</option>
                      </select>
                    </label>
                    <label class="flex flex-col gap-1">
                      <span class="pref-text-subtle text-[11px]">自动跳过片头（秒，可选）</span>
                      <input
                        type="number"
                        min="0"
                        max="7200"
                        class="input input-xs input-bordered w-full"
                        placeholder="0 表示不跳过"
                        value={editingRuleSkipIntro.value}
                        onInput={event => editingRuleSkipIntro.value = (event.target as HTMLInputElement).value}
                      />
                    </label>
                  </div>
                  <div class="flex items-center justify-end gap-2 pt-0.5">
                    <button
                      type="button"
                      class="btn btn-xs btn-ghost text-error"
                      disabled={editingRuleSaving.value}
                      onClick={() => handleSaveFolderRule(true)}
                    >
                      清除规则
                    </button>
                    <button
                      type="button"
                      class="btn btn-xs btn-primary"
                      disabled={editingRuleSaving.value}
                      onClick={() => handleSaveFolderRule(false)}
                    >
                      {editingRuleSaving.value ? '写入中…' : '保存并写入 115 备注'}
                    </button>
                  </div>
                </div>
              )}

              {cloudSyncStatus.value && (
                <p
                  class={[
                    'text-[11px] leading-4',
                    cloudSyncStatus.value.kind === 'error'
                      ? 'text-error'
                      : cloudSyncStatus.value.kind === 'info'
                        ? 'text-info'
                        : 'text-success',
                  ]}
                >
                  {cloudSyncStatus.value.text}
                </p>
              )}
            </div>
          </Card>

          <Card
            title="本地 MCP 桥接"
            hint="连接本机 mcp-115 服务"
            icon={I.PLAYER_CORE}
            v-slots={{
              extra: () => (
                <a
                  href="https://amasun.github.io/115master/#/?id=mcp"
                  target="_blank"
                  rel="noreferrer"
                  class="text-primary shrink-0 text-[11px] font-medium hover:underline"
                >
                  使用教程
                </a>
              ),
            }}
          >
            <div class="flex flex-col gap-3">
              <SettingToggle
                icon={I.PLAYLIST}
                label="启用本地 MCP 桥接"
                description="开启后自动向本机 mcp-115 同步 115 登录态与影视库刮削索引（演员/曾用名/番号），供 AI 结合原生数据整理网盘（在 U1/U2/影视库设置中均生效）"
                modelValue={enableMcpBridge.value}
                onUpdate:modelValue={(value) => {
                  enableMcpBridge.value = value
                  if (value)
                    void refreshMcpStatus()
                }}
              />

              <div class="pref-surface-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs">
                <div class="flex items-center gap-2">
                  <span class="text-base-content/80 font-medium">桥接端口</span>
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    class="input input-xs input-bordered bg-base-100/80 w-24 rounded-lg tabular-nums"
                    value={mcpBridgePort.value}
                    onChange={(event) => {
                      const raw = Number((event.target as HTMLInputElement).value)
                      mcpBridgePort.value = normalizeMcpBridgePort(raw || DEFAULT_MCP_BRIDGE_PORT)
                    }}
                  />
                </div>
                <span
                  class={[
                    'rounded-full px-2 py-0.5 text-[11px] font-medium',
                    mcpStatus.value === 'online'
                      ? 'bg-success/15 text-success'
                      : mcpStatus.value === 'offline'
                        ? 'bg-error/15 text-error'
                        : 'bg-base-content/10 text-base-content/70',
                  ]}
                >
                  {mcpStatus.value === 'online'
                    ? '已连接'
                    : mcpStatus.value === 'offline'
                      ? '未启动'
                      : mcpStatus.value === 'checking'
                        ? '检测中...'
                        : '待检测'}
                </span>
              </div>

              <div class="flex flex-wrap gap-2">
                <button
                  type="button"
                  class="btn btn-xs pref-surface-2-interactive text-base-content flex-1 gap-1.5 rounded-lg border font-medium shadow-none"
                  disabled={mcpStatus.value === 'checking' || mcpSyncing.value || mcpLaunching.value}
                  onClick={() => void refreshMcpStatus()}
                >
                  <Icon name={I.RESTART} size="xs" />
                  <span>检测连接</span>
                </button>
                {mcpStatus.value !== 'online' && (
                  <button
                    type="button"
                    class="btn btn-xs btn-secondary flex-1 gap-1.5 rounded-lg font-medium shadow-none"
                    disabled={mcpLaunching.value || mcpSyncing.value}
                    onClick={() => void handleLaunchMcpBridge()}
                  >
                    <Icon name={I.PLAYER_CORE} size="xs" />
                    <span>{mcpLaunching.value ? '唤起中...' : '一键拉起本地 MCP'}</span>
                  </button>
                )}
                <button
                  type="button"
                  class="btn btn-xs btn-primary flex-1 gap-1.5 rounded-lg font-medium shadow-none"
                  disabled={mcpSyncing.value || mcpLaunching.value}
                  onClick={() => void handleSyncMcpNow()}
                >
                  <Icon name={I.EXPORT} size="xs" />
                  <span>{mcpSyncing.value ? '同步中...' : '立即同步 Cookie 与索引'}</span>
                </button>
              </div>

              <div class="pref-surface-2 text-base-content/70 rounded-lg border px-3 py-2 text-[11px] leading-5">
                <p class="text-base-content/90 font-medium">3 步快速上手：</p>
                <p>1. 首次使用在本机运行一次 `tools/mcp-115/install-protocol-*` 注册 `mcp115://` 协议（或在 AI 客户端配置 `server.mjs`）；</p>
                <p>2. 打开上方开关，未启动时可直接点「一键拉起本地 MCP」，再点「立即同步 Cookie 与索引」；</p>
                <p>3. 直接对 AI 下达指令（如「查出某演员全部作品并归集到同一目录」），删除操作默认先预览且仅移入回收站。</p>
              </div>

              {mcpStatusDetail.value && (
                <p
                  class={[
                    'text-[11px] leading-4',
                    mcpStatus.value === 'offline' ? 'text-error' : 'text-base-content/70',
                  ]}
                >
                  {mcpStatusDetail.value}
                </p>
              )}
            </div>
          </Card>

          <Card
            title={t('pref.card.about')}
            hint={GM_info.script.name}
            icon={I.ABOUT}
            v-slots={{
              extra: () => (
                <span class="pref-surface-2 pref-text-muted shrink-0 rounded-md border px-2 py-0.5 text-xs font-medium tabular-nums">
                  {`v${PKG.version}`}
                </span>
              ),
            }}
          >
            <div class="flex gap-2">
              {aboutLink('https://amasun.github.io/115master/', I.DOCUMENT, t('pref.about.docs'))}
              {aboutLink('https://github.com/amasun/115master', I.GITHUB, t('pref.about.github'))}
              {aboutLink('https://github.com/amasun', I.SPONSOR, t('pref.about.sponsor'))}
            </div>
          </Card>
        </div>
      </div>
    )
  },
})

export default PreferencesContent
