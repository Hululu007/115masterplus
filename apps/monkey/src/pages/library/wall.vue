<template>
  <p
    v-if="store.filter.keyword.trim()"
    class="text-base-content/45 mb-2 px-(--main-content-gutter) text-[11px] leading-4"
  >
    {{ t('header.searchLibraryHint') }}
  </p>
  <div
    v-if="store.filter.actor && store.filter.view !== 'cinema'"
    class="flex w-full flex-col gap-5 px-(--main-content-gutter) lg:flex-row lg:items-start"
  >
    <div class="min-w-0 flex-1 [&_>div]:px-0">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="演员作品视图切换"
          class="bg-base-200/70 border-base-content/10 inline-flex items-center rounded-full border p-0.5 text-xs"
        >
          <button
            type="button"
            role="tab"
            :aria-selected="actorViewMode === 'grid'"
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 transition-colors"
            :class="actorViewMode === 'grid'
              ? 'bg-primary text-primary-content font-medium shadow-xs'
              : 'text-base-content/70 hover:text-base-content'"
            @click="actorViewMode = 'grid'"
          >
            <Icon :name="I.GRID" class="size-3.5" />
            <span>海报墙</span>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="actorViewMode === 'list'"
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 transition-colors"
            :class="actorViewMode === 'list'
              ? 'bg-primary text-primary-content font-medium shadow-xs'
              : 'text-base-content/70 hover:text-base-content'"
            @click="actorViewMode = 'list'"
          >
            <Icon :name="I.LIST" class="size-3.5" />
            <span>列表整理</span>
          </button>
        </div>

        <span class="text-base-content/55 text-xs tabular-nums">
          共 {{ store.filteredEntries.length }} 部作品
        </span>
      </div>

      <ActorWorkListView v-if="actorViewMode === 'list'" />
      <PosterGrid v-else />
    </div>
    <ActorProfileRail :actor-name="store.filter.actor" />
  </div>
  <PosterGrid v-else />
</template>

<script setup lang="ts">
import { useStorage, useTitle } from '@vueuse/core'
import { nextTick, onActivated, onMounted } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { t } from '@/i18n'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import ActorProfileRail from './components/ActorProfileRail.vue'
import ActorWorkListView from './components/ActorWorkListView.vue'
import PosterGrid from './components/PosterGrid.vue'

defineOptions({ name: 'LibraryWall' })

const pageTitle = useTitle('影视库 · 115Master Fusion')

const store = useMediaLibraryStore()
const actorViewMode = useStorage<'grid' | 'list'>('115master:actor-view-mode', 'grid')

function restoreScroll() {
  if (store.scrollTop > 0) {
    void nextTick().then(() => {
      requestAnimationFrame(() => {
        window.scrollTo({ top: store.scrollTop, behavior: 'auto' })
      })
    })
  }
}

onMounted(async () => {
  await store.init()
  restoreScroll()
})

onActivated(() => {
  pageTitle.value = '影视库 · 115Master Fusion'
  restoreScroll()
})

onBeforeRouteLeave(() => {
  store.scrollTop = window.scrollY
})
</script>
