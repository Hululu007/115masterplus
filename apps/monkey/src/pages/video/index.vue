<template>
  <div
    data-video-page
    data-theme="dark"
    :data-theatre="preferences.theatre"
    :data-fullscreen="isFullscreen"
    :class="[
      styles.container.main,
      props.overlay ? styles.container.mainOverlay : styles.container.mainStandalone,
      !props.overlay && !isViewportFill && '[scrollbar-gutter:stable]',
      isViewportFill && styles.container.mainTheatre,
      isFullscreen && styles.container.mainFullscreen,
    ]"
  >
    <!-- 主内容区域 -->
    <div
      :class="[
        styles.container.pageMain,
        props.overlay ? styles.container.pageMainOverlay : styles.container.pageMainStandalone,
        isViewportFill && (props.overlay ? styles.container.pageMainOverlayTheatre : styles.container.pageMainTheatre),
      ]"
    >
      <div
        class="flex w-full flex-col"
        :class="[
          !props.overlay && 'video-cinema-shell video-cinema-shell--expanded',
          !props.overlay && !isViewportFill && 'gap-2.5',
          !props.overlay && isViewportFill && 'gap-0',
        ]"
      >
        <div
          v-if="!props.overlay && !isViewportFill && (standaloneCode || standaloneTitle)"
          data-standalone-video-header
          class="flex items-start justify-between gap-3 px-1"
        >
          <div class="min-w-0 flex-1">
            <div class="flex min-w-0 items-center gap-2">
              <span
                v-if="standaloneCode"
                class="shrink-0 rounded-md bg-white/15 px-2 py-0.5 font-mono text-xs font-semibold tracking-wide text-white"
              >
                {{ standaloneCode }}
              </span>
              <h1
                v-if="standaloneTitle"
                class="min-w-0 truncate text-sm font-semibold text-white/95 sm:text-base"
                :title="standaloneTitle"
              >
                {{ standaloneTitle }}
              </h1>
            </div>
            <p
              v-if="standaloneMetaSub"
              class="mt-0.5 truncate text-xs text-white/60"
              :title="standaloneMetaSub"
            >
              {{ standaloneMetaSub }}
            </p>
          </div>
          <Button
            v-if="activeMediaKey"
            size="xs"
            variant="ghost"
            data-video-open-detail
            class="shrink-0 gap-1 rounded-full bg-white/10 px-3 text-xs text-white/90 hover:bg-white/20 hover:text-white"
            title="查看作品详情页"
            @click="handleOpenDetail(activeMediaKey)"
          >
            <Icon :name="I.TOAST_INFO" class="size-3.5" />
            <span>作品详情</span>
          </Button>
        </div>

        <div
          class="flex w-full items-stretch"
          :class="[
            !props.overlay && 'video-cinema-card bg-black',
            !props.overlay && isViewportFill && 'video-cinema-card--expanded h-screen',
          ]"
        >
          <div
            data-app-video-player
            data-video-player-shell
            :class="[
              styles.player.container,
              !isViewportFill && (props.overlay ? styles.player.containerOverlay : styles.player.containerStandalone),
              isViewportFill && (props.overlay ? styles.player.containerOverlayTheatre : styles.player.containerTheatre),
            ]"
          >
            <!-- 视频播放器 -->
            <XPlayer
              ref="xplayerRef"
              v-model:show-playlist="preferences.showPlaylist"
              v-model:theatre="preferences.theatre"
              v-model:volume="preferences.volume"
              v-model:muted="preferences.muted"
              v-model:playback-rate="preferences.playbackRate"
              v-model:quality="preferences.quality"
              v-model:auto-load-thumbnails="preferences.autoLoadThumbnails"
              v-model:disabled-h-d-r="preferences.disabledHDR"
              v-model:thumbnails-sampling-interval="
                preferences.thumbnailsSamplingInterval
              "
              v-model:auto-play="preferences.autoPlay"
              v-model:auto-load-subtitle="preferences.autoLoadSubtitle"
              v-model:shortcuts-preference="preferences.shortcutsPreference"
              v-model:long-press-playback-rate="preferences.longPressPlaybackRate"
              v-model:seek-seconds="preferences.seekSeconds"
              v-model:high-speed-seek-seconds="preferences.highSpeedSeekSeconds"
              v-model:percentage-seek="preferences.percentageSeek"
              :class="[styles.player.video]"
              :style="{
                aspectRatio,
              }"
              :sources="DataVideoSources.list"
              :subtitles="DataSubtitles.state"
              :last-time="DataHistory.lastTime.value"
              :subtitles-loading="DataSubtitles.isLoading"
              :subtitles-ready="DataSubtitles.isReady"
              :shortcuts-ext="extShortcuts"
              :has-previous="hasPrevious"
              :has-next="hasNext"
              :on-thumbnail-request="onThumbnailRequest"
              :on-subtitle-change="handleSubtitleChange"
              :on-timeupdate="handleTimeupdate"
              :on-seeking="handleSeek"
              :on-seeked="handleSeek"
              :on-canplay="handleStartAutoBuffer"
              :on-ended="handleVideoEnded"
              :markers="DataMarkers.markers.value"
              :marker-storage-mode="DataMarkers.storageMode.value"
              :initial-segment-only-mode="initialMarkersOnly"
              @play-previous="playPrevious"
              @play-next="playNext"
              @marker-add="DataMarkers.add"
              @marker-update="DataMarkers.update"
              @marker-remove="DataMarkers.remove"
            >
              <template #headerLeft="{ ctx }">
                <HeaderInfo
                  :file-info="DataFileInfo"
                  :playlist="DataPlaylist"
                  :ctx="ctx"
                >
                  <FileActionMenu :actions="FileActions" :ctx="ctx" />
                </HeaderInfo>
              </template>
              <template #headerRight="{ ctx }">
                <div class="flex items-center gap-1.5">
                  <div v-if="isWindows && DataFileInfo.isReady" class="x-player-header-group">
                    <!-- Windows MPV 播放按钮 -->
                    <Button
                      variant="ghost"
                      shape="circle"
                      :class="styles.controls.btn.root"
                      :title="getActionNameTip(ctx, 'MPV 播放', 'playWithMPV')"
                      @click="handleLocalPlay('mpv')"
                    >
                      <Icon
                        :name="I.WINDOW"
                        :class="styles.controls.btn.icon"
                      />
                    </Button>
                  </div>

                  <div v-if="isMac && DataFileInfo.isReady" class="x-player-header-group">
                    <!-- IINA 播放按钮 -->
                    <Button
                      variant="ghost"
                      shape="circle"
                      :class="styles.controls.btn.root"
                      :title="getActionNameTip(ctx, 'IINA 播放', 'playWithIINA')"
                      @click="handleLocalPlay('iina')"
                    >
                      <img
                        :class="styles.controls.iinaIcon"
                        :src="iinaIcon"
                        alt="IINA"
                      >
                    </Button>
                  </div>

                  <div v-if="activeMediaKey" class="x-player-header-group">
                    <!-- 作品详情页 -->
                    <Button
                      variant="ghost"
                      shape="circle"
                      :class="styles.controls.btn.root"
                      aria-label="作品详情"
                      title="查看作品详情页"
                      @click="handleOpenDetail(activeMediaKey)"
                    >
                      <Icon
                        :name="I.TOAST_INFO"
                        :class="styles.controls.btn.icon"
                      />
                    </Button>
                  </div>

                  <div class="x-player-header-group">
                    <!-- 播放列表切换按钮 -->
                    <Button
                      variant="ghost"
                      shape="circle"
                      :class="styles.controls.btn.root"
                      aria-label="播放列表"
                      data-app-playlist-trigger
                      :title="getActionNameTip(ctx, '播放列表', 'toggleShowSider')"
                      @click="togglePlaylist"
                    >
                      <Icon
                        :name="I.PLAYLIST"
                        :class="styles.controls.btn.icon"
                      />
                    </Button>
                  </div>

                  <div v-if="props.overlay" class="x-player-header-group">
                    <!-- 独立页打开 -->
                    <Button
                      variant="ghost"
                      shape="circle"
                      :class="styles.controls.btn.root"
                      aria-label="独立页打开"
                      title="在独立播放页打开"
                      @click="openStandalonePlayer"
                    >
                      <Icon
                        :name="I.EXPORT"
                        :class="styles.controls.btn.icon"
                      />
                    </Button>
                    <!-- 关闭浮窗播放器 -->
                    <Button
                      variant="ghost"
                      shape="circle"
                      :class="styles.controls.btn.root"
                      aria-label="关闭播放器"
                      title="关闭并返回影院 (Esc)"
                      @click="emit('close')"
                    >
                      <Icon
                        :name="I.CLOSE"
                        :class="styles.controls.btn.icon"
                      />
                    </Button>
                  </div>
                </div>
              </template>
            </XPlayer>
          </div>

          <!-- 桌面端：内联侧边播放列表（压缩画面宽度，不遮挡画面） -->
          <Transition name="app-playlist-side">
            <aside
              v-if="sm && preferences.showPlaylist"
              :class="styles.playlistSide"
              data-app-playlist-side
              data-app-xplayer-shortcuts
            >
              <div :class="styles.playlistSideInner">
                <Playlist
                  :pick-code="params.pickCode.value"
                  :playlist="DataPlaylist"
                  :media-key-map="pickCodeToMediaKeyMap"
                  @play="handleChangeVideo"
                  @close="handleClosePlaylist"
                  @open-detail="handleOpenDetail"
                />
              </div>
            </aside>
          </Transition>
        </div>
      </div>
    </div>

    <!-- 页面下方内容 -->
    <div v-if="(hasMarkers || showMovieInfo) && !isFullscreen" :class="props.overlay ? styles.container.pageFlowOverlay : styles.container.pageFlow">
      <!-- 视频打点卡片区 -->
      <MarkerSection
        v-if="hasMarkers"
        :markers="DataMarkers.markers.value"
        :segment-only-mode="Boolean(xplayerRef?.segmentOnlyMode)"
        :thumbnails-ready="DataThumbnails.isInited.value"
        :on-thumbnail-request="onThumbnailRequest"
        @seek="(m) => xplayerRef?.seekToMarker(m)"
        @mark-in="() => xplayerRef?.markInAtCurrentTime()"
        @mark-out="() => xplayerRef?.markOutAtCurrentTime()"
        @set-start="(id) => xplayerRef?.setMarkerStartAtCurrentTime(id)"
        @set-end="(id) => xplayerRef?.setMarkerEndAtCurrentTime(id)"
        @clear-end="(id) => xplayerRef?.clearMarkerEnd(id)"
        @update="DataMarkers.update"
        @remove="DataMarkers.remove"
        @toggle-segment-only="() => xplayerRef?.toggleSegmentOnlyMode()"
      />
      <!-- 电影信息 -->
      <MovieInfo v-if="showMovieInfo" :movie-infos="DataMovieInfo" />
    </div>

    <!-- 移动端：底部抽屉播放列表 -->
    <Drawer
      v-if="!sm"
      v-model:open="preferences.showPlaylist"
      label="播放列表"
      placement="bottom"
      size="md"
      overlay-handle
      class="app-playlist-drawer"
      data-app-xplayer-shortcuts
    >
      <Playlist
        :pick-code="params.pickCode.value"
        :playlist="DataPlaylist"
        :media-key-map="pickCodeToMediaKeyMap"
        @play="handleChangeVideo"
        @close="handleClosePlaylist"
        @open-detail="handleOpenDetail"
      />
    </Drawer>
  </div>
