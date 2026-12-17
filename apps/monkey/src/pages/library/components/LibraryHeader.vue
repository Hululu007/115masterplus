<template>
  <Header>
    <HeaderStart>
      <div class="flex min-w-0 items-center gap-1.5">
        <nav aria-label="面包屑导航" class="min-w-0">
          <ol class="flex min-w-0 items-center gap-1 text-sm">
            <li
              v-for="(item, idx) in breadcrumbs"
              :key="item.key"
              class="flex min-w-0 items-center gap-1"
            >
              <Icon
                v-if="idx > 0"
                :name="I.RIGHT"
                class="text-base-content/35 shrink-0 text-xs"
                aria-hidden="true"
              />
              <button
                v-if="!item.current"
                type="button"
                class="max-w-36 truncate rounded-lg px-2 py-1 font-medium text-[#A1A1AA] transition-colors hover:bg-white/[0.06] hover:text-[#F4F4F5]"
                :title="item.title ?? item.label"
                @click="handleBreadcrumbClick(item)"
              >
                {{ item.label }}
              </button>
              <span
                v-else
                aria-current="page"
                class="flex min-w-0 items-center gap-1.5 px-1.5 text-base font-bold tracking-tight text-[#F4F4F5]"
                :title="item.title ?? item.label"
              >
                <span class="max-w-52 truncate">{{ item.label }}</span>
                <span
                  v-if="item.count !== undefined"
                  class="shrink-0 text-xs font-normal text-[#71717A] tabular-nums"
                >
                  ({{ item.count }})
                </span>
              </span>
            </li>
          </ol>
        </nav>
        <button
          v-if="showClearFiltersButton"
          type="button"
          class="btn btn-ghost btn-xs shrink-0 rounded-lg text-[#A1A1AA] hover:bg-white/[0.06] hover:text-[#F4F4F5]"
          @click="clearAllFilters"
        >
          {{ t('header.clearFilters') }}
        </button>
      </div>
    </HeaderStart>

    <HeaderEnd>
      <!-- 库内即时搜索 -->
      <label
        v-if="!isCleanup"
        class="relative flex h-9 w-40 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#18181B]/90 px-3 backdrop-blur-md transition-[width,colors] focus-within:w-64 focus-within:border-[#B6F508]/50 sm:w-56 sm:focus-within:w-80"
      >
        <Icon :name="I.SEARCH" class="shrink-0 text-base text-[#71717A]" />
        <input
          v-model="store.filter.keyword"
          type="text"
          class="min-w-0 grow bg-transparent text-xs text-[#F4F4F5] outline-none placeholder:text-[#71717A]"
          :placeholder="isActors ? t('header.searchActorsPlaceholder') : t('header.searchLibraryPlaceholder')"
          @input="handleKeywordInput"
          @focus="handleSearchFocus"
          @blur="handleSearchBlur"
          @keydown.enter="handleSearchEnter"
          @keydown.escape="searchFocused = false"
          @keydown.tab="handleSearchTab"
        >
        <button
          v-if="store.filter.keyword"
          type="button"
          class="shrink-0 text-[#71717A] hover:text-[#F4F4F5]"
          :aria-label="t('header.clearSearch')"
          @click="clearSearchKeyword"
        >
          <Icon :name="I.CLOSE" class="text-sm" />
        </button>
        <!-- 多演员合作搜索：条件标签 + 演员联想 + 历史搜索候选 -->
        <div
          v-if="searchFocused && !isCleanup && (historySuggestions.length > 0 || actorSuggestions.length > 0 || keywordChips.length >= 2)"
          class="absolute top-full left-0 z-30 mt-1.5 flex w-72 flex-col gap-2 rounded-xl border border-white/[0.08] bg-[#18181B]/95 p-2.5 shadow-xl backdrop-blur-md"
          @mousedown.prevent
        >
          <div v-if="actorSuggestions.length > 0" class="flex flex-col gap-1">
            <span class="text-[10px] text-[#71717A]">{{ t('header.actorSuggestions') }}</span>
            <button
              v-for="item in actorSuggestions"
              :key="item.key"
              type="button"
              class="flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-xs text-[#E4E4E7] transition-colors hover:bg-white/[0.08]"
              @click="applyActorSuggestion(item.name)"
            >
              <span class="truncate">{{ item.name }}</span>
              <span class="shrink-0 text-[10px] text-[#71717A] tabular-nums">{{ t('common.worksCount', { n: item.count }) }}</span>
            </button>
          </div>
          <div v-if="keywordChips.length >= 2" class="flex flex-col gap-1.5">
            <span class="text-[10px] text-[#71717A]">
              {{ t('header.searchChipsLabel', { collab: collabActorNames.length >= 2 ? t('header.collabCount', { n: store.filteredEntries.length }) : '' }) }}
            </span>
            <div class="flex flex-wrap gap-1.5">
              <span
                v-for="chip in keywordChips"
                :key="`${chip.index}-${chip.token}`"
                class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]"
                :class="chip.actorName ? 'bg-[#B6F508]/15 text-[#B6F508]' : 'bg-white/[0.08] text-[#D4D4D8]'"
                :title="chip.actorName || chip.token"
              >
                {{ chip.actorName || chip.token }}
                <button
                  type="button"
                  class="text-current opacity-60 hover:opacity-100"
                  :aria-label="t('common.remove', { name: chip.token })"
                  @click="removeKeywordToken(chip.index)"
                >
                  <Icon :name="I.CLOSE" class="text-[10px]" />
                </button>
              </span>
            </div>
            <button
              v-if="collabActorNames.length >= 2 && store.filteredEntries.length > 0"
              type="button"
              class="self-start rounded-lg bg-[#B6F508]/15 px-2 py-1 text-[11px] text-[#B6F508] transition-colors hover:bg-[#B6F508]/25"
              @click="saveCollabPlaylist"
            >
              {{ t('header.saveCollabPlaylist') }}
            </button>
          </div>
          <div v-if="historySuggestions.length > 0" class="flex flex-col gap-1">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[10px] text-[#71717A]">{{ t('header.searchHistory') }}</span>
              <button
                type="button"
                class="text-[10px] text-[#71717A] transition-colors hover:text-[#E4E4E7]"
                @click="searchHistory.clear()"
              >
                {{ t('header.clearSearchHistory') }}
              </button>
            </div>
            <div
              v-for="term in historySuggestions"
              :key="term"
              class="group flex items-center gap-1 rounded-lg transition-colors hover:bg-white/[0.08]"
            >
              <button
                type="button"
                class="flex min-w-0 flex-1 items-center gap-1.5 px-2 py-1 text-left text-xs text-[#E4E4E7]"
                :title="term"
                @click="applySearchHistory(term)"
              >
                <Icon :name="I.HISTORY" class="shrink-0 text-xs text-[#71717A]" />
                <span class="truncate">{{ term }}</span>
              </button>
              <button
                type="button"
                class="mr-1 shrink-0 rounded p-1 text-[#71717A] opacity-60 transition-opacity group-hover:opacity-100 hover:text-[#F4F4F5]"
                :aria-label="t('common.remove', { name: term })"
                @click.stop="searchHistory.remove(term)"
              >
                <Icon :name="I.CLOSE" class="text-[11px]" />
              </button>
            </div>
          </div>
        </div>
      </label>

      <!-- 超级搜索 -->
      <Tooltip :content="t('header.superSearchTip')">
        <Button
          variant="glass-floating"
          size="sm"
          class="gap-1.5 rounded-lg border-white/[0.08] bg-[#18181B]/90 px-3 text-xs text-[#F4F4F5] hover:bg-[#27272A]"
          :aria-label="t('header.superSearch')"
          @click="openSuperSearch"
        >
          <Icon :name="I.SEARCH" class="text-sm" />
          <span class="hidden sm:inline">{{ t('header.superSearch') }}</span>
        </Button>
      </Tooltip>

      <!-- 展开多维筛选 -->
      <Tooltip v-if="!isCleanup" :content="t('header.filters')">
        <Button
          variant="glass-floating"
          shape="circle"
          size="sm"
          :aria-label="t('header.filters')"
          :class="filterButtonActive ? 'bg-[#B6F508]/10 text-[#B6F508] ring-1 ring-[#B6F508]/50' : ''"
          @click="$emit('toggleFilters')"
        >
          <Icon :name="I.FILTER" :filled="filterButtonActive" class="text-base" />
        </Button>
      </Tooltip>

      <!-- 隐藏低频演员（≤ x 部） -->
      <Tooltip v-if="isActors" :content="hideLowFreqTooltip">
        <Button
          variant="glass-floating"
          shape="circle"
          size="sm"
          :aria-label="`隐藏低频演员（≤${actorFilter.safeLowFreqMaxWorks.value}部作品）`"
          :aria-pressed="actorFilter.hideLowFreq.value"
          :class="actorFilter.hideLowFreq.value ? 'bg-[#B6F508]/10 text-[#B6F508] ring-1 ring-[#B6F508]/50' : ''"
          @click="actorFilter.hideLowFreq.value = !actorFilter.hideLowFreq.value"
        >
          <Icon :name="actorFilter.hideLowFreq.value ? I.PREVIEW_OFF : I.VIEW" class="text-base" />
        </Button>
      </Tooltip>

      <!-- 隐藏疑似广告视频 -->
      <Tooltip v-if="!isActors && !isCleanup" :content="hideAdTooltip">
        <Button
          variant="glass-floating"
          shape="circle"
          size="sm"
          :aria-label="t('header.hideAds')"
          :aria-pressed="store.hideAdVideos"
          :class="store.hideAdVideos ? 'bg-[#B6F508]/10 text-[#B6F508] ring-1 ring-[#B6F508]/50' : ''"
          @click="store.hideAdVideos = !store.hideAdVideos"
        >
          <Icon :name="store.hideAdVideos ? I.PREVIEW_OFF : I.VIEW" class="text-base" />
        </Button>
      </Tooltip>

      <!-- 排序选择 + 方向 -->
      <div
        v-if="!isActors && !isCleanup"
        class="hidden h-9 items-center gap-1 rounded-lg border border-white/[0.08] bg-[#18181B]/90 px-2 backdrop-blur-md md:inline-flex"
      >
        <select
          v-model="store.filter.sortBy"
          :aria-label="t('header.sortAria')"
          class="text-base-content cursor-pointer bg-transparent px-1 text-xs outline-none"
        >
          <option
            v-if="store.filter.view === 'history' || store.filter.sortBy === 'watchedAt'"
            value="watchedAt"
          >
            {{ t('header.sort.watchedAt') }}
          </option>
          <option
            v-if="activePlaylist || store.filter.sortBy === 'playlistOrder'"
            value="playlistOrder"
          >
            {{ t('header.sort.playlistOrder') }}
          </option>
          <option value="mtime">
            {{ t('header.sort.mtime') }}
          </option>
          <option value="releaseDate">
            {{ t('header.sort.releaseDate') }}
          </option>
          <option value="rating">
            {{ t('header.sort.rating') }}
          </option>
          <option value="duration">
            {{ t('header.sort.duration') }}
          </option>
          <option value="size">
            {{ t('header.sort.size') }}
          </option>
          <option value="title">
            {{ t('header.sort.title') }}
          </option>
        </select>
        <button
          type="button"
          class="btn btn-ghost btn-xs btn-circle"
          :title="store.filter.sortAsc ? t('common.asc') : t('common.desc')"
          @click="store.filter.sortAsc = !store.filter.sortAsc"
        >
          <Icon :name="store.filter.sortAsc ? I.ARROW_UP : I.ARROW_DOWN" class="text-sm" />
        </button>
      </div>

      <!-- 每页显示数量 -->
      <div
        v-if="!isActors && !isCleanup && !isDetail"
        class="ui-glass-floating hidden h-9 items-center rounded-full px-2 md:inline-flex"
        :title="t('header.pageSizeTitle')"
      >
        <select
          :value="store.wallPageSize"
          :aria-label="t('header.pageSizeAria')"
          class="text-base-content cursor-pointer bg-transparent px-1 text-xs outline-none"
          @change="handleWallPageSizeChange"
        >
          <option
            v-for="size in WALL_PAGE_SIZE_OPTIONS"
            :key="size"
            :value="size"
          >
            {{ t('common.perPage', { n: size }) }}
          </option>
        </select>
      </div>

      <!-- 横版 / 竖版比例 -->
      <Tooltip
        v-if="!isActors && !isCleanup"
        :content="store.aspectMode === 'landscape' ? t('header.toPortrait') : t('header.toLandscape')"
      >
        <Button
          variant="glass-floating"
          size="sm"
          class="hidden rounded-full px-3 text-xs sm:inline-flex"
          @click="toggleAspect"
        >
          {{ store.aspectMode === 'landscape' ? '横版' : '竖版' }}
        </Button>
      </Tooltip>

      <!-- 网格密度 -->
      <Tooltip
        v-if="!isActors && !isCleanup"
        :content="`网格密度：${densityLabel}`"
      >
        <Button
          variant="glass-floating"
          shape="circle"
          size="sm"
          class="hidden sm:inline-flex"
          @click="cycleDensity"
        >
          <Icon :name="I.GRID" class="text-base" />
        </Button>
      </Tooltip>

      <!-- 批量操作 -->
      <Tooltip
        v-if="!isActors && !isCleanup && !isDetail"
        :content="store.wallSelectionMode ? '退出批量操作' : '批量操作'"
      >
        <Button
          variant="glass-floating"
          size="sm"
          class="gap-1.5 rounded-full px-3 text-xs"
          :class="store.wallSelectionMode ? 'bg-[#B6F508]/10 text-[#B6F508] ring-1 ring-[#B6F508]/50' : ''"
          :disabled="!store.wallSelectionMode && store.filteredEntries.length === 0"
          :aria-pressed="store.wallSelectionMode"
          @click="store.toggleWallSelectionMode()"
        >
          <Icon :name="I.SELECT_ALL" class="text-sm" />
          <span>{{ store.wallSelectionMode ? '退出批量' : '批量操作' }}</span>
        </Button>
      </Tooltip>

      <!-- 常驻目录 / 栏目配置入口 -->
      <Tooltip
        v-if="!isActors && !isCleanup && !isDetail && headerSecondaryAction"
        :content="headerSecondaryAction.tooltip"
      >
        <Button
          variant="glass-floating"
          size="sm"
          class="hidden gap-1.5 rounded-full px-3 text-xs sm:inline-flex"
          :disabled="store.indexing || headerSecondaryAction.disabled"
          @click="headerSecondaryAction.onClick()"
        >
          <Icon :name="headerSecondaryAction.icon" class="text-sm" />
          <span>{{ headerSecondaryAction.label }}</span>
        </Button>
      </Tooltip>
      <Tooltip
        v-if="!isActors && !isCleanup && !isDetail && headerFolderAction"
        :content="headerFolderAction.tooltip"
      >
        <Button
          variant="glass-floating"
          size="sm"
          class="hidden gap-1.5 rounded-full px-3 text-xs sm:inline-flex"
          :disabled="store.indexing"
          @click="headerFolderAction.onClick()"
        >
          <Icon :name="headerFolderAction.icon ?? I.FOLDER_OPEN" class="text-sm" />
          <span>{{ headerFolderAction.label }}</span>
        </Button>
      </Tooltip>

      <!-- 刮削状态徽章 -->
      <span
        v-if="store.scrapingCount > 0 || store.indexing"
        class="badge badge-primary badge-soft hidden gap-1 rounded-full text-xs lg:inline-flex"
      >
        <Icon :name="I.LOADING" class="animate-spin text-xs" />
        <span v-if="store.indexing">同步中</span>
        <span v-else>刮削 {{ store.scrapingCount }}</span>
      </span>
    </HeaderEnd>
  </Header>
</template>

<script setup lang="ts">
import type { LibraryBreadcrumbItem } from './breadcrumb'
import { Button, Header, HeaderEnd, HeaderStart, Tooltip } from '@115master/ui'
import { computed, onBeforeUnmount, shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAppDialog } from '@/app/dialog'
import { useToast } from '@/components'
import { useSuperSearchDialog } from '@/components/SuperSearch'
import { t } from '@/i18n'
import { I, Icon } from '@/icons'
import { useLibraryFileActions } from '@/pages/library/useLibraryFileActions'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { useTagStore } from '@/store/tagList'
import { formatKeywordToken, joinKeywordTokens, splitKeywordTokens } from '@/utils/actorCollab'
import { normalizeActressName } from '@/utils/actressNameMatcher'
import { matchesActorText } from '@/utils/mediaIndex/libraryEntrySorting'
import { getIndexFoldersByCategory } from '@/utils/userSettings'
import { useActorFilter } from './actorFilter'
import { buildLibraryBreadcrumbs, resolveDetailBreadcrumbLabel } from './breadcrumb'
import { filterSearchHistory, shouldAutoRecordSearchTerm, useLibrarySearchHistory } from './searchHistory'
import { resolveDriveLabelName } from './tagRail'
import { WALL_PAGE_SIZE_OPTIONS } from './wallPagination'

const props = defineProps<{
  showFilters: boolean
}>()

defineEmits<{
  toggleFilters: []
}>()

const route = useRoute()
const router = useRouter()
const store = useMediaLibraryStore()
const actorFilter = useActorFilter()
const tagStore = useTagStore()
const openSuperSearch = useSuperSearchDialog()
const dialog = useAppDialog()
const toast = useToast()
const fileActions = useLibraryFileActions()
const isDetail = computed(() => route.name === 'library-detail')
const isActors = computed(() => route.name === 'library-actors')
const isCleanup = computed(() => route.name === 'library-cleanup')

const activeDriveLabelName = computed(() => {
  if (!store.filter.driveLabel)
    return ''
  return resolveDriveLabelName(store.filter.driveLabel, tagStore.tags, store.libraryIndex.driveLabels)
})

const detailLabel = computed(() => {
  if (!isDetail.value)
    return undefined
  const mediaKey = 'mediaKey' in route.params ? String(route.params.mediaKey ?? '') : ''
  const entry = store.getEntry(mediaKey)
  return resolveDetailBreadcrumbLabel(entry)
})

function buildWallRoute(view = store.filter.view) {
  return view === 'all'
    ? { name: 'library' as const }
    : { name: 'library' as const, query: { view } }
}

function handleBreadcrumbClick(item: LibraryBreadcrumbItem) {
  const target = item.target
  if (!target)
    return

  if (target.kind === 'wall') {
    if (route.name !== 'library')
      void router.push(buildWallRoute())
    return
  }

  if (target.kind === 'root') {
    store.resetFilters()
    store.scrollTop = 0
    if (route.name !== 'library')
      void router.push({ name: 'library' })
    return
  }

  if (target.kind === 'actors') {
    store.resetFilters()
    store.scrollTop = 0
    if (route.name !== 'library-actors')
      void router.push({ name: 'library-actors' })
    return
  }

  const keep = new Set(target.keep)
  const scopeChanged = (
    (!keep.has('view') && store.filter.view !== 'all')
    || (!keep.has('driveLabel') && Boolean(store.filter.driveLabel))
    || (!keep.has('autoTag') && Boolean(store.filter.autoTag))
    || (!keep.has('actor') && Boolean(store.filter.actor))
    || (!keep.has('genre') && Boolean(store.filter.genre))
    || (!keep.has('director') && Boolean(store.filter.director))
    || (!keep.has('publisher') && Boolean(store.filter.publisher))
    || (!keep.has('uncensoredKind') && Boolean(store.filter.uncensoredKind))
  )

  if (!keep.has('view'))
    store.setView('all')
  if (!keep.has('driveLabel'))
    store.selectDriveLabel(undefined)
  if (!keep.has('autoTag'))
    store.selectAutoTag(undefined)
  if (!keep.has('actor'))
    store.selectActor(undefined)
  if (!keep.has('genre'))
    store.selectGenre(undefined)
  if (!keep.has('director'))
    store.filter.director = undefined
  if (!keep.has('publisher'))
    store.filter.publisher = undefined
  if (!keep.has('uncensoredKind'))
    store.selectUncensoredKind(undefined)

  if (scopeChanged)
    store.scrollTop = 0
  if (route.name !== 'library')
    void router.push(buildWallRoute())
}

function showWallFromFilter() {
  if (isDetail.value) {
    store.scrollTop = 0
    void router.push(buildWallRoute())
  }
}

function clearAllFilters() {
  if (isActors.value) {
    store.filter.keyword = ''
    actorFilter.resetFilters()
    return
  }
  const preserveView = store.filter.view === 'cinema'
    || store.filter.view === 'history'
    || store.filter.view.startsWith('section:')
    || store.filter.view.startsWith('playlist:')
    ? store.filter.view
    : null
  store.resetFilters()
  if (preserveView)
    store.setView(preserveView)
  showWallFromFilter()
}

const searchFocused = shallowRef(false)
const searchHistory = useLibrarySearchHistory()
let recordHistoryTimer: ReturnType<typeof setTimeout> | null = null

function clearRecordHistoryTimer() {
  if (recordHistoryTimer !== null) {
    clearTimeout(recordHistoryTimer)
    recordHistoryTimer = null
  }
}

function commitSearchHistory(raw = store.filter.keyword) {
  clearRecordHistoryTimer()
  if (raw.trim())
    searchHistory.add(raw)
}

onBeforeUnmount(() => {
  clearRecordHistoryTimer()
})

const historySuggestions = computed(() =>
  filterSearchHistory(searchHistory.history.value, store.filter.keyword),
)

/** 当前关键词的词元，及其命中的演员（取库内作品最多者），用于条件标签与合作统计 */
const keywordChips = computed(() => {
  const visibleActors = store.libraryIndex.actorStats.filter(actor => !store.isActorHidden(actor.key))
  return splitKeywordTokens(store.filter.keyword).map((token, index) => {
    const lower = token.toLowerCase()
    const normalized = normalizeActressName(token)
    const hit = visibleActors
      .filter(actor => [actor.name, ...actor.aliases].some(name => matchesActorText(name, lower, normalized)))
      .sort((a, b) => b.count - a.count)[0]
    return { token, index, actorName: hit?.name }
  })
})

const collabActorNames = computed(() => {
  const names = new Set<string>()
  keywordChips.value.forEach(chip => chip.actorName && names.add(chip.actorName))
  return Array.from(names)
})

/** 正在输入的最后一个词（关键词以空格结尾时视为已完成，不联想） */
const actorSuggestions = computed(() => {
  const raw = store.filter.keyword
  if (!raw.trim() || /\s$/.test(raw) || isActors.value)
    return []
  const tokens = splitKeywordTokens(raw)
  const last = tokens[tokens.length - 1]
  if (!last)
    return []
  const lower = last.toLowerCase()
  const normalized = normalizeActressName(last)
  const used = new Set(tokens.slice(0, -1).map(token => token.toLowerCase()))
  return store.libraryIndex.actorStats
    .filter(actor =>
      !store.isActorHidden(actor.key)
      && actor.name.toLowerCase() !== lower
      && !used.has(actor.name.toLowerCase())
      && [actor.name, ...actor.aliases].some(name => matchesActorText(name, lower, normalized)),
    )
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
    .slice(0, 6)
})

function applyActorSuggestion(name: string) {
  const tokens = splitKeywordTokens(store.filter.keyword)
  tokens.pop()
  store.filter.keyword = `${[...tokens.map(formatKeywordToken), formatKeywordToken(name)].join(' ')} `
}

function handleSearchTab(event: KeyboardEvent) {
  const first = actorSuggestions.value[0]
  if (!first)
    return
  event.preventDefault()
  applyActorSuggestion(first.name)
}

function removeKeywordToken(index: number) {
  const tokens = splitKeywordTokens(store.filter.keyword)
  tokens.splice(index, 1)
  store.filter.keyword = joinKeywordTokens(tokens)
}

function saveCollabPlaylist() {
  const names = collabActorNames.value
  if (names.length < 2)
    return
  store.openCreatePlaylistDialog({
    initialName: `${names.join(' × ')} 合作`,
    initialDescription: `搜索「${store.filter.keyword.trim()}」得到的合作作品`,
    initialEntries: store.filteredEntries,
  })
  searchFocused.value = false
}

function handleSearchFocus() {
  searchFocused.value = true
}

function handleSearchBlur() {
  commitSearchHistory()
  searchFocused.value = false
}

function handleSearchEnter() {
  commitSearchHistory()
  if (isDetail.value && store.filter.keyword.trim()) {
    store.scrollTop = 0
    void router.push(buildWallRoute())
  }
  searchFocused.value = false
}

function clearSearchKeyword() {
  clearRecordHistoryTimer()
  store.filter.keyword = ''
  searchFocused.value = true
}

function applySearchHistory(term: string) {
  clearRecordHistoryTimer()
  store.filter.keyword = term
  searchHistory.add(term)
  if (isDetail.value) {
    store.scrollTop = 0
    void router.push(buildWallRoute())
  }
  searchFocused.value = false
}

function handleKeywordInput() {
  searchFocused.value = true
  clearRecordHistoryTimer()
  if (shouldAutoRecordSearchTerm(store.filter.keyword)) {
    const snapshot = store.filter.keyword
    recordHistoryTimer = setTimeout(() => {
      recordHistoryTimer = null
      if (store.filter.keyword === snapshot && shouldAutoRecordSearchTerm(snapshot))
        searchHistory.add(snapshot)
    }, 1500)
  }
  if (isDetail.value && store.filter.keyword.trim()) {
    store.scrollTop = 0
    void router.push(buildWallRoute())
  }
}

const headerCount = computed(() => {
  if (isCleanup.value)
    return undefined
  if (!isActors.value)
    return store.filteredEntries.length

  const visibleActors = store.libraryIndex.actorStats.filter(actor => !store.isActorHidden(actor.key))
  const keyword = store.filter.keyword.trim().toLowerCase()
  if (!keyword)
    return visibleActors.length

  const keywordTokens = splitKeywordTokens(store.filter.keyword).map(token => ({
    lower: token.toLowerCase(),
    normalized: normalizeActressName(token),
  }))
  return visibleActors.filter(actor =>
    [actor.name, ...actor.aliases].some(name =>
      keywordTokens.some(token => matchesActorText(name, token.lower, token.normalized)),
    ),
  ).length
})

const activeCustomSection = computed(() => {
  if (!store.filter.view.startsWith('section:'))
    return undefined
  const id = store.filter.view.slice('section:'.length)
  return store.customSections.find(sec => sec.id === id)
})

const activePlaylist = computed(() => {
  if (!store.filter.view.startsWith('playlist:'))
    return undefined
  const id = store.filter.view.slice('playlist:'.length)
  return store.playlists.find(item => item.id === id)
})

const breadcrumbs = computed(() =>
  buildLibraryBreadcrumbs({
    routeName: String(route.name ?? 'library'),
    view: store.filter.view,
    breadcrumbOrigin: store.breadcrumbOrigin,
    sectionName: activeCustomSection.value?.name,
    playlistName: activePlaylist.value?.name,
    actor: store.filter.actor,
    genre: store.filter.genre,
    director: store.filter.director,
    publisher: store.filter.publisher,
    uncensoredKind: store.filter.uncensoredKind,
    driveLabelId: store.filter.driveLabel,
    driveLabelName: activeDriveLabelName.value,
    autoTag: store.filter.autoTag,
    detailLabel: detailLabel.value,
    count: headerCount.value,
  }),
)

const subFilterCount = computed(() => {
  let count = 0
  if (store.filter.genre)
    count += 1
  if (store.filter.year !== undefined)
    count += 1
  if (store.filter.director)
    count += 1
  if (store.filter.publisher)
    count += 1
  if (store.filter.driveLabel)
    count += 1
  if (store.filter.autoTag)
    count += 1
  if (store.filter.scrapeStatus !== 'all')
    count += 1
  if (store.filter.recentDays !== undefined)
    count += 1
  if (store.filter.onlyStarred)
    count += 1
  if (store.filter.onlyMarked)
    count += 1
  if (store.filter.onlyLtx)
    count += 1
  if (store.filter.onlyUncensored)
    count += 1
  if (store.filter.uncensoredKind)
    count += 1
  return count
})

const filterButtonActive = computed(() =>
  isActors.value
    ? props.showFilters || actorFilter.activeCount.value > 0
    : props.showFilters || subFilterCount.value > 0,
)

const lowFreqActorCount = computed(() => {
  const maxWorks = actorFilter.safeLowFreqMaxWorks.value
  return store.libraryIndex.actorStats.filter(actor => !store.isActorHidden(actor.key) && actor.count <= maxWorks).length
})

const hideLowFreqTooltip = computed(() => {
  const maxWorks = actorFilter.safeLowFreqMaxWorks.value
  const countText = lowFreqActorCount.value > 0 ? `，当前命中 ${lowFreqActorCount.value} 位` : ''
  return actorFilter.hideLowFreq.value
    ? `已隐藏低频演员（≤${maxWorks}部作品${countText}），点击显示全部`
    : `显示全部演员（点击隐藏≤${maxWorks}部作品的低频演员${countText}）`
})

const hasActiveFilter = computed(() =>
  Boolean(
    store.filter.keyword.trim()
    || store.filter.actor
    || store.filter.genre
    || store.filter.driveLabel
    || store.filter.autoTag
    || (store.filter.view !== 'all'
      && store.filter.view !== 'cinema'
      && store.filter.view !== 'history'
      && !store.filter.view.startsWith('section:')
      && !store.filter.view.startsWith('playlist:'))
    || subFilterCount.value > 0,
  ),
)

const showClearFiltersButton = computed(() => {
  if (isDetail.value || isCleanup.value)
    return false
  if (isActors.value)
    return actorFilter.hasActiveFilter.value || Boolean(store.filter.keyword.trim())
  return hasActiveFilter.value
})

const hideAdTooltip = computed(() => {
  const joiner = store.adFilterOptions.matchMode === 'or' ? '或' : '且'
  const rule = `≤${store.adFilterOptions.maxDurationSec}秒 ${joiner} ≤${store.adFilterOptions.maxSizeMB}MB，或含广告词`
  const countText = store.adEntryCount > 0 ? `，当前命中 ${store.adEntryCount} 条` : ''
  return store.hideAdVideos
    ? `已隐藏疑似广告视频（${rule}${countText}），点击显示全部`
    : `显示全部视频（点击隐藏疑似广告：${rule}${countText}）`
})

const headerSecondaryAction = computed<{ label: string, tooltip: string, icon: (typeof I)[keyof typeof I], disabled?: boolean, onClick: () => void } | null>(() => {
  if (activePlaylist.value) {
    const playlist = activePlaylist.value
    const playlistEntries = store.getPlaylistEntries(playlist.id)
    return {
      label: '整理到目录',
      tooltip: `将片单「${playlist.name}」内的作品整理移动到 115 物理目录（可选创建物理栏目）`,
      icon: I.FOLDER_OPEN,
      disabled: playlistEntries.length === 0,
      onClick: () => {
        void fileActions.materializePlaylistToFolder(playlist, playlistEntries)
      },
    }
  }
  if (activeCustomSection.value) {
    const section = activeCustomSection.value
    const currentEntries = store.filteredEntries
    return {
      label: '存为片单',
      tooltip: hasActiveFilter.value
        ? `将栏目「${section.name}」当前筛选结果（${currentEntries.length} 部）存为自定义片单`
        : `将物理栏目「${section.name}」存为自定义片单`,
      icon: I.PLAYLIST,
      disabled: currentEntries.length === 0,
      onClick: () => {
        store.openCreatePlaylistDialog({
          initialName: hasActiveFilter.value ? `${section.name} 筛选` : `${section.name} 精选`,
          initialDescription: hasActiveFilter.value
            ? `由栏目「${section.name}」当前筛选结果派生`
            : `由物理栏目「${section.name}」派生`,
          initialEntries: currentEntries,
        })
      },
    }
  }
  return null
})

const headerFolderAction = computed<{ label: string, tooltip: string, icon?: (typeof I)[keyof typeof I], onClick: () => void } | null>(() => {
  if (store.filter.view === 'history' && store.historyCount > 0) {
    return {
      label: '清空历史',
      tooltip: '清空全部观看历史记录（不影响网盘文件与 115 云端进度）',
      icon: I.DELETE,
      onClick: async () => {
        const confirmed = await dialog.confirm({
          title: '清空观看历史',
          content: '确定清空全部本地观看历史记录吗？不会删除网盘原文件或 115 云端播放进度。',
          confirmText: '确认清空',
          cancelText: '取消',
        })
        if (!confirmed)
          return
        store.clearWatchHistory()
        toast.success('已清空观看历史')
      },
    }
  }
  if (activePlaylist.value) {
    const playlist = activePlaylist.value
    return {
      label: '编辑片单',
      tooltip: `编辑片单「${playlist.name}」的名称、简介与作品顺序`,
      icon: I.RENAME,
      onClick: () => store.openEditPlaylistDialog(playlist.id),
    }
  }
  if (store.filter.view === 'cinema') {
    const count = getIndexFoldersByCategory(store.indexRootFolders, 'cinema').length
    return {
      label: count > 0 ? `院线目录 (${count})` : '配置院线目录',
      tooltip: '设置院线影视扫描与刮削目录（支持多选）',
      onClick: () => store.configureCategoryFolders('cinema'),
    }
  }
  if (activeCustomSection.value) {
    const section = activeCustomSection.value
    return {
      label: `栏目设置 (${section.folders.length})`,
      tooltip: `编辑「${section.name}」的目录与刮削模式`,
      onClick: () => store.editCustomSection(section.id),
    }
  }
  if (store.filter.view === 'all') {
    const count = getIndexFoldersByCategory(store.indexRootFolders, 'jav').length
    return {
      label: count > 0 ? `AV 目录 (${count})` : 'AV 目录 (全盘)',
      tooltip: '设置「番号影视」AV 扫描与刮削目录（不选默认全盘）',
      onClick: () => store.configureCategoryFolders('jav'),
    }
  }
  return null
})

const densityLabel = computed(() => {
  if (store.density === 'compact')
    return '紧凑'
  if (store.density === 'relaxed')
    return '宽松'
  return '标准'
})

function handleWallPageSizeChange(event: Event) {
  const value = Number((event.target as HTMLSelectElement).value)
  store.setWallPageSize(value)
  if (typeof window !== 'undefined')
    window.scrollTo({ top: 0, behavior: 'auto' })
}

function toggleAspect() {
  store.aspectMode = store.aspectMode === 'landscape' ? 'portrait' : 'landscape'
}

function cycleDensity() {
  const order: Array<'compact' | 'comfortable' | 'relaxed'> = ['compact', 'comfortable', 'relaxed']
  const next = order[(order.indexOf(store.density) + 1) % order.length]
  store.density = next ?? 'comfortable'
}
</script>
