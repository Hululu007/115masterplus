<template>
  <div :class="styles.container.main">
    <div :class="styles.container.content">
      <!-- 加载中 -->
      <template v-if="loading">
        <div :class="styles.header.container">
          <div :class="styles.header.title">
            <div :class="styles.skeleton.title" />
          </div>
        </div>
        <div :class="styles.actors.container">
          <div v-for="i in 3" :key="i" :class="styles.actors.item">
            <div :class="styles.actors.content">
              <div :class="styles.skeleton.avatar" />
              <div :class="styles.skeleton.name" />
            </div>
          </div>
        </div>
        <div :class="styles.content.container">
          <div v-for="i in 5" :key="i" :class="styles.content.item">
            <div :class="styles.skeleton.contentLine" />
          </div>
        </div>
      </template>

      <!-- 无本地数据 -->
      <template v-else-if="!meta">
        <Empty
          :class="styles.states.empty"
          description="暂无影片信息，请先在影视库详情页完成刮削"
          size="2xl"
        />
      </template>

      <!-- 统一展示影视库详情元数据 -->
      <template v-else>
        <!-- 顶部来源 / 类型 / 评分徽标 -->
        <div v-if="hasTopBadges" class="flex flex-wrap items-center justify-end gap-1.5">
          <span
            v-if="meta.source"
            class="badge badge-primary badge-soft badge-sm rounded-full"
          >
            {{ meta.source }}
          </span>
          <span
            v-if="meta.kind === 'movie' || meta.kind === 'tv'"
            class="badge badge-ghost badge-sm rounded-full"
          >
            {{ meta.kind === 'tv' ? '剧集' : '电影' }}
          </span>
          <span
            v-if="meta.rating"
            class="badge badge-warning badge-soft badge-sm rounded-full tabular-nums"
          >
            {{ `★ ${meta.rating.toFixed(1)}` }}
          </span>
        </div>

        <!-- 标题 -->
        <div :class="styles.header.container">
          <div :class="styles.header.title">
            <span>{{ meta.title }}</span>
          </div>
          <p
            v-if="meta.originalTitle && meta.originalTitle !== meta.title"
            class="text-base-content/55 mt-1 text-sm"
          >
            {{ meta.originalTitle }}
          </p>
        </div>

        <!-- 简介 -->
        <p
          v-if="meta.overview"
          class="text-base-content/80 text-sm leading-6"
        >
          {{ meta.overview }}
        </p>

        <!-- 演员列表 -->
        <div v-if="meta.actors.length > 0" :class="styles.actors.container">
          <div v-for="actor in meta.actors" :key="actor.name" :class="styles.actors.item">
            <a
              v-if="actor.url"
              :class="styles.actors.content"
              :href="actor.url"
              target="_blank"
              rel="noreferrer"
            >
              <div :class="styles.actors.avatarWrapper">
                <div :class="styles.actors.avatarContainer">
                  <Image
                    :src="getActorImageSource(actor)"
                    :alt="actor.name"
                    :loader="getActorLoader(actor)"
                    :fallback="getActorFallback(actor)"
                    class="aspect-square w-full rounded-full"
                    fit="cover"
                  />
                </div>
                <span
                  v-if="actor.sex !== undefined"
                  :class="[
                    styles.actors.sexBadge.base,
                    actor.sex === 1 ? styles.actors.sexBadge.female : styles.actors.sexBadge.male,
                  ]"
                >
                  {{ actor.sex === 1 ? '♀' : '♂' }}
                </span>
              </div>
              <span :class="styles.actors.name">
                {{ actor.name }}
              </span>
            </a>
            <div v-else :class="styles.actors.content">
              <div :class="styles.actors.avatarWrapper">
                <div :class="styles.actors.avatarContainer">
                  <Image
                    :src="getActorImageSource(actor)"
                    :alt="actor.name"
                    :loader="getActorLoader(actor)"
                    :fallback="getActorFallback(actor)"
                    class="aspect-square w-full rounded-full"
                    fit="cover"
                  />
                </div>
                <span
                  v-if="actor.sex !== undefined"
                  :class="[
                    styles.actors.sexBadge.base,
                    actor.sex === 1 ? styles.actors.sexBadge.female : styles.actors.sexBadge.male,
                  ]"
                >
                  {{ actor.sex === 1 ? '♀' : '♂' }}
                </span>
              </div>
              <span :class="styles.actors.name">
                {{ actor.name }}
              </span>
            </div>
          </div>
        </div>

        <!-- 详细字段 -->
        <div :class="styles.content.container">
          <div v-if="isJav && meta.externalId" :class="styles.content.item">
            <span :class="styles.content.label">番号</span>
            <span :class="styles.content.value">
              <a
                v-if="meta.detailUrl"
                :href="meta.detailUrl"
                target="_blank"
                rel="noreferrer"
                :class="styles.content.link"
              >
                {{ meta.externalId }}
              </a>
              <span v-else>{{ meta.externalId }}</span>
              <CopyButton :text="meta.externalId" />
            </span>
          </div>

          <div :class="styles.content.item">
            <span :class="styles.content.label">{{ isJav ? '日期' : '上映' }}</span>
            <span :class="styles.content.value">
              {{ releaseDateText }}
            </span>
          </div>

          <div v-if="meta.duration" :class="styles.content.item">
            <span :class="styles.content.label">时长</span>
            <span :class="styles.content.value">
              {{ format.duration(meta.duration) ?? '-' }}
            </span>
          </div>

          <div :class="styles.content.item">
            <span :class="styles.content.label">导演</span>
            <span :class="styles.content.value">
              {{ meta.directors.length > 0 ? meta.directors.join(' / ') : '-' }}
            </span>
          </div>

          <div v-if="meta.studio" :class="styles.content.item">
            <span :class="styles.content.label">片商</span>
            <span :class="styles.content.value">{{ meta.studio }}</span>
          </div>

          <div v-if="meta.publisher && meta.publisher !== meta.studio" :class="styles.content.item">
            <span :class="styles.content.label">发行</span>
            <span :class="styles.content.value">{{ meta.publisher }}</span>
          </div>

          <div :class="styles.content.item">
            <span :class="styles.content.label">{{ isJav ? '类别' : '类型' }}</span>
            <span v-if="meta.genres.length === 0" :class="styles.content.value">-</span>
            <span v-else :class="styles.content.value">
              <span v-for="genre in meta.genres" :key="genre" :class="styles.content.badge">
                {{ genre }}
              </span>
            </span>
          </div>

          <div v-if="!isJav && meta.detailUrl" :class="styles.content.item">
            <span :class="styles.content.label">详情</span>
            <span :class="styles.content.value">
              <a :href="meta.detailUrl" target="_blank" rel="noreferrer" :class="styles.content.link">
                {{ meta.source || '查看来源' }}
              </a>
            </span>
          </div>
        </div>

        <!-- 剧照缩略图 -->
        <div
          v-if="meta.previews && meta.previews.length > 0"
          ref="movieInfoThumb"
          :class="styles.thumbnails.container"
        >
          <template
            v-for="(item, index) in meta.previews"
            :key="getPreviewKey(item, index)"
          >
            <a
              v-if="!failedPreviews.has(getPreviewKey(item, index))"
              :class="styles.thumbnails.item"
              :href="item.raw || item.thumbnail"
            >
              <Image
                :src="item.raw || item.thumbnail || ''"
                alt="剧照"
                :loader="getPreviewLoader(item, index)"
                :fallback="getPreviewFallback(item, index, getPreviewKey(item, index))"
                class="size-full"
                fit="cover"
                lazy
              />
            </a>
          </template>
        </div>
      </template>
    </div>
  </div>