</template>

<script setup lang="ts">
import type { Share } from '@115master/drive115'
import type { FileActionMenuTypes } from './components/FileActionMenu'
import type {
  ActionKey,
  ActionKeyBindings,
  ActionMap,
  ShortcutsExt,
} from '@/components/XPlayer/components/Shortcuts/shortcuts.types'
import type { PlayerContext } from '@/components/XPlayer/hooks/usePlayerProvide'
import type XPlayerInstance from '@/components/XPlayer/index.vue'
import type { Subtitle, ThumbnailRequest } from '@/components/XPlayer/types'
import { Button, Drawer } from '@115master/ui'
import { format } from '@115master/utils'
import { breakpointsTailwind, useBreakpoints, useEventListener, useThrottleFn, useTitle } from '@vueuse/core'
import { cloneDeep } from 'lodash'
import { computed, h, nextTick, onMounted, ref, shallowRef, toValue, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import iinaIcon from '@/assets/icons/iina-icon.png'
import { useToast } from '@/components'
import { ACTION_GROUPS } from '@/components/XPlayer/components/Shortcuts/shortcuts.const'
import XPlayer from '@/components/XPlayer/index.vue'
import { controlStyles } from '@/components/XPlayer/styles/common'
import { formatTime } from '@/components/XPlayer/utils/time'
import { useMoveAction } from '@/hooks/useDriveAction/useMoveAction'
import { useLockFn } from '@/hooks/useLockFn'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { broadcastFilesStarSync } from '@/store/mediaLibrary/createLibraryMutations'
import { subtitlePreference } from '@/utils/cache/subtitlePreference'
import { clsx } from '@/utils/clsx'
import { drive115 } from '@/utils/drive115Instance'
import { enqueueBackgroundDriveTask } from '@/utils/driveBackgroundQueue'
import { folderPathResolver } from '@/utils/driveFolderPath'
import { getAvNumber } from '@/utils/getNumber'
import { appLogger } from '@/utils/logger'
import { recordWatchHistoryToStorage, resolveEffectiveFolderRule } from '@/utils/mediaIndex'
import { readStoredVideoMetaMap, VIDEO_META_UPDATED_EVENT } from '@/utils/mediaIndex/videoMeta'
import { isMac, isWindows } from '@/utils/platform'
import { goToPlayer } from '@/utils/route'
import { useUserSetting } from '@/utils/userSettings'
import { webLinkIINA, webLinkWindowsMpv } from '@/utils/weblink'
import { FileActionMenu } from './components/FileActionMenu'
import HeaderInfo from './components/HeaderInfo/index.vue'
import MovieInfo from './components/MovieInfo/index.vue'
import Playlist from './components/Playlist/index.vue'
import MarkerSection from './components/Playlist/MarkerSection.vue'
import { useDataFileInfo } from './data/useDataFileInfo'
import { useDataHistory } from './data/useDataHistory'
import { useMark } from './data/useDataMark'
import { useDataMarkers } from './data/useDataMarkers'
import { useDataMovieInfo } from './data/useDataMovieInfo'
import { useDataPlaylist } from './data/useDataPlaylist'
import { useParamsVideoPage } from './data/useParamsVideoPage'
import { usePreferences } from './data/usePreferences'
import { useDataSubtitles } from './data/useSubtitlesData'
import { useDataThumbnails } from './data/useThumbnails'
import { useDataVideoSources } from './data/useVideoSource'
import './styles/cinemaStage.css'

const props = defineProps<{
  pickCode?: string
  overlay?: boolean
  startTime?: number
  markersOnly?: boolean
}>()

const emit = defineEmits<{
  close: []
  selectPickCode: [pickCode: string]
  openDetail: [mediaKey: string]
}>()

const styles = clsx({
  // 容器样式
  container: {
    main: [
      'flex flex-col items-center',
      'text-base-content bg-black',
      'relative',
    ],
    mainStandalone: 'min-h-screen gap-5',
    mainOverlay: 'min-h-0 w-full gap-0',
    mainTheatre: 'w-full bg-black',
    mainFullscreen: 'h-screen min-h-0 gap-0 overflow-hidden bg-black',
    pageMain: [
      'relative flex w-full items-center justify-center overflow-hidden',
      'bg-black',
    ],
    pageMainStandalone: 'min-h-screen bg-black px-2 py-5 sm:px-5 sm:py-6',
    pageMainOverlay: 'min-h-0 w-full bg-black p-0',
    pageMainTheatre: 'h-screen min-h-0 bg-black p-0!',
    pageMainOverlayTheatre: 'h-dvh min-h-0 w-full bg-black p-0!',
    pageFlow: 'flex w-full flex-col gap-8 bg-black px-6 py-8 xl:px-36',
    pageFlowOverlay: 'flex w-full flex-col gap-6 bg-[#121215] px-5 py-5 sm:px-8 sm:py-6',
  },
  // 播放器样式
  player: {
    container: [
      'relative flex aspect-video min-w-0 flex-1',
      'items-center justify-center overflow-hidden',
    ],
    containerStandalone: 'aspect-video max-w-none rounded-none',
    containerOverlay: 'aspect-video max-w-none rounded-none',
    containerTheatre: '[aspect-ratio:auto] h-screen max-w-none rounded-none',
    containerOverlayTheatre: '[aspect-ratio:auto] h-dvh max-w-none rounded-none',
    video: 'absolute m-auto h-full w-full overflow-hidden',
  },
  // 侧边播放列表面板（桌面端）：内层绝对定位锁定为父级拉伸高度，避免长列表撑高页面
  // 并避免宽度过渡期间内部排版重排
  playlistSide: [
    'relative hidden max-h-screen min-h-0 w-[22rem] shrink-0 self-stretch overflow-hidden',
    'border-white/10 bg-[#121215] sm:block sm:border-l',
  ],
  playlistSideInner: 'absolute inset-y-0 left-0 w-[22rem] overflow-hidden',
  // 控制样式
  controls: {
    btn: controlStyles.btn,
    iinaIcon: 'size-5 contrast-200 grayscale invert',
  },
})

/** 播放列表位置 */
const sm = useBreakpoints(breakpointsTailwind).greaterOrEqual('sm')

/** 日志 */
const logger = appLogger.sub('Video')
/** 播放器 Ref */
const xplayerRef = ref<InstanceType<typeof XPlayerInstance>>()
/** 偏好设置 */
const preferences = usePreferences()
/** 浏览器全屏状态 */
const isFullscreen = shallowRef(typeof document !== 'undefined' && Boolean(document.fullscreenElement))
function updateFullscreenState() {
  isFullscreen.value = Boolean(document.fullscreenElement)
}
if (typeof document !== 'undefined') {
  useEventListener(document, 'fullscreenchange', updateFullscreenState)
  useEventListener(document, 'webkitfullscreenchange', updateFullscreenState)
  useEventListener(document, 'mozfullscreenchange', updateFullscreenState)
  useEventListener(document, 'MSFullscreenChange', updateFullscreenState)
}
/** 是否铺满视口（全屏或剧院模式） */
const isViewportFill = computed(() => isFullscreen.value || preferences.value.theatre)
/** 播放页影片详情开关 */
const showMovieInfo = useUserSetting('enablePlayerMovieInfo')
/** 参数 */
const route = useRoute()
const router = useRouter()
const initialMarkersOnly = computed(() => {
  if (props.markersOnly)
    return true
  const raw = route.query.markers_only
  const flag = Array.isArray(raw) ? raw[0] : raw
  return flag === '1' || flag === 'true'
})
const params = useParamsVideoPage(() => props.pickCode)
/** 视频源 */
const DataVideoSources = useDataVideoSources()
/** 缩略图 */
const DataThumbnails = useDataThumbnails(preferences)
/** 字幕 */
const DataSubtitles = useDataSubtitles()
/** 番号信息 */
const DataMovieInfo = useDataMovieInfo()
/** 文件信息 */
const DataFileInfo = useDataFileInfo()
/** 播放列表 */
const DataPlaylist = useDataPlaylist()
/** 历史记录 */
const DataHistory = useDataHistory()
function findLibraryVideoByPickCode(pickCode: string) {
  if (!pickCode)
    return undefined
  try {
    return useMediaLibraryStore().videos.find(video => video.pickCode === pickCode)
  }
  catch {
    return undefined
  }
}

/** 收藏 */
const DataMark = useMark(DataFileInfo, {
  resolveFid: () => {
    const pickCode = toValue(params.pickCode) || DataFileInfo.state.pick_code || ''
    return findLibraryVideoByPickCode(pickCode)?.fid || ''
  },
  resolveInitialStarred: () => {
    const pickCode = toValue(params.pickCode) || DataFileInfo.state.pick_code || ''
    const matched = findLibraryVideoByPickCode(pickCode)
    return matched ? Boolean(matched.starred) : undefined
  },
})
/** 打点 */
const DataMarkers = useDataMarkers(params.pickCode, DataFileInfo)
const hasMarkers = computed(() => DataMarkers.markers.value.length > 0)
/** 移动操作 */
const moveAction = useMoveAction()

function findLibraryEntryByPickCode(pickCode: string) {
  if (!pickCode)
    return undefined
  try {
    return useMediaLibraryStore().entries.find(entry => entry.files.some(file => file.pickCode === pickCode))
  }
  catch {
    return undefined
  }
}

const activeLibraryEntry = computed(() =>
  findLibraryEntryByPickCode(toValue(params.pickCode) || DataFileInfo.state.pick_code || ''),
)
const pickCodeToMediaKeyMap = computed<Map<string, string>>(() => {
  const map = new Map<string, string>()
  try {
    for (const entry of useMediaLibraryStore().entries) {
      for (const file of entry.files) {
        if (file.pickCode && !map.has(file.pickCode))
          map.set(file.pickCode, entry.mediaKey)
      }
    }
  }
  catch {
    // 忽略非 Pinia 环境
  }
  return map
})
const resolvedLibraryMeta = computed(() =>
  activeLibraryEntry.value?.meta
  ?? DataMovieInfo.libraryMetaState.state.value
  ?? null,
)
const activeMediaKey = computed(() =>
  activeLibraryEntry.value?.mediaKey || resolvedLibraryMeta.value?.mediaKey || '',
)

function handleOpenDetail(mediaKey: string) {
  if (!mediaKey)
    return
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {})
  }
  if (props.overlay) {
    emit('openDetail', mediaKey)
    return
  }
  void router.push({ name: 'library-detail', params: { mediaKey } })
}
const standaloneCode = computed(() =>
  activeLibraryEntry.value?.externalId
  || (resolvedLibraryMeta.value?.kind === 'jav' ? resolvedLibraryMeta.value.externalId : '')
  || getAvNumber(DataFileInfo.state.file_name || '')
  || '',
)
const standaloneTitle = computed(() =>
  resolvedLibraryMeta.value?.title
  || DataFileInfo.state.file_name
  || '',
)
const standaloneMetaSub = computed(() => {
  const parts: string[] = []
  const meta = resolvedLibraryMeta.value
  const dateText = meta?.releaseDate
    || (meta?.year ? String(meta.year) : '')
    || ''
  if (dateText)
    parts.push(dateText)

  const actorNames = (meta?.actors ?? []).slice(0, 3).map(actor => actor.name)
  if (actorNames.length > 0)
    parts.push(actorNames.join(' / '))

  return parts.join(' · ')
})

