<template>
  <div :class="styles.playlist.container">
    <div data-app-playlist-header :class="styles.playlist.header.root">
      <div :class="styles.playlist.header.title">
        <Icon :name="I.PLAYLIST" class="size-5" />
        播放列表
        <span
          v-if="playlist.state?.data?.length && playlist.state?.data?.length > 0"
          :class="styles.playlist.header.count"
        >({{ playlist.state?.data.length }})</span>
      </div>
      <Button
        variant="ghost"
        shape="circle"
        aria-label="关闭播放列表"
        title="关闭播放列表"
        :class="styles.playlist.header.close"
        @click="emit('close')"
      >
        <Icon :name="I.CLOSE" :class="styles.playlist.header.closeIcon" />
      </Button>
    </div>

    <div
      data-app-playlist-scroll
      :class="[scrollbar(), styles.playlist.content]"
    >
      <div v-if="playlist.error" class="flex flex-col items-center gap-3">
        <StatusFeedback status="info" v-bind="errorFeedback(playlist.error)" />
        <Button
          size="xs"
          variant="soft"
          class="rounded-full"
          @click="playlist.retry()"
        >
          重试加载
        </Button>
      </div>
      <div v-else-if="playlist.isLoading || (!playlist.isLoading && !playlist.isReady)">
        <div class="skeleton h-24 w-full rounded-lg" />
      </div>
      <template v-else>
        <PlaylistItem
          v-for="item in playlist.state?.data"
          ref="playlistItemRefs"
          :key="item.pc"
          :item="item"
          :active="item.pc === pickCode"
          :media-key="props.mediaKeyMap?.get(item.pc)"
          @play="handlePlay"
          @open-detail="mediaKey => emit('openDetail', mediaKey)"
        />
        <div :class="styles.playlist.divider" />
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Share } from '@115master/drive115'
import type PlaylistItemVue from './item.vue'
import type { useDataPlaylist } from '@/pages/video/data/useDataPlaylist'
import { Button, scrollbar, StatusFeedback } from '@115master/ui'
import { nextTick, useTemplateRef, watch } from 'vue'
import { I, Icon } from '@/icons'
import { clsx } from '@/utils/clsx'
import { errorFeedback } from '@/utils/errorFeedback'
import PlaylistItem from './item.vue'

const props = defineProps<{
  playlist: ReturnType<typeof useDataPlaylist>
  pickCode?: string
  mediaKeyMap?: Map<string, string>
}>()

const emit = defineEmits<{
  play: [item: Share.Entity.FilesItem]
  close: []
  openDetail: [mediaKey: string]
}>()

/** 样式常量定义 */
const styles = clsx({
  playlist: {
    container: [
      'text-base-content relative box-border flex h-full min-h-0 w-full flex-col overflow-hidden',
      '[--app-playlist-space:calc(var(--spacing)*4)]',
      '[--app-playlist-header-height:calc(var(--spacing)*16+var(--app-playlist-handle-space,0rem))]',
    ],
    header: {
      root: [
        'ui-z-raised absolute inset-x-0 top-0',
        'flex flex-shrink-0 items-center justify-between',
        'h-(--app-playlist-header-height)',
        'px-(--app-playlist-space) pb-4',
        'pt-[calc(var(--spacing)*4+var(--app-playlist-handle-space,0rem))]',
        'text-base-content',
        'app-playlist-header-fade',
      ],
      title: 'flex items-center gap-2.5 text-xl font-medium tracking-tight',
      count: 'text-base-content/70 text-sm tracking-wide',
      close: '',
      closeIcon: 'size-6',
    },
    content: [
      'flex min-h-0 flex-1 flex-col gap-5',
      'overflow-y-auto overscroll-contain',
      'px-(--app-playlist-space) pt-[var(--app-playlist-header-height)]',
      '[--ui-scrollbar-track-inset-start:var(--app-playlist-header-height)]',
    ],
    divider: 'divider text-base-content/30 mx-auto w-1/3',
  },
})

const playlistItemRefs
  = useTemplateRef<InstanceType<typeof PlaylistItemVue>[]>('playlistItemRefs')

/** 点击播放 */
function handlePlay(item: Share.Entity.FilesItem) {
  if (item.pc === props.pickCode) {
    return
  }
  emit('play', item)
}

/**
 * 滚动到激活的项目
 */
async function scrollToActiveItem(withAnimation = true) {
  await nextTick()

  if (!playlistItemRefs.value)
    return

  /** 查找激活的项目 */
  const activeItemRef = playlistItemRefs.value.find(ref => ref.$props.active)
  if (!activeItemRef)
    return

  activeItemRef.$el.scrollIntoView({
    behavior: withAnimation ? 'smooth' : 'instant',
    block: 'center',
  })
}

/** 监听 pickCode 的变化，滚动到激活的项目 */
watch(
  [() => props.playlist.state],
  () => scrollToActiveItem(false),
)

watch(
  () => props.pickCode,
  () => scrollToActiveItem(true),
)
</script>

<style>
.app-playlist-drawer.ui-drawer--bottom {
  --app-playlist-handle-space: var(--ui-drawer-handle-size);
}

.app-playlist-header-fade::before {
  position: absolute;
  inset: 0;
  z-index: var(--ui-z-under);
  background: linear-gradient(
    to bottom,
    var(--color-base-100) 0%,
    color-mix(in oklab, var(--color-base-100) 72%, transparent) 58%,
    transparent 100%
  );
  content: '';
}
</style>
