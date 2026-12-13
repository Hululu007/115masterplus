<template>
  <div
    :class="styles.progressBar.root"
    :data-long-press="isLongPressDragging"
    :data-dragging="isDragging"
    :data-canplay="canplay"
  >
    <!-- 进度条外容器 -->
    <div
      ref="progressBarWrapperRef"
      :class="styles.progressBar.wrapper"
      @mousedown="handleBarWrapperMouseDown"
      @mouseenter="handleBarWrapperMouseEnter"
      @mousemove="handleBarWrapperMouseMoveWithThrottle"
      @mouseleave="handleWrapperMouseLeave"
    >
      <!-- 进度条内容器 -->
      <div :class="[styles.progressBar.track]">
        <!-- 原始播放进度（拖拽时保持显示） -->
        <div
          :class="styles.thumb.current"
          :style="{
            transform: `scaleX(${progressValue / 100})`,
            opacity: isDragging ? 0 : 1,
          }"
        />

        <!-- 拖拽时的实时进度 -->
        <div
          v-if="isDragging"
          :class="[styles.thumb.current, styles.thumb.dragging]"
          :style="{ transform: `scaleX(${dragProgress / 100})` }"
        />

        <!-- 预览进度 -->
        <div
          v-show="isPreviewVisible && !isDragging"
          :class="styles.thumb.hover"
          :style="{ transform: `scaleX(${previewProgress / 100})` }"
        />
      </div>

      <!-- 拖拽圆点指示器 -->
      <div
        :class="[
          styles.scrubber.dot,
          isDragging && styles.scrubber.dragging,
        ]"
        :style="{
          left: `${thumbPercent}%`,
        }"
      />

      <!-- 打点刻度与区间高亮层（在 wrapper 层，避免被 track 的 overflow-hidden 裁切） -->
      <div
        v-if="duration > 0 && (markerList.length > 0 || (isSegmentOnly && activeSegments.length > 0))"
        :class="styles.markers.layer"
      >
        <!-- 只播片段模式下的有效播放区间高亮条 -->
        <template v-if="isSegmentOnly">
          <div
            v-for="seg in activeSegments"
            :key="`seg:${seg.start}:${seg.end}`"
            data-marker-segment
            class="pointer-events-none absolute top-1/2 z-[5] h-[7px] -translate-y-1/2 rounded-sm border-x-2 border-amber-100 bg-amber-400/85 shadow-[0_0_10px_rgba(251,191,36,0.7)] ring-1 ring-amber-200/90 transition-[height] duration-150 group-hover/progress:h-[9px] group-data-[dragging=true]/progress:h-[9px]"
            :style="getRangeStyle(seg.start, seg.end)"
          />
        </template>
        <!-- 常规模式下的显式出入点区间高亮条与出点端点刻度 -->
        <template v-else>
          <div
            v-for="marker in rangedMarkers"
            :key="`range:${marker.id}`"
            data-marker-range
            class="pointer-events-none absolute top-1/2 z-[5] h-[6px] -translate-y-1/2 rounded-sm border-x-2 border-amber-200 bg-amber-400/75 shadow-[0_0_8px_rgba(251,191,36,0.55)] ring-1 ring-amber-300/75 transition-[height,background-color] duration-150 group-hover/progress:h-[8px] group-hover/progress:bg-amber-400/90 group-data-[dragging=true]/progress:h-[8px]"
            :style="getRangeStyle(marker.time, marker.endTime!)"
          />
          <div
            v-for="marker in rangedMarkers"
            :key="`out:${marker.id}`"
            data-marker-out-tick
            :data-marker-id="marker.id"
            :style="{ left: `${Math.min(100, Math.max(0, (marker.endTime! / duration) * 100))}%` }"
            class="pointer-events-auto absolute top-1/2 z-[8] h-3 w-[3px] -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full bg-amber-200 shadow-[0_0_5px_rgba(0,0,0,0.9)] ring-1 ring-black/40 transition-[height] duration-150 group-hover/progress:h-4 group-data-[dragging=true]/progress:h-4"
            @mouseenter="handleMarkerMouseEnter(marker)"
            @mouseleave="handleMarkerMouseLeave(marker)"
            @mousedown.stop
            @click.stop="handleMarkerClick(marker)"
          />
        </template>
        <div
          v-for="marker in markerList"
          :key="marker.id"
          :class="styles.markers.itemWrapper"
          :style="{ left: `${Math.min(100, Math.max(0, (marker.time / duration) * 100))}%` }"
          :title="marker.label.trim() || undefined"
          data-marker-tick
          :data-marker-id="marker.id"
          :data-marker-time="marker.time"
          @mouseenter="handleMarkerMouseEnter(marker)"
          @mouseleave="handleMarkerMouseLeave(marker)"
          @mousedown.stop
          @click.stop="handleMarkerClick(marker)"
        >
          <div :class="styles.markers.tick" />
        </div>
      </div>
    </div>
    <!-- 新建打点快速命名小浮窗 -->
    <transition
      enter-active-class="transition-all duration-150 ease-[var(--ui-ease-enter)]"
      leave-active-class="transition-all duration-150 ease-[var(--ui-ease-exit)]"
      enter-from-class="translate-y-1 opacity-0"
      leave-to-class="translate-y-1 opacity-0"
    >
      <div
        v-if="duration > 0 && quickRenameMarker"
        data-marker-quick-rename
        class="x-player-popup absolute bottom-full z-30 mb-2.5 flex -translate-x-1/2 items-center gap-1.5 rounded-lg px-2.5 py-1.5 shadow-xl"
        :style="{ left: `${quickRenameLeftPercent}%` }"
        @mousedown.stop
        @click.stop
        @mousemove.stop
        @mouseenter="handleQuickRenameMouseEnter"
        @mouseleave="handleQuickRenameMouseLeave"
        @focusin="handleQuickRenameFocusIn"
        @focusout="handleQuickRenameFocusOut"
      >
        <span class="shrink-0 font-mono text-[11px] text-amber-300 tabular-nums">
          {{ formatMarkerTime(quickRenameMarker.time) }}
        </span>
        <input
          v-model="quickRenameDraft"
          data-marker-quick-rename-input
          type="text"
          maxlength="40"
          placeholder="输入打点名称..."
          class="w-32 bg-transparent text-xs text-white outline-none placeholder:text-white/45 sm:w-40"
          @keydown.stop="handleQuickRenameKeydown"
          @keyup.stop
          @keypress.stop
        >
        <button
          type="button"
          data-marker-quick-rename-save
          aria-label="保存名称"
          title="保存名称 (Enter)"
          class="shrink-0 cursor-pointer rounded bg-amber-400/20 px-1.5 py-0.5 text-[11px] font-medium text-amber-200 transition-colors hover:bg-amber-400/35"
          @mousedown.prevent
          @click="saveQuickRename"
        >
          确定
        </button>
        <button
          type="button"
          data-marker-quick-rename-close
          aria-label="关闭"
          title="关闭"
          class="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-white/55 transition-colors hover:bg-white/10 hover:text-white"
          @mousedown.prevent
          @click="closeQuickRename"
        >
          <Icon :name="I.CLOSE" class="size-3.5" />
        </button>
      </div>
    </transition>

    <!-- 缩略图预览 -->
    <Thumbnail
      ref="thumbnailRef"
      :visible="(isPreviewVisible || isDragging) && !isQuickRenameHovered"
      :position="isDragging ? dragProgress : previewProgress"
      :time="previewTime"
      :progress-bar-width="progressBarWidth"
      :marker-label="hoveredMarkerLabel"
    />
  </div>