/** 同步影片详情数据（仅使用影视库详情页数据与本地缓存，不再向外部站点重新抓取）。 */
function syncMovieInfo(
  avNumber = getAvNumber(DataFileInfo.state.file_name),
) {
  logger.info('开始同步播放页影片详情', avNumber)

  if (!showMovieInfo.value) {
    DataMovieInfo.clear()
    return
  }

  const pickCode = toValue(params.pickCode) || DataFileInfo.state.pick_code
  const fileName = DataFileInfo.state.file_name || ''
  const playlistPaths = DataPlaylist.state?.path
  const parentFolderName = Array.isArray(playlistPaths) && playlistPaths.length > 0
    ? playlistPaths[playlistPaths.length - 1]?.name
    : undefined
  const entry = findLibraryEntryByPickCode(pickCode)

  if (!entry && !avNumber && !fileName) {
    DataMovieInfo.clear()
    return
  }

  DataMovieInfo.loadLibraryMeta({
    meta: entry?.meta ?? null,
    avNumber: entry?.externalId || avNumber || undefined,
    mediaKey: entry?.mediaKey,
    kind: entry?.kind,
    fileName,
    parentFolderName,
  })
}
/** 是否正在切换视频 */
const changeing = shallowRef(false)
/** 视频尺寸 */
const videoSize = computed(() => {
  return {
    width: Number(DataFileInfo.state?.width) || 1920,
    height: Number(DataFileInfo.state?.height) || 1080,
  }
})
/** 视频比例 */
const videoRatio = computed(() => {
  return videoSize.value.width / videoSize.value.height
})
/** 播放器比例 */
const aspectRatio = computed(() => {
  if (videoRatio.value < 1) {
    return '1/1'
  }

  if (videoRatio.value > 1.78) {
    return '16/10'
  }

  return `${videoSize.value.width} / ${videoSize.value.height}`
})
/** 当前播放列表索引 */
const currentPlaylistIndex = computed(() => {
  if (!DataPlaylist.state || !params.pickCode.value) {
    return -1
  }
  return DataPlaylist.state.data.findIndex(
    item => item.pc === params.pickCode.value,
  )
})
/** 是否有上一集 */
const hasPrevious = computed(() => {
  if (currentPlaylistIndex.value < 0) {
    return undefined
  }
  return currentPlaylistIndex.value > 0
})
/** 是否有下一集 */
const hasNext = computed(() => {
  if (!DataPlaylist.state || currentPlaylistIndex.value < 0) {
    return undefined
  }
  return currentPlaylistIndex.value < DataPlaylist.state.data.length - 1
})