</template>

<script lang="ts" setup>
import type { useDataMovieInfo } from '@/pages/video/data/useDataMovieInfo'
import type { MediaActor, MediaPreview } from '@/utils/mediaIndex'
import { Empty, Image } from '@115master/ui'
import { format } from '@115master/utils'
import PhotoSwipe from 'photoswipe'
import PhotoSwipeLightbox from 'photoswipe/lightbox'
import {
  computed,
  h,
  nextTick,
  ref,
  watch,
} from 'vue'
import { clsx } from '@/utils/clsx'
import { createFanzaPreviewLoader, createGMImageFallbackLoader } from '@/utils/imageLoader'
import { appLogger } from '@/utils/logger'
import { normalizeActorName } from '../../data/actorFaces'
import CopyButton from './components/CopyButton.vue'
import 'photoswipe/style.css'

const props = defineProps<{
  movieInfos: ReturnType<typeof useDataMovieInfo>
}>()
const logger = appLogger.sub('MovieInfo')

const styles = clsx({
  container: {
    main: 'relative flex flex-col',
    content: 'flex flex-col gap-6',
  },
  skeleton: {
    title: 'skeleton h-10 w-4/5',
    avatar: 'skeleton h-15 w-15 shrink-0 rounded-full',
    name: 'skeleton h-4 w-20',
    contentLine: 'skeleton h-4 w-xs',
  },
  states: {
    empty: 'mx-auto my-20',
  },
  header: {
    container: '',
    title: 'text-base-content text-xl font-bold break-words break-all',
  },
  actors: {
    container: 'flex flex-wrap gap-2',
    item: 'relative w-fit',
    content: 'flex w-full items-center gap-3 no-underline',
    avatarWrapper: 'avatar relative',
    avatarContainer: 'w-18 rounded-full',
    name: 'text-base-content pr-2 text-base',
    sexBadge: {
      base: 'text-secondary-content absolute -top-0.5 -right-0.5 flex h-4 w-4 rotate-45 items-center justify-center rounded-full text-xs',
      female: 'bg-secondary/80',
      male: 'bg-primary/80',
    },
  },
  content: {
    container: 'flex flex-col gap-3',
    item: 'flex gap-2 text-sm',
    label: 'text-base-content/50 min-w-10',
    value: 'flex flex-wrap items-center gap-2',
    link: 'link',
    badge: 'badge badge-neutral rounded-full',
  },
  thumbnails: {
    container:
      'grid grid-cols-3 gap-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-9',
    item: 'aspect-square overflow-hidden hover:opacity-80',
  },
})

