<template>
  <div
    ref="rootRef"
    :class="[
      styles.root,
      { [styles.fullscreen]: fullscreen.isFullscreen.value },
    ]"
  >
    <!-- SVG滤镜定义，使用v-html渲染 -->
    <div v-html="videoEnhance.renderFilter.value" />

    <!-- 视频容器 -->
    <div
      ref="playerElementRef"
      :class="styles.videoPlayer"
      :style="[
        transform.transformStyle.value,
        videoEnhance.getFilterStyle.value,
      ]"
    />

    <!-- 播放/暂停动画 -->
    <PlayAnimation />

    <!-- 字幕 -->
    <Subtitle />

    <!-- 视频控制栏 -->
    <Controls>
      <ControlsHeader>
        <template #left>
          <slot name="headerLeft" v-bind="{ ctx }" />
        </template>
        <template #right>
          <slot name="headerRight" v-bind="{ ctx }" />
        </template>
      </ControlsHeader>
      <ControlsMask />
      <ControlsBar />
      <SeekProgressLine />
    </Controls>

    <!-- 状态HUD显示 -->
    <HUD />

    <!-- 自动播放被浏览器策略静音时的一次性恢复提示 -->
    <div
      v-if="playerCore?.isSuspended && !mutedHintDismissed"
      class="pointer-events-auto absolute bottom-16 left-5 z-30 flex items-center gap-1.5 rounded-full border border-white/15 bg-black/75 py-1.5 pr-2 pl-3 text-xs text-white/95 shadow-lg backdrop-blur-md"
    >
      <button
        type="button"
        class="flex cursor-pointer items-center gap-1.5 transition-opacity hover:opacity-85"
        @click="handleResumeSuspendedAudio"
      >
        <span class="bg-warning inline-block size-2 shrink-0 rounded-full" />
        <span>已自动静音：浏览器要求首次交互后出声，点击恢复</span>
      </button>
      <button
        type="button"
        class="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/15 hover:text-white"
        aria-label="忽略静音提示"
        title="忽略静音提示"
        @click="mutedHintDismissed = true"
      >
        <Icon :name="I.CLOSE" class="size-3.5" />
      </button>
    </div>

    <!-- 错误提示 -->
    <StatusFeedback
      v-if="playerCore?.loadError"
      :class="styles.error"
      status="error"
      v-bind="errorFeedback(playerCore.loadError)"
      close-label="忽略错误"
      :on-close="closeError"
    />

    <!-- 加载动画 -->
    <Loading v-else-if="playerCore?.isLoading" />

    <!-- 调试面板 -->
    <Statistics />

    <!-- 右键菜单 -->
    <ActionMenu
      :open="contextMenu.visible.value"
      :position="contextMenu.position.value"
      :groups="contextMenu.groups"
      material="overlay"
      aria-label="播放器操作"
      @update:open="(visible: boolean) => contextMenu.visible.value = visible"
    />

    <PlayerSettingsPopup
      :visible="contextMenu.showSettings.value"
      :default-tab="contextMenu.defaultSettingsTab.value"
      @update:visible="(visible: boolean) => contextMenu.showSettings.value = visible"
    />

    <!-- 恢复容器 -->
    <div
      v-if="source.isInterrupt.value"
      :class="styles.resumeContainer"
    >
      <Button variant="solid" :class="styles.resumeButton" @click="source.resumeSource">
        恢复播放
      </Button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { PlayerContext } from './hooks/usePlayerProvide'
import type { MarkerItem, XPlayerEmit, XPlayerProps } from './types'
import { ActionMenu, Button, StatusFeedback } from '@115master/ui'
import { shallowRef, watch, watchEffect } from 'vue'
import { I, Icon } from '@/icons'
import { clsx } from '@/utils/clsx'
import { errorFeedback } from '@/utils/errorFeedback'
import ControlsBar from './components/Controls/ControlBar.vue'
import ControlsHeader from './components/Controls/ControlHeader.vue'
import ControlsMask from './components/Controls/ControlMask.vue'
import Controls from './components/Controls/index.vue'
import SeekProgressLine from './components/Controls/SeekProgressLine.vue'
import HUD from './components/HUD/index.vue'
import Loading from './components/Loading/index.vue'
import PlayAnimation from './components/PlayAnimation/index.vue'
import PlayerSettingsPopup from './components/Settings/PlayerSettingsPopup.vue'
import { FAST_JUMP_OFFSET, HIGH_FAST_JUMP_OFFSET } from './components/Shortcuts/shortcuts.const'
import Statistics from './components/Statistics/index.vue'
import Subtitle from './components/Subtitle/index.vue'
import { usePlayerProvide } from './hooks/usePlayerProvide'
import { usePortalProvider } from './hooks/usePortal'
import './styles/player.css'