/**
 * 文件动作配置
 */
const FileActions = computed<FileActionMenuTypes.FileAction[]>(() => [
  {
    label: '移动',
    icon: I.MOVE,
    onAction: async (ctx) => {
      // 检查文件信息是否可用
      if (!DataFileInfo.state?.file_id) {
        logger.error('File info not ready')
        return
      }

      logger.info('Starting file move operation:', {
        fileId: DataFileInfo.state.file_id,
        fileName: DataFileInfo.state.file_name,
        parentId: DataFileInfo.state.parent_id,
      })

      /** 当前文件项（移动 API 使用） */
      const fileItem = { fc: 1, fid: DataFileInfo.state.file_id } as Share.Entity.FilesItem
      /** 源目录（移动后 DataFileInfo 会刷新，需提前捕获） */
      const sourceCid = params.cid.value || DataFileInfo.state.parent_id || '0'

      /** 先选择目标目录，关闭弹窗后在后台队列执行移动与列表刷新 */
      const pid = await moveAction.moveDialog(sourceCid)
      if (!pid) {
        return
      }

      const toast = useToast()
      const targetPickCode = params.pickCode.value ?? ''
      toast.info('已加入后台移动，完成后自动更新')
      void enqueueBackgroundDriveTask('移动视频文件', async () => {
        const success = await moveAction.moveCore(pid, [fileItem])
        if (!success)
          return

        await DataFileInfo.execute(0, targetPickCode)
        const newParentId = DataFileInfo.state.parent_id
        if (newParentId) {
          await DataPlaylist.execute(0, newParentId)
          params.cid.value = newParentId
        }
        toast.success('已移动到目标目录')
      })

      /** 显示成功提示 */
      ctx.hud?.show({
        title: '移动成功',
        icon: I.MOVE,
      })
    },
  },
  {
    label: DataMark.isMark.value ? '取消收藏' : '收藏',
    icon: DataMark.isMark.value ? I.STAR_FILL : I.STAR,
    iconColor: DataMark.isMark.value ? 'fav-icon-active' : undefined,
    onAction: async (ctx) => {
      const res = await handleMark()
      if (!res.ok) {
        ctx.hud?.show({
          title: res.error || '收藏失败',
          icon: I.ERROR,
        })
        return
      }
      const title = res.starred ? '已收藏' : '取消收藏'
      const icon = res.starred ? I.STAR_FILL : I.STAR
      const iconClass = res.starred ? 'fav-icon-active' : ''
      ctx.hud?.show({
        title,
        icon,
        iconClass,
      })
    },
  },
])

