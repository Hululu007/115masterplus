<template>
  <div
    v-if="visible"
    class="px-(--main-content-gutter) pb-3"
  >
    <div
      class="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.06] bg-[#18181B]/95 px-3.5 py-2.5 text-xs backdrop-blur-md"
    >
      <!-- 隐藏低频演员（≤ x 部） -->
      <div class="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          class="btn btn-xs shrink-0 gap-1 rounded-full font-normal whitespace-nowrap"
          :class="actorFilter.hideLowFreq.value
            ? 'border-none bg-[#B6F508] font-semibold text-[#09090B] hover:bg-[#c6ff29]'
            : 'btn-ghost text-[#A1A1AA] hover:text-[#F4F4F5]'"
          :aria-pressed="actorFilter.hideLowFreq.value"
          :title="`隐藏作品数 ≤ ${actorFilter.safeLowFreqMaxWorks.value} 部的低频演员`"
          @click="actorFilter.hideLowFreq.value = !actorFilter.hideLowFreq.value"
        >
          <Icon :name="actorFilter.hideLowFreq.value ? I.PREVIEW_OFF : I.VIEW" class="text-sm" />
          <span>隐藏低频演员</span>
          <span class="tabular-nums opacity-75">({{ lowFreqCount }})</span>
        </button>
        <div
          class="flex shrink-0 items-center gap-1 rounded-full border border-white/[0.08] bg-[#121215] px-2 py-0.5"
          title="自定义低频演员作品数上限（隐藏作品数 ≤ 该值的演员）"
        >
          <span class="shrink-0 whitespace-nowrap text-[#71717A]">≤</span>
          <input
            v-model.number="lowFreqMaxDraft"
            type="number"
            :min="ACTOR_LOW_FREQ_MIN_WORKS"
            :max="ACTOR_LOW_FREQ_MAX_WORKS"
            aria-label="低频演员作品数上限"
            class="w-10 bg-transparent text-center text-xs text-[#F4F4F5] tabular-nums outline-none"
            @change="commitLowFreqMaxDraft"
            @blur="commitLowFreqMaxDraft"
          >
          <span class="shrink-0 whitespace-nowrap text-[#71717A]">部</span>
        </div>
      </div>

      <!-- 作品数 -->
      <div class="flex shrink-0 items-center gap-1">
        <span class="mr-0.5 shrink-0 whitespace-nowrap text-[#71717A]">作品数</span>
        <button
          v-for="option in ACTOR_MIN_WORKS_OPTIONS"
          :key="option.value"
          type="button"
          class="btn btn-xs shrink-0 rounded-full font-normal whitespace-nowrap"
          :class="actorFilter.minWorks.value === option.value
            ? 'border-none bg-[#B6F508] font-semibold text-[#09090B] hover:bg-[#c6ff29]'
            : 'btn-ghost text-[#A1A1AA] hover:text-[#F4F4F5]'"
          @click="actorFilter.minWorks.value = option.value"
        >
          {{ option.label }}
        </button>
      </div>

      <!-- 最近入库 -->
      <div class="flex shrink-0 items-center gap-1">
        <span class="mr-0.5 shrink-0 whitespace-nowrap text-[#71717A]">最近入库</span>
        <button
          v-for="option in ACTOR_RECENT_DAYS_OPTIONS"
          :key="String(option.value ?? 'all')"
          type="button"
          class="btn btn-xs shrink-0 rounded-full font-normal whitespace-nowrap"
          :class="actorFilter.recentDays.value === option.value
            ? 'border-none bg-[#B6F508] font-semibold text-[#09090B] hover:bg-[#c6ff29]'
            : 'btn-ghost text-[#A1A1AA] hover:text-[#F4F4F5]'"
          @click="actorFilter.recentDays.value = option.value"
        >
          {{ option.label }}
        </button>
      </div>

      <!-- 年龄 -->
      <div
        class="flex shrink-0 items-center gap-1"
        :title="`基于已缓存个人资料的生日/年龄筛选（当前已缓存 ${cachedAgeCount} 位）`"
      >
        <span class="mr-0.5 shrink-0 whitespace-nowrap text-[#71717A]">年龄</span>
        <button
          v-for="option in ACTOR_AGE_RANGE_OPTIONS"
          :key="option.value"
          type="button"
          class="btn btn-xs shrink-0 rounded-full font-normal whitespace-nowrap"
          :class="actorFilter.ageRange.value === option.value
            ? 'border-none bg-[#B6F508] font-semibold text-[#09090B] hover:bg-[#c6ff29]'
            : 'btn-ghost text-[#A1A1AA] hover:text-[#F4F4F5]'"
          @click="actorFilter.ageRange.value = option.value"
        >
          {{ option.label }}
        </button>
      </div>

      <!-- 影片类型（题材） -->
      <div v-if="groupedGenres.length > 0" class="flex shrink-0 items-center gap-1.5">
        <label class="flex shrink-0 items-center gap-1.5">
          <span class="shrink-0 whitespace-nowrap text-[#71717A]">影片类型</span>
          <select
            v-model="actorFilter.genre.value"
            aria-label="按影片类型筛选演员"
            class="select select-xs select-bordered w-auto max-w-36 min-w-24 rounded-lg border-white/[0.08] bg-[#121215] text-[#F4F4F5]"
          >
            <option :value="undefined">全部类型</option>
            <optgroup
              v-for="group in groupedGenres"
              :key="group.key"
              :label="`${group.label} (${group.items.length})`"
            >
              <option
                v-for="item in group.items"
                :key="item.name"
                :value="item.name"
              >
                {{ item.name }} ({{ item.count }})
              </option>
            </optgroup>
          </select>
        </label>
        <button
          type="button"
          class="btn btn-xs shrink-0 rounded-full whitespace-nowrap"
          :class="genreBrowserOpen ? 'border-none bg-[#B6F508] font-semibold text-[#09090B] hover:bg-[#c6ff29]' : 'btn-ghost font-normal text-[#A1A1AA] hover:text-[#F4F4F5]'"
          :aria-expanded="genreBrowserOpen"
          @click="genreBrowserOpen = !genreBrowserOpen"
        >
          分类浏览
        </button>
      </div>

      <!-- 罩杯 -->
      <div
        class="flex shrink-0 items-center gap-1"
        :title="`基于已缓存个人资料的罩杯筛选（当前已缓存 ${cachedCupCount} 位）`"
      >
        <span class="mr-0.5 shrink-0 whitespace-nowrap text-[#71717A]">罩杯</span>
        <button
          v-for="option in ACTOR_CUP_RANGE_OPTIONS"
          :key="option.value"
          type="button"
          class="btn btn-xs shrink-0 rounded-full font-normal whitespace-nowrap"
          :class="actorFilter.cupRange.value === option.value
            ? 'border-none bg-[#B6F508] font-semibold text-[#09090B] hover:bg-[#c6ff29]'
            : 'btn-ghost text-[#A1A1AA] hover:text-[#F4F4F5]'"
          @click="actorFilter.cupRange.value = option.value"
        >
          {{ option.label }}
        </button>
      </div>

      <!-- 身高 -->
      <div
        class="flex shrink-0 items-center gap-1"
        :title="`基于已缓存个人资料的身高筛选（当前已缓存 ${cachedHeightCount} 位）`"
      >
        <span class="mr-0.5 shrink-0 whitespace-nowrap text-[#71717A]">身高</span>
        <button
          v-for="option in ACTOR_HEIGHT_RANGE_OPTIONS"
          :key="option.value"
          type="button"
          class="btn btn-xs shrink-0 rounded-full font-normal whitespace-nowrap"
          :class="actorFilter.heightRange.value === option.value
            ? 'border-none bg-[#B6F508] font-semibold text-[#09090B] hover:bg-[#c6ff29]'
            : 'btn-ghost text-[#A1A1AA] hover:text-[#F4F4F5]'"
          @click="actorFilter.heightRange.value = option.value"
        >
          {{ option.label }}
        </button>
      </div>

      <!-- 头像 -->
      <div class="flex shrink-0 items-center gap-1">
        <span class="mr-0.5 shrink-0 whitespace-nowrap text-[#71717A]">头像</span>
        <button
          v-for="option in ACTOR_AVATAR_OPTIONS"
          :key="option.value"
          type="button"
          class="btn btn-xs shrink-0 rounded-full font-normal whitespace-nowrap"
          :class="actorFilter.avatar.value === option.value
            ? 'border-none bg-[#B6F508] font-semibold text-[#09090B] hover:bg-[#c6ff29]'
            : 'btn-ghost text-[#A1A1AA] hover:text-[#F4F4F5]'"
          @click="actorFilter.avatar.value = option.value"
        >
          {{ option.label }}
        </button>
      </div>

      <!-- 仅看有打点 -->
      <button
        type="button"
        class="btn btn-xs shrink-0 gap-1 rounded-full font-normal whitespace-nowrap"
        :class="actorFilter.onlyMarked.value ? 'btn-secondary' : 'btn-ghost text-[#A1A1AA] hover:text-[#F4F4F5]'"
        :aria-pressed="actorFilter.onlyMarked.value"
        @click="actorFilter.onlyMarked.value = !actorFilter.onlyMarked.value"
      >
        <Icon :name="I.MARKER" :filled="actorFilter.onlyMarked.value" class="text-sm" />
        <span>仅看有打点</span>
      </button>

      <!-- 仅看有备注 -->
      <button
        type="button"
        class="btn btn-xs shrink-0 gap-1 rounded-full font-normal whitespace-nowrap"
        :class="actorFilter.onlyWithNote.value ? 'btn-primary' : 'btn-ghost text-[#A1A1AA] hover:text-[#F4F4F5]'"
        :aria-pressed="actorFilter.onlyWithNote.value"
        @click="actorFilter.onlyWithNote.value = !actorFilter.onlyWithNote.value"
      >
        <Icon :name="I.DOCUMENT" class="text-sm" />
        <span>仅看有备注</span>
      </button>

      <!-- 仅看有曾用名 -->
      <button
        type="button"
        class="btn btn-xs shrink-0 gap-1 rounded-full font-normal whitespace-nowrap"
        :class="actorFilter.onlyWithAliases.value ? 'btn-primary' : 'btn-ghost text-[#A1A1AA] hover:text-[#F4F4F5]'"
        :aria-pressed="actorFilter.onlyWithAliases.value"
        @click="actorFilter.onlyWithAliases.value = !actorFilter.onlyWithAliases.value"
      >
        <Icon :name="I.PEOPLE" class="text-sm" />
        <span>仅看有曾用名</span>
      </button>

      <!-- 重置筛选 -->
      <button
        v-if="actorFilter.hasActiveFilter.value"
        type="button"
        class="btn btn-ghost btn-xs shrink-0 rounded-full font-normal whitespace-nowrap text-[#A1A1AA] hover:text-[#F4F4F5]"
        @click="actorFilter.resetFilters()"
      >
        重置筛选
      </button>
    </div>

    <!-- 影片类型分组浏览面板 -->
    <div
      v-if="genreBrowserOpen && groupedGenres.length > 0"
      class="ui-glass-surface mt-2 flex flex-col gap-2.5 rounded-2xl px-3.5 py-2.5 text-xs"
    >
      <div class="flex flex-wrap items-center gap-1.5">
        <button
          v-for="group in groupedGenres"
          :key="group.key"
          type="button"
          class="btn btn-xs rounded-full font-normal"
          :class="resolvedActiveGenreGroup?.key === group.key ? 'btn-primary' : 'btn-ghost text-base-content/70'"
          @click="activeGenreGroupKey = group.key"
        >
          {{ group.label }} ({{ group.items.length }})
        </button>
      </div>
      <div
        v-if="resolvedActiveGenreGroup"
        class="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pr-1"
      >
        <button
          v-for="item in resolvedActiveGenreGroup.items"
          :key="item.name"
          type="button"
          class="cursor-pointer rounded-full px-2.5 py-1 text-[11px] leading-tight transition-colors"
          :class="actorFilter.genre.value === item.name
            ? 'border-none bg-[#B6F508] font-semibold text-[#09090B]'
            : 'bg-base-content/8 text-base-content/80 hover:bg-primary/20 hover:text-primary'"
          @click="toggleActorGenre(item.name)"
        >
          {{ item.name }} ({{ item.count }})
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { GenreGroupKey } from './genreGroups'
import { computed, ref, shallowRef, watch } from 'vue'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import {
  ACTOR_AGE_RANGE_OPTIONS,
  ACTOR_AVATAR_OPTIONS,
  ACTOR_CUP_RANGE_OPTIONS,
  ACTOR_HEIGHT_RANGE_OPTIONS,
  ACTOR_LOW_FREQ_MAX_WORKS,
  ACTOR_LOW_FREQ_MIN_WORKS,
  ACTOR_MIN_WORKS_OPTIONS,
  ACTOR_RECENT_DAYS_OPTIONS,
  clampActorLowFreqMaxWorks,
  useActorFilter,
} from './actorFilter'
import { groupGenres } from './genreGroups'