</template>

<script setup lang="ts">
import type { MarkerItem } from '@/components/XPlayer/types'
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import Thumbnail from '@/components/XPlayer/components/Thumbnail/index.vue'
import { usePlayerContext } from '@/components/XPlayer/hooks/usePlayerProvide'
import { I, Icon } from '@/icons'
import { clsx } from '@/utils/clsx'
import { formatMarkerTime } from '@/utils/markers'

/** 样式抽象 */
const styles = clsx({
  progressBar: {
    root: [
      'relative',
      'group/progress',
      'hidden',
      'data-[canplay=true]:block',
    ],
    wrapper: 'relative cursor-pointer py-2.5',
    track:
      [
        'h-[3.5px]',
        'group-hover/progress:h-[5.5px]',
        'group-data-[dragging=true]/progress:h-[5.5px]',
        'relative',
        'transition-[height]',
        'duration-150',
        'ease-[var(--ui-ease-standard)]',
        'rounded-full',
        'overflow-hidden',
        'bg-white/25',
      ],
  },
  thumb: {
    current:
      'bg-primary absolute h-full w-full origin-left transition-transform duration-100 ease-[var(--ui-ease-settle)]',
    dragging: 'transition-none',
    hover: 'pointer-events-none absolute h-full w-full origin-left bg-white/35',
  },
  scrubber: {
    dot: [
      'pointer-events-none absolute top-1/2 z-20 -translate-x-1/2 -translate-y-1/2',
      'ring-primary/90 size-3.5 rounded-full bg-white ring-2',
      'shadow-[0_0_6px_rgba(0,0,0,0.65)]',
      'scale-0 opacity-0 transition-[transform,opacity] duration-150 ease-[var(--ui-ease-standard)]',
      'group-hover/progress:scale-100 group-hover/progress:opacity-100',
      'group-data-[dragging=true]/progress:scale-110 group-data-[dragging=true]/progress:opacity-100',
    ],
    dragging: 'transition-none',
  },
  markers: {
    layer: 'pointer-events-none absolute inset-x-0 top-0 bottom-0',
    itemWrapper: [
      'pointer-events-auto absolute top-0 bottom-0 -translate-x-1/2',
      'z-10 flex w-4 cursor-pointer items-center justify-center',
      'group/marker',
    ],
    tick: [
      'h-3 w-[3px] rounded-full bg-amber-400',
      'shadow-[0_0_4px_rgba(0,0,0,0.85)] ring-1 ring-black/30',
      'transition-[transform,height] duration-150 group-hover/marker:scale-125 group-hover/progress:h-4 group-data-[dragging=true]/progress:h-4',
    ],
  },
})