/** 动作映射 */
const ACTION_MAP: ActionMap = {
  toggleFavorite: {
    name: '收藏',
    group: ACTION_GROUPS.EXTERNAL,
    keydown: async (ctx) => {
      const res = await handleMark()
      if (!res.ok) {
        ctx.hud?.show({
          title: res.error || '收藏失败',
          icon: I.ERROR,
        })
        return
      }
      const title = res.starred ? '已收藏' : '取消收藏'
      const icon = res.starred ? I.STAR_FILL : I.STAR
      const iconClass = res.starred ? 'fav-icon-active' : ''
      ctx.hud?.show({
        title,
        icon,
        iconClass,
      })
    },
  },

  playWithIINA: {
    name: 'IINA 播放',
    group: ACTION_GROUPS.EXTERNAL,
    keydown: (ctx) => {
      handleLocalPlay('iina')
      ctx.hud?.show({
        title: 'IINA 播放',
      })
    },
  },

  playWithMPV: {
    name: 'MPV 播放',
    group: ACTION_GROUPS.EXTERNAL,
    keydown: (ctx) => {
      handleLocalPlay('mpv')
      ctx.hud?.show({
        title: 'MPV 播放',
      })
    },
  },
} satisfies ActionMap
/** 动作键绑定 */
const ACTION_KEY_BINDINGS = {
  toggleFavorite: [],
  playWithIINA: [],
  playWithMPV: [],
} satisfies ActionKeyBindings
/** 外部动作配置 */
const extShortcuts = {
  actionMap: ACTION_MAP,
  actionKeyBindings: ACTION_KEY_BINDINGS,
} satisfies ShortcutsExt

