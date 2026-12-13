import type { PropType } from 'vue'
import type { IconValue } from '@/icons'
import type { VideoCoverCacheStats } from '@/utils/cache/videoCoverCache'
import type { IndexRootCategory, LocaleSetting, PlayerOpenMode, ScrapeLanguageSetting } from '@/utils/userSettings'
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
  importInspectedBackup,
  inspectBackupFile,
  pruneOrphanScrapeCache,
} from '@/utils/cacheBackup'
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
    const scrapeLanguage = useUserSetting('scrapeLanguage')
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

    onMounted(() => {
      void refreshCoverStats()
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
      backupStatus.value = { kind: 'info', text: t('pref.backup.preparing') }
      try {
        const { blob, filename, sizeBytes, stats } = await exportCacheArchive({
          includeCustomMedia: exportIncludeCustomMedia.value,
          includePosterThumbs: exportIncludePosterThumbs.value,
          onProgress: (text) => {
            backupStatus.value = { kind: 'info', text }
          },
        })
        downloadCacheArchiveFile(blob, filename)
        const mediaParts: string[] = []
        if (stats.customCoverCount > 0 || stats.customAvatarCount > 0)
          mediaParts.push(`自定义媒体 ${stats.customCoverCount + stats.customAvatarCount}`)
        if (stats.posterThumbCount > 0)
          mediaParts.push(`缩略图 ${stats.posterThumbCount}`)
        const mediaSuffix = mediaParts.length > 0 ? ` · ${mediaParts.join(' · ')}` : ''
        backupStatus.value = {
          kind: 'success',
          text: `已导出 ${filename}：视频 ${stats.videoCount} · JAV ${stats.javMetaCount} · 院线 ${stats.cinemaMetaCount} · 目录 ${stats.folderPathCount}${mediaSuffix} (${format.fileSize(sizeBytes)})`,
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
              {/* 刮削元数据语言 */}
              <label class="pref-surface-2 flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5" for="scrape-language-select">
                <div class="flex min-w-0 flex-col">
                  <span class="text-base-content text-xs font-medium">{t('pref.scrapeLang')}</span>
                  <span class="pref-text-subtle text-[11px] leading-4">{t('pref.scrapeLangHint')}</span>
                </div>
                <select
                  id="scrape-language-select"
                  aria-label={t('pref.scrapeLang')}
                  class="select select-bordered select-xs pref-input-2 w-32 shrink-0 rounded-lg"
                  value={scrapeLanguage.value}
                  onChange={event => scrapeLanguage.value = (event.target as HTMLSelectElement).value as ScrapeLanguageSetting}
                >
                  {SUPPORTED_LOCALES.map(item => (
                    <option key={item.code} value={item.code}>{item.nativeLabel}</option>
                  ))}
                  <option value="follow">{t('pref.scrapeLang.follow')}</option>
                </select>
              </label>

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
              <label class="text-base-content/90 flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  class="checkbox checkbox-xs"
                  checked={exportIncludeCustomMedia.value}
                  onChange={event => exportIncludeCustomMedia.value = (event.target as HTMLInputElement).checked}
                />
                <span>{t('pref.backup.includeMedia')}</span>
              </label>
              <label class="text-base-content/90 flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  class="checkbox checkbox-xs"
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