/** 属性 */
const props = withDefaults(defineProps<XPlayerProps>(), {
  onThumbnailRequest: undefined,
  onSubtitleChange: undefined,
  autoLoadSubtitle: true,
  hlsConfig: () => ({}),
  avPlayerConfig: () => ({}),
  quality: 0,
  longPressPlaybackRate: 15,
  seekSeconds: FAST_JUMP_OFFSET,
  highSpeedSeekSeconds: HIGH_FAST_JUMP_OFFSET,
  percentageSeek: 10,
  markers: () => [],
  markerStorageMode: 'local',
})

/** 事件 */
const emit = defineEmits<XPlayerEmit>()

/** 插槽 */
defineSlots<{
  /** 头部左侧插槽 */
  headerLeft: (props: { ctx: PlayerContext }) => void
  /** 头部右侧插槽 */
  headerRight: (props: { ctx: PlayerContext }) => void
}>()

const styles = clsx({
  root: 'relative isolate bg-black',
  fullscreen: 'h-full w-full',
  container: 'relative h-full w-full overflow-hidden',
  videoPlayer: 'relative z-0 flex h-full w-full items-center justify-center',
  error:
    'absolute top-1/2 left-1/2 z-30 -translate-x-1/2 -translate-y-1/2 transform',
  resumeContainer:
    'absolute inset-0 z-50 flex items-center justify-center bg-black/90',
  resumeButton: '',
})

/** 根元素 */
const rootRef = shallowRef<HTMLElement | null>(null)
/** 原生视频元素 */
const playerElementRef = shallowRef<HTMLDivElement | null>(null)
/** 弹出层上下文 */
const portalContext = usePortalProvider()

// 使用 rootRef 作为弹出层容器
watchEffect(() => {
  portalContext.container.value = rootRef.value ?? undefined
})

/** 视频播放器上下文 */
const ctx = usePlayerProvide(
  {
    rootRef,
    playerElementRef,
  },
  props,
  emit,
)

const {
  fullscreen,
  source,
  transform,
  videoEnhance,
  playerCore,
  controls,
  contextMenu,
  hud,
  markers,
} = ctx

const mutedHintDismissed = shallowRef(false)

watch(
  () => playerCore.value?.isSuspended,
  (suspended) => {
    if (!suspended)
      mutedHintDismissed.value = false
  },
)

function handleResumeSuspendedAudio() {
  void playerCore.value?.resumeSuspended()
  hud?.showResumeSuspended()
}

function closeError() {
  if (playerCore.value)
    playerCore.value.loadError = undefined
}

/** 监听控制栏可见性，直接设置光标样式 */
watch(
  [() => controls.visible.value, rootRef],
  ([visible, el]) => {
    if (el) {
      el.style.cursor = visible ? 'auto' : 'none'
    }
  },
  { immediate: true },
)

// 暴露方法
defineExpose({
  togglePlay: playerCore.value?.togglePlay,
  interruptSource: source.interruptSource,
  seekTo: playerCore.value?.seek,
  segmentOnlyMode: markers.segmentOnlyMode,
  seekToMarker: (marker: MarkerItem) => markers.seekTo(marker),
  markInAtCurrentTime: () => markers.markInAtCurrentTime(),
  markOutAtCurrentTime: () => markers.markOutAtCurrentTime(),
  setMarkerStartAtCurrentTime: (id: string) => markers.setMarkerStartAtCurrentTime(id),
  setMarkerEndAtCurrentTime: (id: string) => markers.setMarkerEndAtCurrentTime(id),
  clearMarkerEnd: (id: string) => markers.clearMarkerEnd(id),
  toggleSegmentOnlyMode: () => markers.toggleSegmentOnlyMode(),
  rotate: transform.rotate,
  flipX: transform.flipX,
  flipY: transform.flipY,
  setTransform: transform.setTransform,
  getCurrentTime: () => playerCore.value?.currentTime ?? 0,
  seek: (time: number) => playerCore.value?.seek(time),
})
</script>
