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
      <PosterGrid />
    </div>
    <ActorProfileRail :actor-name="store.filter.actor" />
  </div>
  <PosterGrid v-else />
</template>

<script setup lang="ts">
import { useTitle } from '@vueuse/core'
import { nextTick, onActivated, onMounted } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { t } from '@/i18n'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import ActorProfileRail from './components/ActorProfileRail.vue'
import PosterGrid from './components/PosterGrid.vue'

defineOptions({ name: 'LibraryWall' })

const pageTitle = useTitle('影视库 · 115Master Fusion')

const store = useMediaLibraryStore()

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
