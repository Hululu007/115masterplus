<template>
  <Teleport to="body">
    <div
      v-if="store.playerOverlayPickCode"
      ref="overlayRef"
      role="dialog"
      aria-modal="true"
      aria-label="浮窗播放器"
      :data-theatre="isTheatre"
      :data-fullscreen="isFullscreen"
      class="library-video-overlay ui-z-host fixed inset-0 flex items-start justify-center"
      :class="[
        isExpanded
          ? 'library-video-overlay--expanded bg-black p-0'
          : 'bg-black/75 px-2 pb-6 backdrop-blur-sm sm:px-5 sm:pb-10',
        isFullscreen ? 'overflow-hidden' : 'overflow-y-auto',
      ]"
      @click="store.closePlayerOverlay()"
    >
      <div
        class="video-cinema-shell flex w-full flex-col"
        :class="[
          isExpanded
            ? 'video-cinema-shell--expanded gap-0'
            : ['gap-2.5', { 'video-cinema-shell--playlist': preferences.showPlaylist }],
          isFullscreen && 'h-full',
        ]"
        @click.stop
      >
        <div
          v-if="!isExpanded && (overlayCode || overlayTitle)"
          class="flex items-start justify-between gap-3 px-1"
        >
          <div class="min-w-0 flex-1">
            <div class="flex min-w-0 items-center gap-2">
              <span
                v-if="overlayCode"
                class="shrink-0 rounded-md bg-white/15 px-2 py-0.5 font-mono text-xs font-semibold tracking-wide text-white"
              >
                {{ overlayCode }}
              </span>
              <h2
                v-if="overlayTitle"
                class="min-w-0 truncate text-sm font-semibold text-white/95 sm:text-base"
                :title="overlayTitle"
              >
                {{ overlayTitle }}
              </h2>
            </div>
            <p
              v-if="overlayMetaSub"
              class="mt-0.5 truncate text-xs text-white/60"
              :title="overlayMetaSub"
            >
              {{ overlayMetaSub }}
            </p>
          </div>
          <div class="flex shrink-0 items-center gap-1.5">
            <button
              v-if="activeMediaKey"
              type="button"
              data-overlay-open-detail
              class="flex h-7 cursor-pointer items-center gap-1 rounded-full bg-white/10 px-2.5 text-xs font-medium text-white/85 transition-colors hover:bg-white/20 hover:text-white"
              aria-label="查看作品详情页"
              title="查看作品详情页"
              @click="openDetail()"
            >
              <Icon :name="I.TOAST_INFO" class="text-sm" />
              <span>详情</span>
            </button>
            <button
              type="button"
              class="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-white/75 transition-colors hover:bg-white/20 hover:text-white"
              aria-label="在新标签页使用 MASTER 播放"
              title="在新标签页使用 MASTER 播放"
              @click="openInNewTab"
            >
              <Icon :name="I.EXTERNAL_LINK" class="text-sm" />
            </button>
            <button
              type="button"
              class="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-white/75 transition-colors hover:bg-white/20 hover:text-white"
              aria-label="关闭播放器"
              title="关闭 (Esc)"
              @click="store.closePlayerOverlay()"
            >
              <Icon :name="I.CLOSE" class="text-base" />
            </button>
          </div>
        </div>

        <div
          class="video-cinema-card bg-base-100 relative w-full"
          :class="[
            isExpanded && 'video-cinema-card--expanded',
            isFullscreen && 'h-full',
          ]"
        >
          <VideoPage
            :pick-code="store.playerOverlayPickCode"
            :overlay="true"
            :start-time="store.playerOverlayStartTime ?? undefined"
            :markers-only="store.playerOverlayMarkersOnly"
            @close="store.closePlayerOverlay()"
            @select-pick-code="code => store.openPlayerOverlay(code, undefined, { forceOverlay: true })"
            @open-detail="openDetail"
          />
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { computed, defineAsyncComponent, onUnmounted, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { I, Icon } from '@/icons'
import { usePreferences } from '@/pages/video/data/usePreferences'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { markerStore } from '@/utils/cache/markerStore'
import { goToPlayer } from '@/utils/route'
import '@/pages/video/styles/cinemaStage.css'

const VideoPage = defineAsyncComponent(() => import('@/pages/video/index.vue'))

const router = useRouter()
const store = useMediaLibraryStore()
/** 与视频页共享同一份偏好存储，联动播放列表开合与剧院模式状态 */
const preferences = usePreferences()
const overlayRef = shallowRef<HTMLElement | null>(null)
const isFullscreen = shallowRef(typeof document !== 'undefined' && Boolean(document.fullscreenElement))
const isTheatre = computed(() => preferences.value.theatre)
const isExpanded = computed(() => isFullscreen.value || isTheatre.value)
let previousBodyOverflow: string | null = null

function updateFullscreenState() {
  isFullscreen.value = Boolean(document.fullscreenElement)
}

if (typeof document !== 'undefined') {
  useEventListener(document, 'fullscreenchange', updateFullscreenState)
  useEventListener(document, 'webkitfullscreenchange', updateFullscreenState)
  useEventListener(document, 'mozfullscreenchange', updateFullscreenState)
  useEventListener(document, 'MSFullscreenChange', updateFullscreenState)
}

const activeEntry = computed(() => {
  const pickCode = store.playerOverlayPickCode
  if (!pickCode)
    return undefined
  return store.entries.find(entry => entry.files.some(file => file.pickCode === pickCode))
})

const activeFile = computed(() => {
  const pickCode = store.playerOverlayPickCode
  if (!pickCode)
    return undefined
  return activeEntry.value?.files.find(file => file.pickCode === pickCode)
    ?? store.videos.find(video => video.pickCode === pickCode)
})

const overlayCode = computed(() => activeEntry.value?.externalId || '')
const overlayTitle = computed(() => activeEntry.value?.meta?.title || activeFile.value?.name || '')
const overlayMetaSub = computed(() => {
  const meta = activeEntry.value?.meta
  if (!meta)
    return ''
  const parts: string[] = []
  const dateText = meta.releaseDate || (meta.year ? String(meta.year) : '')
  if (dateText)
    parts.push(dateText)
  if (meta.actors.length > 0)
    parts.push(meta.actors.slice(0, 3).map(actor => actor.name).join(' / '))
  return parts.join(' · ')
})

const activeMediaKey = computed(() => activeEntry.value?.mediaKey || '')

function openDetail(targetMediaKey = activeMediaKey.value) {
  if (!targetMediaKey)
    return
  store.closePlayerOverlay()
  void router.push({ name: 'library-detail', params: { mediaKey: targetMediaKey } })
}

function openInNewTab() {
  const pickCode = store.playerOverlayPickCode
  if (!pickCode)
    return
  void goToPlayer({ pickCode }, true)
  store.closePlayerOverlay()
}

function restoreBodyOverflow() {
  if (previousBodyOverflow === null)
    return
  document.body.style.overflow = previousBodyOverflow
  previousBodyOverflow = null
}

watch(
  () => store.playerOverlayPickCode,
  (code, prevCode) => {
    if (code) {
      if (previousBodyOverflow === null) {
        previousBodyOverflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
      }
      return
    }
    if (prevCode) {
      void markerStore.getDoc(prevCode).then((doc) => {
        store.applyMarkerDoc(prevCode, doc)
      })
    }
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {})
    }
    restoreBodyOverflow()
  },
  { immediate: true },
)

watch(isExpanded, (expanded) => {
  if (expanded && overlayRef.value) {
    overlayRef.value.scrollTop = 0
  }
})

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (!store.playerOverlayPickCode || event.key !== 'Escape')
    return
  if (document.fullscreenElement)
    return
  store.closePlayerOverlay()
})

onUnmounted(() => {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {})
  }
  restoreBodyOverflow()
})
</script>

<style scoped>
.library-video-overlay {
  --overlay-px: 1rem;
  --overlay-player-w: min(calc(100% - var(--overlay-px)), 1440px, calc(82dvh * 16 / 9));
  --overlay-player-h: calc(var(--overlay-player-w) * 9 / 16);
  scrollbar-gutter: stable;
  padding-top: max(0.75rem, calc((100dvh - var(--overlay-player-h) - 3.25rem) / 2));
}

@media (min-width: 640px) {
  .library-video-overlay {
    --overlay-px: 2.5rem;
  }
}

.library-video-overlay--expanded {
  scrollbar-gutter: auto;
  padding: 0;
}
</style>
