<template>
  <article
    ref="cardRef"
    :data-drag-select-key="entry.mediaKey"
    class="group flex h-full cursor-pointer flex-col overflow-hidden rounded-xl bg-[#18181B] p-2 transition-colors duration-200 hover:bg-[#27272A]"
    :style="{
      contentVisibility: 'auto',
      containIntrinsicSize: aspectMode === 'portrait' ? 'auto 380px' : 'auto 290px',
    }"
    :class="selectable && selected
      ? 'ring-2 ring-[#B6F508]'
      : 'ring-1 ring-white/[0.04]'"
    tabindex="0"
    @click="handleCardClick"
    @contextmenu.prevent="handleContextMenu"
    @dragstart.prevent
    @keydown.enter.prevent="handleCardActivate"
  >
    <!-- 封面区域 -->
    <div
      class="relative w-full shrink-0 overflow-hidden rounded-lg bg-[#121215] shadow-md shadow-black/40"
      :class="aspectMode === 'portrait' ? 'aspect-[2/3]' : 'aspect-[3/2]'"
    >
      <img
        v-if="thumbUrl"
        ref="imgRef"
        :src="thumbUrl"
        :alt="displayTitle"
        loading="lazy"
        decoding="async"
        class="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        :class="aspectMode === 'portrait' && isRightHalfPortrait ? 'object-right' : 'object-center'"
        draggable="false"
        @load="handleThumbLoad"
      >
      <div
        v-else
        class="flex size-full flex-col items-center justify-center gap-2 px-3 text-center text-[#71717A]"
      >
        <Icon
          :name="isScraping ? I.LOADING : (isCollection ? I.FOLDER_OPEN : I.LIBRARY)"
          class="text-3xl"
          :class="isScraping && 'animate-spin text-[#B6F508]'"
        />
        <span
          v-if="isCollection"
          class="max-w-full truncate rounded-md border border-[#38BDF8]/25 bg-[#38BDF8]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#38BDF8]"
        >
          合集 · {{ entry.files.length }} 个视频
        </span>
        <span
          v-else-if="entry.externalId"
          class="max-w-full truncate rounded-md bg-white/[0.06] px-2.5 py-0.5 font-mono text-[11px] text-[#A1A1AA]"
        >
          {{ entry.externalId }}
        </span>
      </div>

      <!-- 左上角：多选勾选框或合集/版本/打点角标 -->
      <div class="pointer-events-none absolute top-2 left-2 flex flex-wrap gap-1">
        <span
          v-if="selectable"
          class="flex size-5 items-center justify-center rounded-md border text-xs font-bold shadow-sm transition-colors"
          :class="selected
            ? 'border-[#B6F508] bg-[#B6F508] text-[#121215]'
            : 'border-white/40 bg-black/60 text-transparent'"
        >
          ✓
        </span>
        <span
          v-if="isCollection"
          class="lib-card-badge lib-card-badge-info"
        >
          合集 · {{ entry.files.length }}
        </span>
        <span
          v-else-if="entry.files.length > 1"
          class="lib-card-badge lib-card-badge-info"
        >
          {{ isEpisodeEntry ? `${entry.files.length} 集` : `${entry.files.length} 版本` }}
        </span>
        <span
          v-if="entry.markerCount > 0"
          title="播放打点数"
          class="lib-card-badge lib-card-badge-marker"
        >
          <Icon :name="I.MARKER" :filled="true" size="custom" class="lib-card-badge-icon" />
          <span>{{ entry.markerCount }}</span>
        </span>
      </div>

      <!-- 右上角：无码 / 去码角标与收藏星标 -->
      <div
        v-if="uncensoredBadge || entry.starred"
        class="pointer-events-none absolute top-2 right-2 flex items-center gap-1.5"
      >
        <button
          v-if="uncensoredBadge"
          type="button"
          :title="`${uncensoredBadge.title}（点击筛选）`"
          class="pointer-events-auto inline-flex cursor-pointer items-center rounded-md px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider shadow-sm transition-transform hover:scale-105"
          :class="uncensoredBadge.badgeClass"
          @click.stop="store.selectUncensoredKind(props.entry.uncensoredKind)"
        >
          {{ uncensoredBadge.shortLabel }}
        </button>
        <span
          v-if="entry.starred"
          title="已星标收藏"
          class="fav-icon-outline fav-icon-active inline-flex items-center justify-center drop-shadow-sm"
        >
          <Icon :name="I.STAR_FILL" size="custom" class="size-5" />
        </span>
      </div>

      <!-- 底部轻微渐变遮罩，保证无底色白字评分与时长清晰可读 -->
      <div
        v-if="ratingBadge || durationLabel"
        aria-hidden="true"
        class="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/70 via-black/20 to-transparent"
      />

      <!-- 左下角：大字分数 + 小字「分」（无五角星、无灰底） -->
      <span
        v-if="ratingBadge"
        :title="ratingBadge.title"
        class="pointer-events-none absolute bottom-2 left-2.5 inline-flex items-baseline gap-0.5 text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]"
      >
        <span class="text-base leading-none font-bold tracking-tight tabular-nums">{{ ratingBadge.scoreText }}</span>
        <span class="text-[10px] leading-none font-medium text-white/85">分</span>
        <span v-if="ratingBadge.countText" class="ml-0.5 text-[10px] leading-none text-white/70 tabular-nums">({{ ratingBadge.countText }})</span>
      </span>

      <!-- 右下角：时长角标（悬停时让位给播放按钮） -->
      <span
        v-if="durationLabel"
        class="lib-card-badge pointer-events-none absolute right-2 bottom-2 font-mono transition-opacity duration-150 group-hover:opacity-0"
      >
        {{ durationLabel }}
      </span>

      <!-- 悬停从右下角平滑浮现「玻璃质感底板 + 白色实心播放按钮」 -->
      <button
        v-if="primaryFile"
        type="button"
        title="直接播放"
        aria-label="直接播放"
        class="absolute right-2.5 bottom-2.5 flex size-10 translate-y-2 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-black/75 text-white opacity-0 shadow-[0_8px_24px_rgba(0,0,0,0.45)] transition-[opacity,transform,background-color,border-color] duration-200 group-focus-within:translate-y-0 group-focus-within:opacity-100 group-hover:translate-y-0 group-hover:opacity-100 hover:scale-105 hover:border-white/40 hover:bg-black/85"
        @click.stop="playPrimary"
      >
        <Icon :name="I.PLAY" :filled="true" class="ml-0.5 text-lg text-white" />
      </button>

      <!-- 观看历史播放进度条 -->
      <div
        v-if="historyRecord && watchProgressPercent > 0"
        aria-hidden="true"
        class="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-white/20"
      >
        <div
          class="h-full bg-[#B6F508]"
          :style="{ width: `${watchProgressPercent}%` }"
        />
      </div>
    </div>

    <!-- 底部文案区 -->
    <div class="flex min-h-0 flex-1 flex-col justify-between gap-1.5 px-1 pt-2.5 pb-1">
      <div class="flex shrink-0 flex-col gap-0.5">
        <h3
          :title="displayTitle"
          class="line-clamp-2 min-h-[2.1rem] text-xs leading-[1.4] font-semibold text-[#F4F4F5]"
        >
          {{ displayTitle }}
        </h3>
        <p
          v-if="mediaNote"
          :title="`备注：${mediaNote}`"
          class="truncate text-[11px] leading-tight text-[#B6F508]/90"
        >
          {{ mediaNote }}
        </p>
      </div>

      <!-- AV 演员与发行商 -->
      <div
        v-if="isAvEntry"
        class="flex h-4 shrink-0 items-center justify-between gap-2 text-[11px] leading-4 text-[#A1A1AA]"
      >
        <div
          v-if="visibleActors.length > 0"
          class="flex min-w-0 items-center gap-1 overflow-hidden"
          :title="allActorsTitle"
        >
          <template v-for="(actor, idx) in visibleActors" :key="actor.name">
            <span v-if="idx > 0" class="shrink-0 text-[#71717A]">·</span>
            <button
              type="button"
              class="truncate transition-colors hover:text-[#F4F4F5]"
              :class="store.filter.actor === actor.name ? 'font-medium text-[#B6F508]' : ''"
              :title="`按演员「${actor.name}」筛选（Ctrl/⌘+点击：加入合作搜索）`"
              @click.stop="handleActorClick(actor.name, $event)"
            >
              {{ actor.name }}
            </button>
          </template>
        </div>
        <span v-else class="truncate text-[#71717A]">未知演员</span>
        <button
          v-if="publisherLabel"
          type="button"
          class="max-w-[45%] shrink-0 truncate transition-colors hover:text-[#F4F4F5]"
          :class="store.filter.publisher === publisherLabel ? 'font-medium text-[#B6F508]' : 'text-[#71717A]'"
          :title="`按片商「${publisherLabel}」筛选`"
          @click.stop="store.selectPublisher(publisherLabel)"
        >
          {{ publisherLabel }}
        </button>
      </div>

      <!-- 题材标签（最多展示 3 枚，支持点击快捷筛选） -->
      <div class="flex h-5 shrink-0 items-center gap-1 overflow-hidden">
        <button
          v-for="genre in visibleGenres"
          :key="genre"
          type="button"
          class="max-w-20 shrink-0 truncate rounded-full px-2 py-0.5 text-[10px] leading-tight transition-colors"
          :class="store.filter.genre === genre
            ? 'bg-[#B6F508]/15 font-medium text-[#B6F508]'
            : 'bg-white/[0.06] text-[#A1A1AA] hover:bg-white/[0.12] hover:text-[#F4F4F5]'"
          :title="`按题材「${genre}」筛选`"
          @click.stop="handleGenreClick(genre)"
        >
          {{ genre }}
        </button>
      </div>

      <div class="flex h-4 shrink-0 items-center justify-between gap-2 text-[11px] leading-4 text-[#71717A]">
        <span v-if="isCollection" class="truncate font-medium text-[#38BDF8]">
          合集 · {{ entry.files.length }} 个视频
        </span>
        <span v-else-if="entry.externalId" class="truncate font-mono">
          {{ entry.externalId }}
        </span>
        <span v-else class="truncate">未识别番号</span>
        <span
          v-if="historyWatchLabel"
          :title="historyWatchTitle"
          class="shrink-0 text-[#B6F508]/90 tabular-nums"
        >
          {{ historyWatchLabel }}
        </span>
        <span v-else class="shrink-0 tabular-nums">
          {{ releaseDateLabel }}
        </span>
      </div>
    </div>
  </article>