/** 处理字幕变化 */
async function handleSubtitleChange(subtitle: Subtitle | null) {
  // 保存字幕选择
  await subtitlePreference.savePreference(
    params.pickCode.value ?? '',
    subtitle || null,
  )
}

/** 本地播放 */
async function handleLocalPlay(player: LocalPlayer) {
  /*
   * ================================================================================
   * 步骤1：交给本地播放器打开当前视频
   * ================================================================================
   * 目标：macOS 使用 IINA，Windows 使用已注册的 master115-mpv 协议。
   * 数据源：当前 pickCode 对应的临时下载地址和鉴权信息。
   * 操作：
   * 1) 获取当前文件下载信息
   * 2) 按平台播放器生成协议链接
   */
  logger.info('开始打开本地播放器', player)

  if (!params.pickCode.value) {
    throw new Error('pickCode is required')
  }
  const download = await drive115.video.getFileDownloadUrl(params.pickCode.value)
  switch (player) {
    case 'mpv':
      open(webLinkWindowsMpv(download))
      break
    case 'iina':
      xplayerRef.value?.interruptSource()
      setTimeout(() => {
        open(webLinkIINA(download))
      }, 300)
      break
  }
  logger.info('本地播放器打开请求完成', player)
}

async function changeVideo(item: Share.Entity.FilesItem) {
  if (props.overlay) {
    emit('selectPickCode', item.pc)
    return
  }
  changeing.value = true
  goToPlayer({
    pickCode: item.pc,
  })
}

function openStandalonePlayer() {
  const code = params.pickCode.value
  const markersOnly = initialMarkersOnly.value
  emit('close')
  if (code) {
    goToPlayer({ pickCode: code }, false, undefined, { markersOnly })
  }
}

/** 播放器列表切换 */
const handleChangeVideo = useLockFn(changeVideo)

/** 开始自动缓冲缩略图 */
function handleStartAutoBuffer(ctx?: PlayerContext) {
  DataThumbnails.autoBuffer(params.pickCode.value ?? '')
  applyPlaybackMetaOnCanplay(ctx)
}

/** ---------- 视频备注 [115M:VIDEO:v1] 与目录规则：旋转记忆 / 跳片头 ---------- */
const videoMetaVersion = shallowRef(0)

const currentVideoFid = computed(() => {
  const pickCode = toValue(params.pickCode) || DataFileInfo.state.pick_code || ''
  return String(DataFileInfo.state.file_id || findLibraryVideoByPickCode(pickCode)?.fid || '')
})

useEventListener(window, VIDEO_META_UPDATED_EVENT, (event: Event) => {
  const detail = (event as CustomEvent<{ fid?: string }>).detail
  if (!detail?.fid || detail.fid === currentVideoFid.value)
    videoMetaVersion.value += 1
})

const effectivePlaybackMeta = computed(() => {
  void videoMetaVersion.value
  void folderPathResolver.version.value
  const pickCode = toValue(params.pickCode) || DataFileInfo.state.pick_code || ''
  const libVideo = findLibraryVideoByPickCode(pickCode)
  const cid = libVideo?.cid ?? ''
  let folderRule: { rot?: number, skipIntro?: number } | null = null
  if (cid) {
    try {
      folderRule = resolveEffectiveFolderRule(
        cid,
        useMediaLibraryStore().folderRules,
        id => folderPathResolver.getCached(id) ?? undefined,
      ).rule
    }
    catch {
      folderRule = null
    }
  }
  const fid = currentVideoFid.value
  const videoMeta = fid ? readStoredVideoMetaMap()[fid] : undefined
  return {
    fid,
    hasVideoTransform: Boolean(videoMeta && (videoMeta.rot !== undefined || videoMeta.flipX || videoMeta.flipY)),
    rot: videoMeta?.rot ?? folderRule?.rot ?? 0,
    flipX: Boolean(videoMeta?.flipX),
    flipY: Boolean(videoMeta?.flipY),
    skipIntro: videoMeta?.skipIntro ?? folderRule?.skipIntro ?? 0,
  }
})

let appliedTransformKey = ''
let suppressTransformPersist = false
let skipIntroAppliedFor = ''
let transformPersistTimer: ReturnType<typeof setTimeout> | undefined

function applySavedTransform(force = false) {
  const meta = effectivePlaybackMeta.value
  const pickCode = toValue(params.pickCode) || ''
  if (!pickCode || !xplayerRef.value?.setTransform)
    return
  const key = `${pickCode}|${meta.rot}|${meta.flipX}|${meta.flipY}`
  if (!force && appliedTransformKey.startsWith(`${pickCode}|`) && appliedTransformKey === key)
    return
  appliedTransformKey = key
  suppressTransformPersist = true
  xplayerRef.value.setTransform({ rotate: meta.rot, flipX: meta.flipX, flipY: meta.flipY })
  void nextTick(() => {
    suppressTransformPersist = false
  })
}

watch(() => toValue(params.pickCode), () => {
  appliedTransformKey = ''
  skipIntroAppliedFor = ''
  if (transformPersistTimer)
    clearTimeout(transformPersistTimer)
  void nextTick(() => applySavedTransform(true))
})

watch(effectivePlaybackMeta, () => applySavedTransform(), { flush: 'post' })

