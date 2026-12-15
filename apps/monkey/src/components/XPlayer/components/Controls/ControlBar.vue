<template>
  <div
    ref="controlBarRef"
    :aria-hidden="!show"
    :class="[
      styles.controlBar.main,
      show ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0',
    ]"
  >
    <div :class="styles.controlBar.bg" />
    <!-- 视频控制栏 -->
    <div
      :ref="controls.mainRef"
      :class="[styles.controlBar.mainContent]"
    >
      <div :class="styles.controlBar.progressRow">
        <!-- 进度条 -->
        <ProgressBar />
      </div>
      <div
        :class="[styles.controlBar.mainBar]"
      >
        <div :class="styles.controlBar.mainBarLeft">
          <!-- 上一集按钮 -->
          <EpisodeButton
            type="playPrevious"
            :disabled="!rootProps.hasPrevious"
            :on-click="handlePlayPrevious"
          />
          <!-- 播放按钮 -->
          <PlayButton />
          <!-- 下一集按钮 -->
          <EpisodeButton
            type="playNext"
            :disabled="!rootProps.hasNext"
            :on-click="handlePlayNext"
          />
          <!-- 音量控制 -->
          <VolumeControl />
          <TimeDisplay class="hidden sm:flex" />
        </div>
        <div :class="styles.controlBar.mainBarRight">
          <ExpandableControlGroup>
            <template #expanded>
              <!-- 画面变换 -->
              <TransformButton />
              <!-- 视频色彩 -->
              <VideoEnhanceSettings />
              <!-- 音频轨道 -->
              <AudioTrackButton />
            </template>
            <!-- 字幕按钮 -->
            <SubtitleButton />
          </ExpandableControlGroup>

          <!-- 画面锐化 -->
          <SharpnessButton />
          <!-- 打点 -->
          <MarkersButton />
          <!-- 倍速控制 -->
          <PlaybackRateButton />
          <!-- 画质控制 -->
          <QualityButton />
          <!-- 画中画 -->
          <PipButton />
          <!-- 剧院模式 -->
          <TheatreButton />
          <!-- 全屏控制 -->
          <FullscreenButton />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { useControlsMouseDetection } from '@/components/XPlayer/hooks/useControlsMouseDetection'
import { usePlayerContext } from '@/components/XPlayer/hooks/usePlayerProvide'
import { clsx } from '@/utils/clsx'
import AudioTrackButton from './AudioTrackButton.vue'
import EpisodeButton from './EpisodeButton.vue'
import ExpandableControlGroup from './ExpandableControlGroup'
import FullscreenButton from './FullscreenButton.vue'
import MarkersButton from './MarkersButton.vue'
import PipButton from './PipButton.vue'
import PlaybackRateButton from './PlaybackRateButton.vue'
import PlayButton from './PlayButton.vue'
import ProgressBar from './ProgressBar.vue'
import QualityButton from './QualityButton.vue'
import SharpnessButton from './SharpnessButton.vue'
import SubtitleButton from './SubtitleButton.vue'
import TheatreButton from './TheatreButton.vue'
import TimeDisplay from './TimeDisplay.vue'
import TransformButton from './TransformButton.vue'
import VideoEnhanceSettings from './VideoEnhanceSettings.vue'
import VolumeControl from './VolumeControl.vue'

/** 样式抽象 */
const styles = clsx({
  controlBar: {
    main: [
      'absolute inset-x-0 bottom-0 z-10',
      'transform-gpu transition-opacity duration-300 ease-[var(--ui-ease-standard)]',
    ],
    bg: [
      'absolute inset-0 top-[-140%]',
      'bg-[linear-gradient(to_top,rgba(0,0,0,0.82)_0%,rgba(0,0,0,0.52)_45%,rgba(0,0,0,0.18)_78%,rgba(0,0,0,0)_100%)]',
      'pointer-events-none',
    ],
    mainContent: 'relative flex flex-col gap-0 px-4 pt-2 pb-2.5',
    progressRow: 'w-full',
    mainBar: 'flex items-center justify-between gap-2 pt-0.5',
    mainBarLeft: 'flex items-center gap-0.5',
    mainBarRight: 'flex items-center gap-0.5',
  },
})

/** 视频播放器上下文 */
const ctx = usePlayerContext()

const { controls, rootProps, rootEmit } = ctx

/** 控制栏引用 */
const controlBarRef = shallowRef<HTMLDivElement | null>(null)

useControlsMouseDetection(controlBarRef)

/** 显示/隐藏控制栏 */
const show = computed(() => {
  return controls.visible.value
})

/** 播放上一集 */
function handlePlayPrevious() {
  rootEmit('playPrevious', ctx)
}

/** 播放下一集 */
function handlePlayNext() {
  rootEmit('playNext', ctx)
}
</script>
