<template>
  <div
    v-if="visible"
    class="px-(--main-content-gutter) pb-3"
  >
    <div
      class="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.06] bg-[#18181B]/95 px-3.5 py-2.5 text-xs backdrop-blur-md"
    >
      <!-- 题材 -->
      <div class="flex shrink-0 items-center gap-1.5">
        <label class="flex shrink-0 items-center gap-1.5">
          <span class="shrink-0 whitespace-nowrap text-[#71717A]">{{ t('filter.genre') }}</span>
          <select
            v-model="store.filter.genre"
            class="select select-xs select-bordered w-auto max-w-36 min-w-24 rounded-lg border-white/[0.08] bg-[#121215] text-[#F4F4F5]"
          >
            <option :value="undefined">{{ t('filter.genreAll') }}</option>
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
          v-if="groupedGenres.length > 0"
          type="button"
          class="btn btn-xs shrink-0 rounded-full whitespace-nowrap"
          :class="genreBrowserOpen ? 'border-none bg-[#B6F508] font-semibold text-[#09090B] hover:bg-[#c6ff29]' : 'btn-ghost font-normal text-[#A1A1AA] hover:text-[#F4F4F5]'"
          :aria-expanded="genreBrowserOpen"
          @click="genreBrowserOpen = !genreBrowserOpen"
        >
          {{ t('filter.genreBrowse') }}
        </button>
      </div>

      <!-- 年份 -->
      <label class="flex shrink-0 items-center gap-1.5">
        <span class="shrink-0 whitespace-nowrap text-[#71717A]">{{ t('filter.year') }}</span>
        <select
          :value="store.filter.year ?? ''"
          class="select select-xs select-bordered w-auto min-w-24 rounded-lg border-white/[0.08] bg-[#121215] text-[#F4F4F5]"
          @change="onYearChange"
        >
          <option value="">{{ t('filter.yearAll') }}</option>
          <option
            v-for="item in store.libraryIndex.years"
            :key="item.year"
            :value="item.year"
          >
            {{ item.year }} ({{ item.count }})
          </option>
        </select>
      </label>

      <!-- 导演 -->
      <label class="flex shrink-0 items-center gap-1.5">
        <span class="text-base-content/55 shrink-0 whitespace-nowrap">{{ t('filter.director') }}</span>
        <select
          v-model="store.filter.director"
          class="select select-xs select-bordered bg-base-100/70 w-auto max-w-36 min-w-24 rounded-full"
        >
          <option :value="undefined">{{ t('filter.directorAll') }}</option>
          <option
            v-for="item in store.libraryIndex.directors.slice(0, 100)"
            :key="item.name"
            :value="item.name"
          >
            {{ item.name }} ({{ item.count }})
          </option>
        </select>
      </label>

      <!-- 片商 -->
      <label v-if="store.libraryIndex.publishers.length > 0" class="flex shrink-0 items-center gap-1.5">
        <span class="text-base-content/55 shrink-0 whitespace-nowrap">{{ t('filter.publisher') }}</span>
        <select
          v-model="store.filter.publisher"
          class="select select-xs select-bordered bg-base-100/70 w-auto max-w-36 min-w-24 rounded-full"
        >
          <option :value="undefined">{{ t('filter.publisherAll') }}</option>
          <option
            v-for="item in store.libraryIndex.publishers.slice(0, 100)"
            :key="item.name"
            :value="item.name"
          >
            {{ item.name }} ({{ item.count }})
          </option>
        </select>
      </label>

      <!-- 115 网盘标签 -->
      <label v-if="store.libraryIndex.driveLabels.length > 0" class="flex shrink-0 items-center gap-1.5">
        <span class="text-base-content/55 shrink-0 whitespace-nowrap">{{ t('filter.label') }}</span>
        <select
          v-model="store.filter.driveLabel"
          class="select select-xs select-bordered bg-base-100/70 w-auto max-w-36 min-w-24 rounded-full"
        >
          <option :value="undefined">{{ t('filter.labelAll') }}</option>
          <option
            v-for="item in store.libraryIndex.driveLabels"
            :key="item.id"
            :value="item.id"
          >
            {{ item.name }} ({{ item.count }})
          </option>
        </select>
      </label>

      <!-- 刮削状态 -->
      <div class="flex shrink-0 items-center gap-1">
        <span class="text-base-content/55 mr-0.5 shrink-0 whitespace-nowrap">{{ t('filter.status') }}</span>
        <button
          v-for="option in scrapeOptions"
          :key="option.value"
          type="button"
          class="btn btn-xs shrink-0 rounded-full font-normal whitespace-nowrap"
          :class="store.filter.scrapeStatus === option.value ? 'btn-primary' : 'btn-ghost'"
          @click="store.filter.scrapeStatus = option.value"
        >
          {{ option.label }}
        </button>
      </div>

      <!-- 最近入库时间窗口 -->
      <div class="flex shrink-0 items-center gap-1">
        <span class="text-base-content/55 mr-0.5 shrink-0 whitespace-nowrap">{{ t('filter.recent') }}</span>
        <button
          v-for="option in recentDaysOptions"
          :key="String(option.value ?? 'all')"
          type="button"
          class="btn btn-xs shrink-0 rounded-full font-normal whitespace-nowrap"
          :class="store.filter.recentDays === option.value ? 'btn-primary' : 'btn-ghost'"
          @click="store.filter.recentDays = option.value"
        >
          {{ option.label }}
        </button>
      </div>

      <!-- 仅看星标 -->
      <button
        type="button"
        class="btn btn-xs shrink-0 gap-1 rounded-full font-normal whitespace-nowrap"
        :class="store.filter.onlyStarred ? 'btn-warning' : 'btn-ghost'"
        @click="store.filter.onlyStarred = !store.filter.onlyStarred"
      >
        <Icon :name="I.STAR" :filled="store.filter.onlyStarred" class="text-sm" />
        <span>{{ t('filter.onlyStarred') }}</span>
      </button>

      <!-- 仅看有打点 -->
      <button
        type="button"
        class="btn btn-xs shrink-0 gap-1 rounded-full font-normal whitespace-nowrap"
        :class="store.filter.onlyMarked ? 'btn-secondary' : 'btn-ghost'"
        @click="store.filter.onlyMarked = !store.filter.onlyMarked"
      >
        <Icon :name="I.MARKER" :filled="store.filter.onlyMarked" class="text-sm" />
        <span>{{ t('filter.onlyMarked') }}</span>
      </button>

      <!-- 仅看 LTX 高级去码 -->
      <button
        v-if="store.ltxCount > 0 || store.filter.onlyLtx"
        type="button"
        class="btn btn-xs shrink-0 gap-1 rounded-full font-normal whitespace-nowrap"
        :class="store.filter.onlyLtx ? 'border-transparent bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 font-medium text-white' : 'btn-ghost'"
        :title="t('filter.onlyLtxTip')"
        @click="store.filter.onlyLtx = !store.filter.onlyLtx"
      >
        <span>LTX</span>
        <span v-if="store.ltxCount > 0" class="tabular-nums opacity-80">({{ store.ltxCount }})</span>
      </button>

      <!-- 仅看无码 / 去码 -->
      <button
        v-if="store.uncensoredCount > 0 || store.filter.onlyUncensored"
        type="button"
        class="btn btn-xs shrink-0 gap-1 rounded-full font-normal whitespace-nowrap"
        :class="store.filter.onlyUncensored ? 'btn-success font-medium' : 'btn-ghost'"
        :title="t('filter.onlyUncensoredTip')"
        @click="store.filter.onlyUncensored = !store.filter.onlyUncensored"
      >
        <span>{{ t('filter.uncensored') }}</span>
        <span v-if="store.uncensoredCount > 0" class="tabular-nums opacity-80">({{ store.uncensoredCount }})</span>
      </button>

      <!-- 隐藏疑似广告视频与共用阈值（与清理页实时同步） -->
      <div class="flex shrink-0 flex-wrap items-center gap-1.5">
        <button
          type="button"
          class="btn btn-xs shrink-0 gap-1 rounded-full font-normal whitespace-nowrap"
          :class="store.hideAdVideos ? 'btn-primary' : 'btn-ghost'"
          :aria-pressed="store.hideAdVideos"
          @click="store.hideAdVideos = !store.hideAdVideos"
        >
          <Icon :name="store.hideAdVideos ? I.PREVIEW_OFF : I.VIEW" class="text-sm" />
          <span>{{ t('header.hideAds') }}</span>
          <span v-if="store.adEntryCount > 0" class="tabular-nums opacity-75">
            ({{ store.adEntryCount }})
          </span>
        </button>
        <div
          class="bg-base-100/50 border-base-content/10 flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5"
          title="自定义广告识别阈值与匹配关系（与「去重与清理」实时同步）"
        >
          <span class="text-base-content/55 shrink-0 whitespace-nowrap">≤</span>
          <input
            v-model.number="adDurationDraft"
            type="number"
            :min="AD_DURATION_MIN_SEC"
            :max="AD_DURATION_MAX_SEC"
            aria-label="广告时长上限 (秒)"
            class="text-base-content w-10 bg-transparent text-center text-xs tabular-nums outline-none"
            @change="commitDurationDraft"
            @blur="commitDurationDraft"
          >
          <span class="text-base-content/55 shrink-0 whitespace-nowrap">{{ t('filter.sec') }}</span>

          <div
            class="bg-base-content/6 inline-flex shrink-0 items-center rounded-full p-0.5"
            role="group"
            aria-label="广告筛选匹配关系"
          >
            <button
              type="button"
              class="cursor-pointer rounded-full px-1.5 py-0.5 text-[11px] leading-none transition-colors"
              :class="store.adFilterOptions.matchMode === 'and'
                ? 'bg-primary text-primary-content font-medium'
                : 'text-base-content/65 hover:text-base-content'"
              aria-label="广告筛选关系：且 (AND)"
              :aria-pressed="store.adFilterOptions.matchMode === 'and'"
              :title="t('filter.andTitle')"
              @click="store.commitAdThresholds({ matchMode: 'and' })"
            >
              {{ t('filter.and') }}
            </button>
            <button
              type="button"
              class="cursor-pointer rounded-full px-1.5 py-0.5 text-[11px] leading-none transition-colors"
              :class="store.adFilterOptions.matchMode === 'or'
                ? 'bg-primary text-primary-content font-medium'
                : 'text-base-content/65 hover:text-base-content'"
              aria-label="广告筛选关系：或 (OR)"
              :aria-pressed="store.adFilterOptions.matchMode === 'or'"
              :title="t('filter.orTitle')"
              @click="store.commitAdThresholds({ matchMode: 'or' })"
            >
              {{ t('filter.or') }}
            </button>
          </div>

          <span class="text-base-content/55 shrink-0 whitespace-nowrap">≤</span>
          <input
            v-model.number="adSizeDraft"
            type="number"
            :min="AD_SIZE_MIN_MB"
            :max="AD_SIZE_MAX_MB"
            aria-label="广告体积上限 (MB)"
            class="text-base-content w-10 bg-transparent text-center text-xs tabular-nums outline-none"
            @change="commitSizeDraft"
            @blur="commitSizeDraft"
          >
          <span class="text-base-content/55 shrink-0 whitespace-nowrap">MB</span>
        </div>
        <button
          type="button"
          class="btn btn-ghost btn-xs text-base-content/55 hover:text-base-content shrink-0 rounded-full font-normal whitespace-nowrap"
          aria-label="前往垃圾文件清理"
          :title="t('filter.goCleanupTitle')"
          @click="router.push({ name: 'library-cleanup', query: { tab: 'junk' } })"
        >
          {{ t('filter.goCleanup') }}
        </button>
      </div>

      <!-- 移动端补充排序切换 -->
      <label class="flex shrink-0 items-center gap-1.5 md:hidden">
        <span class="text-base-content/55 shrink-0 whitespace-nowrap">{{ t('filter.sort') }}</span>
        <select
          v-model="store.filter.sortBy"
          class="select select-xs select-bordered bg-base-100/70 w-auto min-w-24 rounded-full"
        >
          <option value="mtime">{{ t('header.sort.mtime') }}</option>
          <option value="releaseDate">{{ t('header.sort.releaseDate') }}</option>
          <option value="rating">{{ t('header.sort.rating') }}</option>
          <option value="duration">{{ t('header.sort.duration') }}</option>
          <option value="size">{{ t('header.sort.size') }}</option>
          <option value="title">{{ t('header.sort.title') }}</option>
        </select>
      </label>
    </div>

    <!-- 题材分类分组面板 -->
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
          :class="store.filter.genre === item.name
            ? 'bg-primary text-primary-content font-medium'
            : 'bg-base-content/8 text-base-content/80 hover:bg-primary/20 hover:text-primary'"
          @click="store.selectGenre(item.name)"
        >
          {{ item.name }} ({{ item.count }})
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { GenreGroupKey } from './genreGroups'
import type { LibraryRecentDays, LibraryScrapeFilter } from '@/utils/mediaIndex'
import { computed, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { t } from '@/i18n'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import {
  AD_DURATION_MAX_SEC,
  AD_DURATION_MIN_SEC,
  AD_SIZE_MAX_MB,
  AD_SIZE_MIN_MB,
  clampAdMaxDurationSec,
  clampAdMaxSizeMB,
} from '@/utils/mediaIndex'
import { groupGenres } from './genreGroups'

defineProps<{
  visible: boolean
}>()

const router = useRouter()
const store = useMediaLibraryStore()

const genreBrowserOpen = shallowRef(false)
const activeGenreGroupKey = shallowRef<GenreGroupKey>('theme')
const groupedGenres = computed(() => groupGenres(store.libraryIndex.genres))
const resolvedActiveGenreGroup = computed(() =>
  groupedGenres.value.find(group => group.key === activeGenreGroupKey.value) ?? groupedGenres.value[0],
)

const adDurationDraft = ref(store.adFilterOptions.maxDurationSec)
const adSizeDraft = ref(store.adFilterOptions.maxSizeMB)

watch(adDurationDraft, (val) => {
  if (typeof val === 'number' && Number.isFinite(val) && val >= AD_DURATION_MIN_SEC && val <= AD_DURATION_MAX_SEC)
    store.adMaxDurationSec = Math.round(val)
})

watch(adSizeDraft, (val) => {
  if (typeof val === 'number' && Number.isFinite(val) && val >= AD_SIZE_MIN_MB && val <= AD_SIZE_MAX_MB)
    store.adMaxSizeMB = Math.round(val)
})

watch(() => store.adMaxDurationSec, (val) => {
  const clamped = clampAdMaxDurationSec(val)
  if (adDurationDraft.value !== clamped)
    adDurationDraft.value = clamped
})

watch(() => store.adMaxSizeMB, (val) => {
  const clamped = clampAdMaxSizeMB(val)
  if (adSizeDraft.value !== clamped)
    adSizeDraft.value = clamped
})

function commitDurationDraft() {
  const next = clampAdMaxDurationSec(adDurationDraft.value, store.adFilterOptions.maxDurationSec)
  store.commitAdThresholds({ maxDurationSec: next })
  adDurationDraft.value = next
}

function commitSizeDraft() {
  const next = clampAdMaxSizeMB(adSizeDraft.value, store.adFilterOptions.maxSizeMB)
  store.commitAdThresholds({ maxSizeMB: next })
  adSizeDraft.value = next
}

const scrapeOptions = computed<Array<{ value: LibraryScrapeFilter, label: string }>>(() => [
  { value: 'all', label: t('common.all') },
  { value: 'scraped', label: t('filter.scraped') },
  { value: 'unscraped', label: t('filter.unscraped') },
])

const recentDaysOptions = computed<Array<{ value: LibraryRecentDays | undefined, label: string }>>(() => [
  { value: undefined, label: t('common.all') },
  { value: 7, label: t('filter.recentDays', { n: 7 }) },
  { value: 30, label: t('filter.recentDays', { n: 30 }) },
])

function onYearChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  store.filter.year = value ? Number(value) : undefined
}
</script>