watch(
  () => [xplayerRef.value?.rotate, xplayerRef.value?.flipX, xplayerRef.value?.flipY] as const,
  ([rot, flipX, flipY]) => {
    if (suppressTransformPersist || rot === undefined)
      return
    const meta = effectivePlaybackMeta.value
    const fid = meta.fid
    if (!fid)
      return
    if (rot === meta.rot && Boolean(flipX) === meta.flipX && Boolean(flipY) === meta.flipY)
      return
    if (transformPersistTimer)
      clearTimeout(transformPersistTimer)
    transformPersistTimer = setTimeout(() => {
      const pickCode = toValue(params.pickCode) || ''
      appliedTransformKey = `${pickCode}|${rot}|${Boolean(flipX)}|${Boolean(flipY)}`
      void useMediaLibraryStore().updateVideoMeta(fid, {
        rot: rot === 0 ? undefined : rot,
        flipX: flipX ? true : undefined,
        flipY: flipY ? true : undefined,
      }).catch(() => {})
    }, 1200)
  },
)

function applyPlaybackMetaOnCanplay(ctx?: PlayerContext) {
  applySavedTransform()
  const pickCode = toValue(params.pickCode) || ''
  const skipIntro = effectivePlaybackMeta.value.skipIntro
  if (!pickCode || skipIntro <= 0 || skipIntroAppliedFor === pickCode)
    return
  skipIntroAppliedFor = pickCode
  const lastTime = DataHistory.lastTime.value ?? 0
  const current = ctx?.playerCore.value?.currentTime ?? 0
  if (lastTime >= skipIntro || current >= skipIntro)
    return
  void ctx?.playerCore.value?.seek(skipIntro)
  try {
    useToast().info(`已按备注自动跳过片头 ${skipIntro} 秒`)
  }
  catch {
    // 忽略无 Toast 环境
  }
}

/** 节流记录本地观看进度 */
const recordPlaybackProgress = useThrottleFn((pickCode: string, time: number, duration?: number) => {
  recordWatchHistoryToStorage({
    pickCode,
    lastTime: Math.floor(time),
    ...(duration && duration > 0 ? { duration: Math.floor(duration) } : {}),
  })
}, 5000)

/** 处理时间更新 */
function handleTimeupdate(ctx: PlayerContext) {
  if (changeing.value) {
    return
  }
  if (!DataHistory.isinit.value) {
    return
  }
  const time = ctx.playerCore.value?.currentTime ?? 0

  if (time <= 0) {
    return
  }
  DataHistory.handleTimeupdate(time)
  if (!params.pickCode.value) {
    throw new Error('pickCode is required')
  }
  recordPlaybackProgress(params.pickCode.value, time, Number(DataFileInfo.state.play_long) || undefined)
  DataPlaylist.updateItemTime(params.pickCode.value, time)
}

/** 处理跳转 */
function handleSeek(ctx: PlayerContext) {
  const time = ctx.playerCore.value?.currentTime ?? 0
  DataHistory.handleSeek(time)
  if (params.pickCode.value && time > 0) {
    const duration = Number(DataFileInfo.state.play_long) || undefined
    recordWatchHistoryToStorage({
      pickCode: params.pickCode.value,
      lastTime: Math.floor(time),
      ...(duration && duration > 0 ? { duration: Math.floor(duration) } : {}),
    })
  }
}

/** 关闭播放列表 */
function handleClosePlaylist() {
  preferences.value.showPlaylist = false
}

/** 切换播放列表 */
function togglePlaylist() {
  preferences.value.showPlaylist = !preferences.value.showPlaylist
}

/** 缩略图请求 */
function onThumbnailRequest(
  o: Parameters<ThumbnailRequest>[0],
): ReturnType<ThumbnailRequest> {
  return DataThumbnails.onThumbnailRequest({
    id: params.pickCode.value ?? '',
    ...o,
  })
}

/** 加载数据 */
async function loadData(isFirst = true) {
  const pickCode = toValue(params.pickCode)
  if (!pickCode) {
    throw new Error('pickCode is required')
  }
  recordWatchHistoryToStorage({ pickCode })
  try {
    await DataHistory.fetch(pickCode)
  }
  catch (error) {
    logger.error(error)
  }

  const propStartSec = typeof props.startTime === 'number' && Number.isFinite(props.startTime) && props.startTime >= 0
    ? Math.floor(props.startTime)
    : null
  const startRaw = Array.isArray(route.query.t) ? route.query.t[0] : route.query.t
  const routeStartSec = startRaw !== undefined && startRaw !== null && startRaw !== '' && Number.isFinite(Number(startRaw)) && Number(startRaw) >= 0
    ? Math.floor(Number(startRaw))
    : null
  const startSec = propStartSec ?? routeStartSec
  if (startSec !== null) {
    DataHistory.lastTime.value = startSec
  }

  const task = []

  task.push(
    DataVideoSources.fetch(pickCode).then(async () => {
      // 初始化缩略图
      await DataThumbnails.initialize(
        pickCode,
        cloneDeep(DataVideoSources.list.value),
        preferences.value.thumbnailsSamplingInterval,
      )
    }),
  )

  task.push(
    // 加载文件信息
    DataFileInfo.execute(0, pickCode).then((res) => {
      const avNumber = getAvNumber(res.file_name)

      params.cid.value = res.parent_id

      recordWatchHistoryToStorage({
        pickCode,
        fid: res.file_id ? String(res.file_id) : undefined,
        name: res.file_name || undefined,
        duration: Number(res.play_long) > 0 ? Number(res.play_long) : undefined,
        lastTime: DataHistory.lastTime.value > 0 ? DataHistory.lastTime.value : undefined,
      })

      // 设置标题
      if (!props.overlay)
        useTitle(DataFileInfo.state.file_name || '')
      // 加载番号信息
      syncMovieInfo(avNumber)
      // 加载字幕
      DataSubtitles.execute(
        0,
        pickCode,
        res.file_name,
        avNumber,
        Number(res.play_long),
      )

      // 加载播放列表（cid 变化时或首次加载）
      if (res.parent_id && (isFirst || params.cid.value !== res.parent_id)) {
        DataPlaylist.execute(0, res.parent_id)
      }
    }),
  )

  return Promise.allSettled(task)
}