const movieInfoThumb = ref<HTMLElement | null>(null)
const lightbox = ref<PhotoSwipeLightbox | null>(null)
const failedPreviews = ref(new Set<string>())

/** 默认头像（灰色的人形轮廓） */
const DEFAULT_AVATAR
  = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0iI2NjYyI+PHBhdGggZD0iTTEyIDJDNi40OCAyIDIgNi40OCAyIDEyczQuNDggMTAgMTAgMTAgMTAtNC40OCAxMC0xMFMxNy41MiAyIDEyIDJ6bTAgM2MxLjY2IDAgMyAxLjM0IDMgM3MtMS4zNCAzLTMgMy0zLTEuMzQtMy0zIDEuMzQtMyAzLTN6bTAgMTQuMmMtMi41IDAtNC43MS0xLjI4LTYtMy4yMi4wMy0xLjk5IDQtMy4wOCA2LTMuMDggMS45OSAwIDUuOTcgMS4wOSA2IDMuMDgtMS4yOSAxLjk0LTMuNSAzLjIyLTYgMy4yMnoiLz48L3N2Zz4='

const meta = computed(() => props.movieInfos.libraryMetaState.state.value)
const loading = computed(() => props.movieInfos.libraryMetaState.isLoading.value)
const isJav = computed(() => meta.value?.kind === 'jav')
const hasTopBadges = computed(() => Boolean(meta.value && (meta.value.source || meta.value.kind === 'movie' || meta.value.kind === 'tv' || meta.value.rating)))
const releaseDateText = computed(() =>
  meta.value?.releaseDate || (meta.value?.year ? String(meta.value.year) : '-'),
)

function isPlaceholderActorFace(url: string) {
  return /nowprinting|no[-_]?image|no[-_]?photo|placeholder/i.test(url)
}

function getCookiePartition(referer?: string) {
  if (!referer)
    return undefined
  try {
    const url = new URL(referer)
    url.hostname = url.hostname.replace(/^www\./i, '')
    return { topLevelSite: url.origin }
  }
  catch {
    return undefined
  }
}