</template>

<script setup lang="ts">
import type { LibraryEntry, PosterThumbResource } from '@/utils/mediaIndex'
import { useIntersectionObserver } from '@vueuse/core'
import { computed, onActivated, onDeactivated, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { formatTime } from '@/components/XPlayer/utils/time'
import { I, Icon } from '@/icons'
import { useCoStarSearch } from '@/pages/library/useCoStarSearch'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { dedupeMediaActorsCached } from '@/utils/actressNameMatcher'
import { dedupeEntryDisplayTags, formatRelativeWatchTime, getCoverCandidates, getUncensoredBadgeMeta, isSameFolderEpisodeGroup, loadCachedPosterThumbUrl, shouldCropRightHalfForPortrait } from '@/utils/mediaIndex'

const props = defineProps<{
  entry: LibraryEntry
  aspectMode: 'landscape' | 'portrait'
  selectable?: boolean
  selected?: boolean
}>()

const emit = defineEmits<{
  toggleSelect: []
  selectClick: [event: MouseEvent]
  openContextMenu: [event: MouseEvent, entry: LibraryEntry]
}>()

const router = useRouter()
const store = useMediaLibraryStore()
const { appendActorToKeyword } = useCoStarSearch()

const cardRef = ref<HTMLElement>()
const imgRef = ref<HTMLImageElement>()
const hasEnteredViewport = shallowRef(typeof IntersectionObserver === 'undefined')
const thumbUrl = shallowRef('')
const isRightHalfPortrait = shallowRef(false)
let activeController: AbortController | null = null
let activeResource: PosterThumbResource | null = null
let loadedMediaKey = ''

const primaryFile = computed(() => props.entry.files[0])
const isEpisodeEntry = computed(() => props.entry.kind === 'tv' || isSameFolderEpisodeGroup(props.entry.files))
const mediaNote = computed(() => store.getMediaNote(props.entry.mediaKey))
const displayTitle = computed(() =>
  props.entry.meta?.title
  || store.libraryIndex.workTitleByMediaKey.get(props.entry.mediaKey)
  || props.entry.externalId
  || primaryFile.value?.name
  || '未命名视频',
)

function handleContextMenu(event: MouseEvent) {
  if (!primaryFile.value)
    return
  emit('openContextMenu', event, props.entry)
}

function handleActorClick(name: string, event?: MouseEvent) {
  if (event && (event.ctrlKey || event.metaKey)) {
    appendActorToKeyword(name)
    return
  }
  if (props.entry.kind === 'movie' || props.entry.kind === 'tv') {
    if (store.filter.view !== 'cinema' && !store.filter.view.startsWith('playlist:')) {
      store.setView('cinema')
      store.filter.actor = name
      return
    }
    store.selectActor(name)
    return
  }
  store.selectActor(name)
}

function handleGenreClick(genre: string) {
  store.selectGenreGlobal(genre, {
    preserveCinema: props.entry.kind === 'movie' || props.entry.kind === 'tv',
  })
}
const isCollection = computed(() => props.entry.kind === 'collection')
const uncensoredBadge = computed(() => getUncensoredBadgeMeta(props.entry.uncensoredKind))
const isAvEntry = computed(() => props.entry.kind === 'jav')
const isScraping = computed(() => store.scrapingKeys.has(props.entry.mediaKey))
const visibleGenres = computed(() =>
  dedupeEntryDisplayTags({
    uncensoredKind: props.entry.uncensoredKind,
    genres: props.entry.meta?.genres ?? [],
  }).genres.slice(0, 3),
)
const displayActors = computed(() => {
  const actors = props.entry.meta?.actors
  if (!actors || actors.length === 0)
    return []
  return dedupeMediaActorsCached(actors)
})
const visibleActors = computed(() => {
  const actors = displayActors.value
  if (actors.length === 0)
    return []
  const preferred = actors.filter(actor => actor.sex !== 0)
  return (preferred.length > 0 ? preferred : actors).slice(0, 2)
})
const allActorsTitle = computed(() => displayActors.value.map(actor => actor.name).join('、'))
const publisherLabel = computed(() => props.entry.meta?.publisher || props.entry.meta?.studio || '')
const historyRecord = computed(() =>
  store.filter.view === 'history'
    ? store.getEntryWatchHistory(props.entry.mediaKey)
    : undefined,
)
const watchProgressPercent = computed(() => {
  const record = historyRecord.value
  if (!record || !record.lastTime || record.lastTime <= 0)
    return 0
  const duration = record.duration && record.duration > 0
    ? record.duration
    : props.entry.maxDuration
  if (!duration || duration <= 0)
    return 0
  return Math.min(100, Math.max(2, Math.round((record.lastTime / duration) * 100)))
})
const historyWatchLabel = computed(() =>
  historyRecord.value ? formatRelativeWatchTime(historyRecord.value.watchedAt) : '',
)
const historyWatchTitle = computed(() => {
  const record = historyRecord.value
  if (!record)
    return ''
  const dateText = new Date(record.watchedAt).toLocaleString('zh-CN', { hour12: false })
  if (record.lastTime && record.lastTime > 0)
    return `观看于 ${dateText} · 看到 ${formatTime(record.lastTime)}`
  return `观看于 ${dateText}`
})
const releaseDateLabel = computed(() => {
  if (isAvEntry.value)
    return props.entry.meta?.releaseDate || (props.entry.meta?.year ? String(props.entry.meta.year) : '')
  return props.entry.meta?.year || props.entry.meta?.releaseDate?.slice(0, 4) || ''
})

const durationLabel = computed(() => {
  if (props.entry.maxDuration > 0)
    return formatTime(props.entry.maxDuration)
  if (props.entry.meta?.duration)
    return `${props.entry.meta.duration} 分钟`
  return ''
})

function formatCompactCount(count: number): string {
  if (count >= 10000)
    return `${(count / 10000).toFixed(1).replace(/\.0$/, '')}万`
  if (count >= 1000)
    return `${(count / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return String(count)
}

const ratingBadge = computed(() => {
  const rating = props.entry.meta?.rating
  if (!rating || !Number.isFinite(rating) || rating <= 0)
    return null
  const scoreText = rating.toFixed(rating >= 10 ? 1 : 2).replace(/\.00$/, '.0')
  const count = props.entry.meta?.ratingCount
  const hasCount = Boolean(count && Number.isFinite(count) && count > 0)
  const countText = hasCount ? formatCompactCount(count!) : ''
  const title = hasCount
    ? `评分 ${scoreText}（${count!.toLocaleString()} 人评价）`
    : `评分 ${scoreText}`
  return { scoreText, countText, title }
})

function cleanupResource() {
  activeController?.abort()
  activeController = null
  if (imgRef.value)
    imgRef.value.removeAttribute('src')
  activeResource?.dispose()
  activeResource = null
  loadedMediaKey = ''
  thumbUrl.value = ''
  isRightHalfPortrait.value = false
}

function handleThumbLoad(event: Event) {
  const image = event.currentTarget as HTMLImageElement | null
  if (!image)
    return
  isRightHalfPortrait.value = shouldCropRightHalfForPortrait(
    image.naturalWidth,
    image.naturalHeight,
    props.entry.externalId,
    props.entry.kind,
  )
}

async function refreshThumb(keepCurrentWhileLoading = false) {
  activeController?.abort()
  activeController = null
  if (!hasEnteredViewport.value) {
    cleanupResource()
    return
  }
  if (!keepCurrentWhileLoading)
    cleanupResource()

  const controller = new AbortController()
  activeController = controller

  const candidates = getCoverCandidates(props.entry.meta)
  try {
    const resource = await loadCachedPosterThumbUrl(
      props.entry.mediaKey,
      candidates,
      controller.signal,
      { hasCustomCover: store.customCoverKeys.has(props.entry.mediaKey) },
    )
    if (controller.signal.aborted || activeController !== controller) {
      resource?.dispose()
      return
    }
    const prevResource = activeResource
    activeResource = resource ?? null
    thumbUrl.value = resource?.url ?? ''
    loadedMediaKey = resource ? props.entry.mediaKey : ''
    if (!resource)
      isRightHalfPortrait.value = false
    if (prevResource && prevResource !== resource)
      prevResource.dispose()
  }
  catch {
    // 取消或图片失败时回退占位视图
  }
}

const { stop: stopObserving } = useIntersectionObserver(
  cardRef,
  (entries) => {
    if (!entries.some(item => item.isIntersecting))
      return
    hasEnteredViewport.value = true
    stopObserving()
  },
  { rootMargin: '600px 0px' },
)

watch(
  [
    hasEnteredViewport,
    () => props.entry.mediaKey,
    () => props.entry.meta?.coverUrl,
    () => props.entry.meta?.updatedAt,
    () => store.customCoverVersions[props.entry.mediaKey],
  ],
  ([visible, mediaKey]) => {
    if (!visible)
      return
    const keepCurrent = Boolean(thumbUrl.value) && mediaKey === loadedMediaKey
    void refreshThumb(keepCurrent)
  },
  { immediate: true },
)

watch(
  [hasEnteredViewport, () => props.entry.mediaKey, () => props.entry.meta],
  ([visible, mediaKey, meta]) => {
    if (visible && meta === null && (props.entry.kind === 'jav' || props.entry.kind === 'movie' || props.entry.kind === 'tv'))
      store.enqueueScrape(mediaKey)
  },
  { immediate: true },
)

onActivated(() => {
  if (!hasEnteredViewport.value)
    return
  if (!thumbUrl.value)
    void refreshThumb(false)
  if (
    props.entry.meta === null
    && (props.entry.kind === 'jav' || props.entry.kind === 'movie' || props.entry.kind === 'tv')
  ) {
    store.enqueueScrape(props.entry.mediaKey)
  }
})

onDeactivated(() => {
  store.cancelScrape(props.entry.mediaKey)
  if (activeController) {
    activeController.abort()
    activeController = null
  }
})

onUnmounted(() => {
  stopObserving()
  store.cancelScrape(props.entry.mediaKey)
  cleanupResource()
})

function handleCardClick(event: MouseEvent) {
  if (props.selectable || event.shiftKey || event.metaKey || event.ctrlKey) {
    event.preventDefault()
    emit('selectClick', event)
    return
  }
  openDetail()
}

function handleCardActivate() {
  if (props.selectable) {
    emit('toggleSelect')
    return
  }
  openDetail()
}

function openDetail() {
  void router.push({
    name: 'library-detail',
    params: { mediaKey: props.entry.mediaKey },
  })
}

function playPrimary() {
  if (!primaryFile.value)
    return
  const historyPickCode = historyRecord.value?.pickCode
  const targetPickCode = historyPickCode && props.entry.files.some(file => file.pickCode === historyPickCode)
    ? historyPickCode
    : primaryFile.value.pickCode
  store.openPlayerOverlay(targetPickCode)
}
</script>