/** 处理收藏 */
async function handleMark(): Promise<{ ok: boolean, starred: boolean, error?: string }> {
  const res = await DataMark.toggleMark()
  if (!res.ok) {
    logger.warn('播放页收藏同步失败', res.error)
    return {
      ok: false,
      starred: res.starred,
      error: res.error,
    }
  }

  const pickCode = DataFileInfo.state.pick_code || toValue(params.pickCode) || ''
  if (pickCode) {
    DataPlaylist.updateItemMark(pickCode, res.starred)
  }

  const targetFid = res.fid || (DataFileInfo.state.file_id ? String(DataFileInfo.state.file_id).trim() : '')
  if (!targetFid) {
    return {
      ok: true,
      starred: res.starred,
    }
  }

  let syncedInStore = false
  try {
    const libraryStore = useMediaLibraryStore()
    if (!libraryStore.initialized)
      await libraryStore.init()
    const matchedVideo = libraryStore.videos.find(video => video.fid === targetFid)
      ?? (pickCode ? libraryStore.videos.find(video => video.pickCode === pickCode) : undefined)
    if (matchedVideo) {
      await libraryStore.applyFileStar(matchedVideo.fid, res.starred, { immediatePersist: true })
      syncedInStore = true
    }
  }
  catch {
    // 忽略非 Pinia 环境
  }

  if (!syncedInStore)
    broadcastFilesStarSync([targetFid], res.starred)

  return {
    ok: true,
    starred: res.starred,
  }
}

/**
 * 播放上一集或下一集
 * @param ctx
 * @param dir 方向 -1: 上一集 1: 下一集
 */
async function playPreviousOrNext(ctx: PlayerContext, dir: number) {
  if (!DataPlaylist.state || !params.pickCode.value) {
    return
  }

  const currentIndex = DataPlaylist.state.data.findIndex(
    item => item.pc === params.pickCode.value,
  )

  const nextIndex = currentIndex + dir
  if (nextIndex >= 0 && nextIndex < DataPlaylist.state.data.length) {
    const nextItem = DataPlaylist.state.data[nextIndex]
    handleChangeVideo(nextItem)
    const no = nextIndex + 1
    const len = DataPlaylist.state?.data.length
    const noText = `(${no + 1}/${len})`
    const title = h('div', {
      class: 'text-sm font-semibold',
    }, [
      h('span', {
        class: 'text-lg font-semibold',
      }, nextItem.n),
    ])
    const value = h('div', [
      h(
        'div',
        {
          class: 'flex items-center gap-2',
        },
        [
          h(
            'span',
            {
              class: 'text-xs text-base-content',
            },
            noText,
          ),
          h(
            'span',
            {
              class: 'text-xs text-base-content/70',
            },
            formatTime(nextItem.play_long),
          ),
          h(
            'span',
            {
              class: 'text-xs text-base-content/70',
            },
            format.fileSize(Number(nextItem.s)),
          ),
        ],
      ),

    ])
    const icon = I.PLAYLIST
    ctx.hud?.show({ title, icon, value })
  }
  else {
    ctx.hud?.show({
      title: '没有更多了',
      icon: I.PLAYLIST,
    })
  }
}

/** 播放上一集 */
async function playPrevious(ctx: PlayerContext) {
  playPreviousOrNext(ctx, -1)
}

/** 播放下一集 */
async function playNext(ctx: PlayerContext) {
  playPreviousOrNext(ctx, 1)
}

/** 处理视频播放结束 */
async function handleVideoEnded(ctx: PlayerContext) {
  if (ctx.markers.segmentOnlyMode.value)
    return
  /** 自动播放下一集 */
  if (hasNext.value) {
    await playNext(ctx)
  }
}

/** 获取播放列表按钮提示 */
function getActionNameTip(
  ctx: PlayerContext,
  name: string,
  actionKey: ActionKey,
) {
  const tip = ctx.shortcuts.getShortcutsTip(actionKey)
  return `${name}${tip}`
}

// 挂载
onMounted(async () => {
  if (!props.overlay) {
    try {
      void useMediaLibraryStore().init()
    }
    catch {
      // 忽略非 Pinia 环境
    }
  }
  await loadData()
})

watch(
  [showMovieInfo, () => activeLibraryEntry.value?.meta],
  () => syncMovieInfo(),
)

// 监听路由参数变化，处理浏览器前进/后退
watch(
  () => params.pickCode.value,
  async (newPickCode, oldPickCode) => {
    // 忽略初始加载（oldPickCode 为 undefined）和相同值的情况
    if (!oldPickCode || !newPickCode || newPickCode === oldPickCode) {
      return
    }

    try {
      // 清理旧数据
      DataThumbnails.destory()
      DataVideoSources.clear()
      DataHistory.clear()
      DataSubtitles.clear()
      DataMovieInfo.clear()

      // 重新加载数据
      await nextTick()
      await loadData(false)
    }
    finally {
      changeing.value = false
    }
  },
)
</script>

<style>
.app-playlist-side-enter-active,
.app-playlist-side-leave-active {
  transition:
    width 220ms var(--ui-ease-move),
    opacity 180ms var(--ui-ease-standard),
    border-color 220ms var(--ui-ease-move);
}

.app-playlist-side-enter-from,
.app-playlist-side-leave-to {
  width: 0;
  opacity: 0;
  border-left-color: transparent;
}

@media (prefers-reduced-motion: reduce) {
  .app-playlist-side-enter-active,
  .app-playlist-side-leave-active {
    transition-duration: 0ms;
  }
}
</style>