const { progressBar, playerCore, markers, controls } = usePlayerContext()

const duration = computed(() => progressBar.duration.value)
const markerList = computed(() => markers.list.value)
const isSegmentOnly = computed(() => Boolean(markers.segmentOnlyMode?.value))
const activeSegments = computed(() => markers.segments?.value ?? [])
const rangedMarkers = computed(() =>
  markerList.value.filter(
    marker => typeof marker.endTime === 'number' && Number.isFinite(marker.endTime) && marker.endTime > marker.time,
  ),
)

function getRangeStyle(start: number, end: number) {
  if (duration.value <= 0)
    return { left: '0%', width: '0%' }
  const left = Math.min(100, Math.max(0, (start / duration.value) * 100))
  const right = Math.min(100, Math.max(left, (end / duration.value) * 100))
  return {
    left: `${left}%`,
    width: `${Math.max(0.5, right - left)}%`,
  }
}
const hoveredMarkerId = shallowRef<string | null>(null)
let previewOpenedByMarker = false

/** 从 hook 中解构所有需要的状态和方法 */
const {
  progressBarWrapperRef,
  progressBarWidth,
  progressValue,
  isDragging,
  dragProgress,
  previewTime,
  previewProgress,
  isPreviewVisible,
  isLongPressDragging,
  handleBarWrapperMouseDown,
  handleBarWrapperMouseEnter,
  handleBarWrapperMouseMoveWithThrottle,
  handleBarWrapperMouseLeave,
  setThumbnailRef,
} = progressBar

const hoveredMarkerLabel = computed(() => {
  if (hoveredMarkerId.value) {
    const marker = markerList.value.find(item => item.id === hoveredMarkerId.value)
    return marker?.label.trim() ?? ''
  }
  if (!(isPreviewVisible.value || isDragging.value) || duration.value <= 0)
    return ''
  const activeTime = isDragging.value
    ? (dragProgress.value / 100) * duration.value
    : previewTime.value
  const matched = rangedMarkers.value.find(
    marker => activeTime >= marker.time && activeTime <= marker.endTime! && marker.label.trim().length > 0,
  )
  if (matched)
    return matched.label.trim()
  const toleranceSec = (10 / Math.max(progressBarWidth.value || 0, 200)) * duration.value
  let closest: MarkerItem | null = null
  let closestDiff = Number.POSITIVE_INFINITY
  for (const marker of markerList.value) {
    if (!marker.label.trim())
      continue
    const diff = Math.abs(marker.time - activeTime)
    if (diff <= toleranceSec && diff < closestDiff) {
      closest = marker
      closestDiff = diff
    }
  }
  return closest?.label.trim() ?? ''
})

function handleMarkerClick(marker: MarkerItem) {
  markers.seekTo(marker)
}

function handleMarkerMouseEnter(marker: MarkerItem) {
  hoveredMarkerId.value = marker.id
  if (duration.value > 0) {
    if (!isPreviewVisible.value)
      previewOpenedByMarker = true
    previewTime.value = marker.time
    previewProgress.value = Math.min(100, Math.max(0, (marker.time / duration.value) * 100))
    isPreviewVisible.value = true
  }
}

function handleMarkerMouseLeave(marker: MarkerItem) {
  if (hoveredMarkerId.value === marker.id)
    hoveredMarkerId.value = null
  if (previewOpenedByMarker) {
    previewOpenedByMarker = false
    if (!isDragging.value)
      isPreviewVisible.value = false
  }
}

/** 缩略图组件引用 */
const thumbnailRef = ref<any>(null)

/** 是否可以播放 */
const canplay = computed(() => {
  return playerCore.value?.canplay ?? false
})