defineProps<{
  visible: boolean
}>()

const store = useMediaLibraryStore()
const actorFilter = useActorFilter()

const genreBrowserOpen = shallowRef(false)
const activeGenreGroupKey = shallowRef<GenreGroupKey>('theme')
const groupedGenres = computed(() => groupGenres(store.libraryIndex.genres))
const resolvedActiveGenreGroup = computed(() =>
  groupedGenres.value.find(group => group.key === activeGenreGroupKey.value) ?? groupedGenres.value[0],
)

function toggleActorGenre(name: string) {
  actorFilter.genre.value = actorFilter.genre.value === name ? undefined : name
}

const lowFreqMaxDraft = ref(actorFilter.safeLowFreqMaxWorks.value)

watch(lowFreqMaxDraft, (val) => {
  if (typeof val === 'number' && Number.isFinite(val) && val >= ACTOR_LOW_FREQ_MIN_WORKS && val <= ACTOR_LOW_FREQ_MAX_WORKS)
    actorFilter.lowFreqMaxWorks.value = Math.round(val)
})

watch(() => actorFilter.safeLowFreqMaxWorks.value, (val) => {
  if (lowFreqMaxDraft.value !== val)
    lowFreqMaxDraft.value = val
})

function commitLowFreqMaxDraft() {
  const next = clampActorLowFreqMaxWorks(lowFreqMaxDraft.value, actorFilter.safeLowFreqMaxWorks.value)
  actorFilter.setLowFreqMaxWorks(next)
  lowFreqMaxDraft.value = next
}

const lowFreqCount = computed(() => {
  const maxWorks = actorFilter.safeLowFreqMaxWorks.value
  return store.libraryIndex.actorStats.filter(actor => !store.isActorHidden(actor.key) && actor.count <= maxWorks).length
})

const cachedAgeCount = computed(() =>
  Object.values(actorFilter.actorProfilesByKey.value).filter(item => item.age !== undefined).length,
)
const cachedCupCount = computed(() =>
  Object.values(actorFilter.actorProfilesByKey.value).filter(item => Boolean(item.cup)).length,
)
const cachedHeightCount = computed(() =>
  Object.values(actorFilter.actorProfilesByKey.value).filter(item => item.heightCm !== undefined).length,
)
</script>