function getActorImageCandidates(actor: MediaActor) {
  const actorName = normalizeActorName(actor.name)
  const gfriendsMatches = props.movieInfos.gfriendsActorFaces.value
    .filter(candidate => normalizeActorName(candidate.name) === actorName)
    .map(candidate => ({
      url: candidate.face?.trim() || '',
      referer: candidate.url || candidate.faceReferer,
    }))

  const detailReferer = actor.avatarReferer || actor.url || meta.value?.detailUrl
  const primary = actor.avatarUrl?.trim()
    ? [{ url: actor.avatarUrl.trim(), referer: detailReferer }]
    : []

  const usedUrls = new Set<string>()
  return [...gfriendsMatches, ...primary].flatMap((candidate) => {
    if (!candidate.url || isPlaceholderActorFace(candidate.url) || usedUrls.has(candidate.url))
      return []
    usedUrls.add(candidate.url)
    return [{
      url: candidate.url,
      referer: candidate.referer,
      cookiePartition: getCookiePartition(candidate.referer),
    }]
  })
}

function getActorImageSource(actor: MediaActor) {
  return getActorImageCandidates(actor)[0]?.url || DEFAULT_AVATAR
}

function getActorLoader(actor: MediaActor) {
  const candidates = getActorImageCandidates(actor)
  return candidates.length
    ? createGMImageFallbackLoader(candidates, {
        transform: { maxHeight: 256, maxWidth: 256 },
      })
    : undefined
}

function getActorFallback(actor: MediaActor) {
  const urls = getActorImageCandidates(actor).map(candidate => candidate.url)
  let index = 0
  return () => h('img', {
    alt: actor.name,
    class: 'block size-full object-cover',
    referrerpolicy: 'no-referrer',
    src: urls[0] || DEFAULT_AVATAR,
    onError: (event: Event) => {
      const image = event.currentTarget as HTMLImageElement
      index += 1
      image.src = urls[index] || DEFAULT_AVATAR
    },
  })
}

function getPreviewUrls(item: MediaPreview) {
  return Array.from(new Set([item.raw, item.thumbnail].filter(Boolean))) as string[]
}

function getPreviewCandidates(item: MediaPreview) {
  const referer = meta.value?.detailUrl
  return getPreviewUrls(item).map(url => ({
    url,
    referer,
    cookiePartition: getCookiePartition(referer),
  }))
}

function getPreviewLoader(item: MediaPreview, index: number) {
  const candidates = getPreviewCandidates(item)
  if (!candidates.length)
    return undefined
  if (isJav.value && meta.value?.externalId) {
    return createFanzaPreviewLoader({
      avNumber: meta.value.externalId,
      title: meta.value.title,
      index,
      fallbacks: candidates,
    })
  }
  return createGMImageFallbackLoader(candidates)
}

function getPreviewFallback(item: MediaPreview, _index: number, key: string) {
  const urls = getPreviewCandidates(item).map(candidate => candidate.url)
  let fallbackIndex = 0
  return () => h('img', {
    alt: '剧照',
    class: 'block size-full object-cover',
    referrerpolicy: 'no-referrer',
    src: urls[0],
    onError: (event: Event) => {
      const image = event.currentTarget as HTMLImageElement
      fallbackIndex += 1
      if (urls[fallbackIndex]) {
        image.src = urls[fallbackIndex]
        return
      }
      hidePreview(key)
    },
  })
}

function getPreviewKey(item: MediaPreview, index: number) {
  return item.thumbnail || item.raw || String(index)
}

function hidePreview(key: string) {
  logger.info('移除加载失败的剧照', key)
  failedPreviews.value = new Set([...failedPreviews.value, key])
}

watch(
  () => [meta.value?.mediaKey, meta.value?.detailUrl, meta.value?.previews?.length],
  () => {
    failedPreviews.value = new Set()
  },
)

watch(movieInfoThumb, async () => {
  if (!movieInfoThumb.value)
    return
  lightbox.value?.destroy()
  await nextTick()
  lightbox.value = new PhotoSwipeLightbox({
    gallery: movieInfoThumb.value,
    children: 'a',
    pswpModule: PhotoSwipe,
    mouseMovePan: true,
    initialZoomLevel: 'fit',
    wheelToZoom: true,
  })
  lightbox.value.init()
  lightbox.value.addFilter('domItemData', (itemData, element) => {
    const image = element.querySelector('img')
    if (image?.currentSrc || image?.src)
      itemData.src = image.currentSrc || image.src
    itemData.width = image?.naturalWidth
    itemData.height = image?.naturalHeight
    return itemData
  })
})
</script>