function handleWrapperMouseLeave() {
  hoveredMarkerId.value = null
  previewOpenedByMarker = false
  handleBarWrapperMouseLeave()
}

const QUICK_RENAME_AUTO_HIDE_MS = 4500
const QUICK_RENAME_BLUR_HIDE_MS = 2500
const quickRenameHoverToken = Symbol('marker-quick-rename')
const quickRenameMarker = computed(() => markers.quickRenameMarker?.value ?? null)
const quickRenameDraft = shallowRef('')
const isQuickRenameHovered = shallowRef(false)
const isQuickRenameFocused = shallowRef(false)
let quickRenameTimer: number | null = null

const quickRenameLeftPercent = computed(() => {
  const marker = quickRenameMarker.value
  if (!marker || duration.value <= 0)
    return 50
  const raw = Math.min(100, Math.max(0, (marker.time / duration.value) * 100))
  const width = progressBarWidth.value
  if (width > 0) {
    const halfPopoverPx = 128
    const minPercent = Math.min(45, (halfPopoverPx / width) * 100)
    return Math.min(100 - minPercent, Math.max(minPercent, raw))
  }
  return Math.min(88, Math.max(12, raw))
})

function stopQuickRenameTimer() {
  if (quickRenameTimer !== null) {
    clearTimeout(quickRenameTimer)
    quickRenameTimer = null
  }
}

function closeQuickRename() {
  stopQuickRenameTimer()
  isQuickRenameHovered.value = false
  isQuickRenameFocused.value = false
  controls?.leaveHover?.(quickRenameHoverToken)
  markers.dismissQuickRename?.()
}

function startQuickRenameTimer(delay = QUICK_RENAME_AUTO_HIDE_MS) {
  stopQuickRenameTimer()
  if (isQuickRenameHovered.value || isQuickRenameFocused.value)
    return
  quickRenameTimer = window.setTimeout(() => {
    quickRenameTimer = null
    closeQuickRename()
  }, delay)
}

function saveQuickRename() {
  const marker = quickRenameMarker.value
  if (!marker)
    return
  const nextLabel = quickRenameDraft.value.trim()
  if (nextLabel !== marker.label) {
    markers.update(marker.id, { label: nextLabel })
  }
  closeQuickRename()
}

function handleQuickRenameMouseEnter() {
  isQuickRenameHovered.value = true
  stopQuickRenameTimer()
  controls?.enterHover?.(quickRenameHoverToken)
}

function handleQuickRenameMouseLeave() {
  isQuickRenameHovered.value = false
  if (!isQuickRenameFocused.value) {
    controls?.leaveHover?.(quickRenameHoverToken)
    startQuickRenameTimer(QUICK_RENAME_BLUR_HIDE_MS)
  }
}

function handleQuickRenameFocusIn() {
  isQuickRenameFocused.value = true
  stopQuickRenameTimer()
  controls?.enterHover?.(quickRenameHoverToken)
}

function handleQuickRenameFocusOut(event: FocusEvent) {
  const currentTarget = event.currentTarget as HTMLElement | null
  const related = event.relatedTarget as Node | null
  if (currentTarget && related && currentTarget.contains(related))
    return
  isQuickRenameFocused.value = false
  if (quickRenameMarker.value && quickRenameDraft.value.trim() !== quickRenameMarker.value.label) {
    saveQuickRename()
    return
  }
  if (!isQuickRenameHovered.value) {
    controls?.leaveHover?.(quickRenameHoverToken)
    startQuickRenameTimer(QUICK_RENAME_BLUR_HIDE_MS)
  }
}

function handleQuickRenameKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' || event.key === 'Escape') {
    event.preventDefault()
    saveQuickRename()
  }
}

watch(quickRenameMarker, (marker) => {
  if (!marker) {
    stopQuickRenameTimer()
    isQuickRenameHovered.value = false
    isQuickRenameFocused.value = false
    controls?.leaveHover?.(quickRenameHoverToken)
    return
  }
  quickRenameDraft.value = marker.label
  isQuickRenameHovered.value = false
  isQuickRenameFocused.value = false
  startQuickRenameTimer(QUICK_RENAME_AUTO_HIDE_MS)
}, { immediate: true })

onUnmounted(() => {
  stopQuickRenameTimer()
  controls?.leaveHover?.(quickRenameHoverToken)
  handleWrapperMouseLeave()
})

/** 拖拽圆点位置百分比 */
const thumbPercent = computed(() => {
  const raw = isDragging.value ? dragProgress.value : progressValue.value
  return Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : 0
})

/** 将 thumbnailRef 传递给 hook */
watch(thumbnailRef, (newRef) => {
  setThumbnailRef(newRef)
}, { immediate: true })
</script>
