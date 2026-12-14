<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <!-- 顶部栏 -->
    <div class="flex shrink-0 items-center justify-between gap-2 px-3.5 pt-3.5 pb-2.5">
      <div class="flex min-w-0 items-center gap-2">
        <Icon :name="I.TAG" class="text-primary shrink-0 text-base" />
        <span class="text-base-content truncate text-sm font-semibold">标签</span>
        <span class="badge badge-ghost badge-xs tabular-nums">
          {{ headerBadgeCount }}
        </span>
      </div>
      <div class="flex shrink-0 items-center gap-1">
        <Button
          size="xs"
          :variant="managing ? 'soft' : 'ghost'"
          :color="managing ? 'primary' : 'default'"
          class="rounded-full px-2.5 text-xs"
          :aria-pressed="managing"
          @click="toggleManaging"
        >
          {{ managing ? '完成' : '管理' }}
        </Button>
        <Button
          variant="ghost"
          size="xs"
          shape="circle"
          title="刷新标签"
          aria-label="刷新标签"
          :disabled="tagStore.loading"
          @click="tagStore.load()"
        >
          <Icon :name="I.RESTART" class="text-sm" :class="tagStore.loading && 'animate-spin'" />
        </Button>
        <Button
          v-if="!mobile"
          variant="ghost"
          size="xs"
          shape="circle"
          title="收起标签栏"
          aria-label="收起标签栏"
          @click="store.setTagRailOpen(false)"
        >
          <Icon :name="I.CLOSE" class="text-sm" />
        </Button>
      </div>
    </div>

    <!-- 浏览模式分段切换 -->
    <div
      v-if="!managing"
      class="px-3 pb-2"
    >
      <div
        class="bg-base-content/5 grid grid-cols-3 gap-0.5 rounded-xl p-0.5"
        role="tablist"
        aria-label="标签来源切换"
      >
        <button
          v-for="tab in tagTabs"
          :key="tab.value"
          type="button"
          role="tab"
          :aria-selected="activeTab === tab.value"
          class="cursor-pointer rounded-lg px-1.5 py-1 text-[11px] font-medium transition-colors"
          :class="activeTab === tab.value
            ? 'bg-base-100 text-base-content shadow-xs'
            : 'text-base-content/55 hover:text-base-content'"
          @click="activeTab = tab.value"
        >
          {{ tab.label }}
        </button>
      </div>
    </div>

    <!-- 搜索框 -->
    <div class="px-3 pb-2">
      <label class="bg-base-content/5 border-base-content/8 focus-within:border-primary/40 flex h-8 items-center gap-1.5 rounded-full border px-2.5 transition-colors">
        <Icon :name="I.SEARCH" class="text-base-content/45 shrink-0 text-sm" />
        <input
          v-model="searchKeyword"
          type="text"
          class="text-base-content placeholder:text-base-content/40 min-w-0 flex-1 bg-transparent text-xs outline-none"
          placeholder="搜索标签..."
        >
        <button
          v-if="searchKeyword"
          type="button"
          class="text-base-content/45 hover:text-base-content shrink-0"
          aria-label="清空标签搜索"
          @click="searchKeyword = ''"
        >
          <Icon :name="I.CLOSE" class="text-xs" />
        </button>
      </label>
    </div>

    <!-- 管理模式顶部操作栏 -->
    <div v-if="managing" class="flex shrink-0 items-center justify-between gap-2 px-3 pb-2">
      <Button
        color="primary"
        variant="soft"
        size="xs"
        class="flex-1 gap-1 rounded-xl text-xs"
        @click="openTagForm()"
      >
        <Icon :name="I.PLUS" class="text-sm" />
        <span>新建标签</span>
      </Button>
      <Button
        v-if="manageableVisibleIds.length > 0"
        variant="ghost"
        size="xs"
        class="shrink-0 rounded-xl px-2.5 text-xs font-normal"
        @click="toggleSelectAllVisible"
      >
        {{ allVisibleSelected ? '取消全选' : '全选' }}
      </Button>
    </div>

    <div class="bg-base-content/5 mx-3 h-px shrink-0" />

    <!-- 浏览模式：全部作品 + 跨来源筛选列表 -->
    <div v-if="!managing" class="min-h-0 flex-1 overflow-y-auto px-2 py-2" :class="[...scrollbar()]">
      <button
        type="button"
        class="mb-2 flex h-8.5 w-full items-center justify-between gap-2 rounded-xl border border-transparent px-2.5 text-left text-xs transition-colors"
        :class="!activeDriveLabel && !activeAutoTag && !activeGenre
          ? 'bg-primary/15 border-primary/25 text-base-content font-medium'
          : 'text-base-content/75 hover:bg-base-content/5'"
        @click="handleSelectAllWorks"
      >
        <span class="flex min-w-0 items-center gap-2">
          <span class="bg-base-content/30 size-2 shrink-0 rounded-full" />
          <span class="truncate">{{ isActorsRoute ? '全部演员' : '全部作品' }}</span>
        </span>
        <span class="text-base-content/45 shrink-0 text-[11px] tabular-nums">
          {{ isActorsRoute ? visibleActorTotalCount : store.totalVisibleEntryCount }}
        </span>
      </button>

      <!-- 1. 115 官方标签（置顶） -->
      <section v-if="showOfficialSection" class="mb-2.5">
        <div class="flex items-center justify-between gap-2 px-2 py-1">
          <button
            type="button"
            class="text-base-content/55 hover:text-base-content flex items-center gap-1.5 text-[11px] font-medium"
            @click="officialSectionCollapsed = !officialSectionCollapsed"
          >
            <span>115 标签</span>
            <span class="text-base-content/40 tabular-nums">{{ visibleItems.length }}</span>
            <Icon
              :name="I.CHEVRON_DOWN"
              class="text-xs opacity-70 transition-transform"
              :class="officialSectionCollapsed && '-rotate-90'"
            />
          </button>
          <button
            type="button"
            class="rounded-full px-2 py-0.5 text-[11px] transition-colors"
            :class="onlyWithWorks
              ? 'bg-primary/15 text-primary font-medium'
              : 'text-base-content/50 hover:bg-base-content/5 hover:text-base-content'"
            @click="onlyWithWorks = !onlyWithWorks"
          >
            仅看有作品
          </button>
        </div>

        <template v-if="!officialSectionCollapsed">
          <div
            v-if="tagStore.error && allItems.length === 0"
            class="flex flex-col items-center justify-center gap-2 px-3 py-6 text-center"
          >
            <p class="text-base-content/60 text-xs">
              标签加载失败
            </p>
            <Button size="xs" variant="soft" class="rounded-full" @click="tagStore.load()">
              重试
            </Button>
          </div>

          <div
            v-else-if="tagStore.loading && allItems.length === 0"
            class="text-base-content/55 flex items-center justify-center gap-2 py-6 text-xs"
          >
            <Icon :name="I.LOADING" class="animate-spin text-sm" />
            <span>加载标签中...</span>
          </div>

          <div
            v-else-if="visibleItems.length === 0 && (activeTab === 'official' || (!visibleAutoTags.length && !visibleGenreGroups.length))"
            class="text-base-content/45 py-6 text-center text-xs"
          >
            {{ searchKeyword.trim() ? '无匹配标签' : '暂无关联作品的标签' }}
          </div>

          <div v-else-if="visibleItems.length > 0" class="mt-1 flex flex-wrap gap-1.5 px-1.5">
            <button
              v-for="item in visibleItems"
              :key="item.id"
              type="button"
              class="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors"
              :class="activeDriveLabel === item.id
                ? 'bg-primary/15 border-primary/35 text-base-content font-medium'
                : 'border-base-content/8 bg-base-content/4 text-base-content/75 hover:border-base-content/15 hover:bg-base-content/8 hover:text-base-content'"
              @click="handleSelectLabel(item.id)"
            >
              <span
                class="size-2 shrink-0 rounded-full"
                :class="item.color === LabelColor.Blank ? 'border-base-content/35 bg-base-content/5 border' : ''"
                :style="item.color === LabelColor.Blank ? undefined : { backgroundColor: item.color }"
              />
              <span class="truncate" :title="item.name">{{ item.name }}</span>
              <span
                class="shrink-0 text-[10px] tabular-nums"
                :class="item.count > 0 ? 'text-base-content/45' : 'text-base-content/30'"
              >
                {{ item.count }}
              </span>
            </button>
          </div>
        </template>
      </section>

      <!-- 2. 智能特征标签（扁平自由流式排布，无颜色点、无分类子标题） -->
      <section v-if="showAutoSection && visibleAutoTags.length > 0" class="mb-2.5">
        <button
          type="button"
          class="text-base-content/55 hover:text-base-content flex w-full items-center justify-between px-2 py-1 text-[11px] font-medium"
          @click="autoSectionCollapsed = !autoSectionCollapsed"
        >
          <span class="flex items-center gap-1.5">
            <span>智能特征</span>
            <span class="text-base-content/40 tabular-nums">{{ visibleAutoTags.length }}</span>
          </span>
          <Icon
            :name="I.CHEVRON_DOWN"
            class="text-xs opacity-70 transition-transform"
            :class="autoSectionCollapsed && '-rotate-90'"
          />
        </button>

        <div v-if="!autoSectionCollapsed" class="mt-1 flex flex-wrap gap-1.5 px-1.5">
          <button
            v-for="item in visibleAutoTags"
            :key="item.id"
            type="button"
            class="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors"
            :class="activeAutoTag === item.id
              ? 'bg-primary/15 border-primary/35 text-base-content font-medium'
              : 'border-base-content/8 bg-base-content/4 text-base-content/75 hover:border-base-content/15 hover:bg-base-content/8 hover:text-base-content'"
            :title="item.description"
            @click="handleSelectAutoTag(item.id)"
          >
            <span class="truncate">{{ item.label }}</span>
            <span class="text-base-content/45 shrink-0 text-[10px] tabular-nums">
              {{ item.count }}
            </span>
          </button>
        </div>
      </section>

      <!-- 3. 影片题材（仅分割标题栏，各分类直接作为顶层栏目且默认收起） -->
      <template v-if="showAutoSection && visibleGenreGroups.length > 0">
        <div class="my-2 flex items-center gap-2 px-2">
          <span class="bg-base-content/8 h-px flex-1" />
          <span class="text-base-content/40 shrink-0 text-[10px] font-medium tracking-wide">
            影片题材 · {{ visibleGenreCount }}
          </span>
          <span class="bg-base-content/8 h-px flex-1" />
        </div>

        <section
          v-for="group in visibleGenreGroups"
          :key="group.key"
          class="mb-1"
        >
          <button
            type="button"
            class="text-base-content/55 hover:text-base-content flex w-full items-center justify-between px-2 py-1 text-[11px] font-medium"
            @click="toggleGenreGroup(group.key)"
          >
            <span class="flex items-center gap-1.5">
              <span>{{ group.label }}</span>
              <span class="text-base-content/40 tabular-nums">{{ group.items.length }}</span>
            </span>
            <Icon
              :name="I.CHEVRON_DOWN"
              class="text-xs opacity-70 transition-transform"
              :class="!isGenreGroupExpanded(group.key) && '-rotate-90'"
            />
          </button>

          <template v-if="isGenreGroupExpanded(group.key)">
            <div class="mt-1 flex flex-wrap gap-1.5 px-1.5">
              <button
                v-for="item in getDisplayedGenreItems(group)"
                :key="item.name"
                type="button"
                class="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors"
                :class="activeGenre === item.name
                  ? 'bg-primary/15 border-primary/35 text-base-content font-medium'
                  : 'border-base-content/8 bg-base-content/4 text-base-content/75 hover:border-base-content/15 hover:bg-base-content/8 hover:text-base-content'"
                @click="handleSelectGenre(item.name)"
              >
                <span class="truncate" :title="item.name">{{ item.name }}</span>
                <span class="text-base-content/45 shrink-0 text-[10px] tabular-nums">
                  {{ item.count }}
                </span>
              </button>
            </div>

            <button
              v-if="!searchKeyword.trim() && group.items.length > GENRE_GROUP_PREVIEW_LIMIT"
              type="button"
              class="text-primary/80 hover:text-primary px-2 py-1 text-left text-[11px] transition-colors"
              @click="toggleGenreGroupExpandAll(group.key)"
            >
              {{ expandedGenreGroups.has(group.key) ? '收起部分' : `展开全部 (${group.items.length})` }}
            </button>
          </template>
        </section>
      </template>

      <!-- 纯自动标签空搜索兜底 -->
      <div
        v-if="activeTab === 'auto' && visibleAutoTags.length === 0 && visibleGenreGroups.length === 0"
        class="text-base-content/45 py-8 text-center text-xs"
      >
        {{ searchKeyword.trim() ? '无匹配的自动标签' : '暂无自动生成的筛选标签' }}
      </div>
    </div>

    <!-- 管理模式列表（支持单条编辑/删除及勾选批量删除） -->
    <div v-else ref="manageListRef" class="relative min-h-0 flex-1 overflow-y-auto px-2 py-2" :class="[...scrollbar()]">
      <div
        v-if="tagStore.error && allItems.length === 0"
        class="flex flex-col items-center justify-center gap-2 px-3 py-10 text-center"
      >
        <p class="text-base-content/60 text-xs">
          标签加载失败
        </p>
        <Button size="xs" variant="soft" class="rounded-full" @click="tagStore.load()">
          重试
        </Button>
      </div>

      <div
        v-else-if="tagStore.loading && allItems.length === 0"
        class="text-base-content/55 flex items-center justify-center gap-2 py-10 text-xs"
      >
        <Icon :name="I.LOADING" class="animate-spin text-sm" />
        <span>加载标签中...</span>
      </div>

      <div
        v-else-if="visibleItems.length === 0"
        class="text-base-content/45 py-8 text-center text-xs"
      >
        {{ searchKeyword.trim() ? '无匹配标签' : '暂无标签，点击上方新建' }}
      </div>

      <ul v-else class="flex flex-col gap-0.5">
        <li
          v-for="item in visibleItems"
          :key="item.id"
          :data-drag-select-key="item.fromDrive ? item.id : undefined"
          class="group hover:bg-base-content/5 flex h-9 items-center justify-between gap-1.5 rounded-xl px-2 transition-colors"
          :class="selectedTagIds.has(item.id) ? 'bg-primary/10' : ''"
        >
          <label class="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
            <input
              v-if="item.fromDrive"
              type="checkbox"
              class="checkbox checkbox-xs checkbox-primary shrink-0"
              :checked="selectedTagIds.has(item.id)"
              @click="handleTagCheckboxClick(item.id, $event)"
            >
            <span
              class="size-2.5 shrink-0 rounded-full"
              :class="item.color === LabelColor.Blank ? 'border-base-content/35 bg-base-content/5 border' : ''"
              :style="item.color === LabelColor.Blank ? undefined : { backgroundColor: item.color }"
            />
            <span class="text-base-content/85 min-w-0 flex-1 truncate text-xs" :title="item.name">
              {{ item.name }}
            </span>
            <span class="text-base-content/40 shrink-0 text-[11px] tabular-nums">
              {{ item.count }}
            </span>
          </label>
          <div
            v-if="item.fromDrive"
            class="flex shrink-0 items-center gap-0.5"
          >
            <Button
              variant="ghost"
              size="xs"
              shape="circle"
              title="编辑标签"
              aria-label="编辑标签"
              @click="openTagForm(findDriveTag(item.id))"
            >
              <Icon :name="I.RENAME" class="text-xs" />
            </Button>
            <Button
              color="error"
              variant="ghost"
              size="xs"
              shape="circle"
              title="删除标签"
              aria-label="删除标签"
              @click="deleteTag(findDriveTag(item.id))"
            >
              <Icon :name="I.DELETE" class="text-xs" />
            </Button>
          </div>
        </li>
      </ul>
    </div>

    <!-- 管理模式底部批量删除栏 -->
    <div
      v-if="managing && selectedTagIds.size > 0"
      class="border-base-content/5 flex shrink-0 items-center justify-between gap-2 border-t px-3 py-2"
    >
      <span class="text-base-content/70 text-xs tabular-nums">
        已选 {{ selectedTagIds.size }} 个
      </span>
      <Button
        color="error"
        variant="soft"
        size="xs"
        class="gap-1 rounded-full px-3 text-xs"
        @click="deleteBatchSelected"
      >
        <Icon :name="I.DELETE" class="text-xs" />
        <span>批量删除</span>
      </Button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { GenreGroup, GenreGroupKey } from './genreGroups'
import type { TagRailTab } from './tagRail'
import type { TagFormState } from '@/pages/tags/TagFormContent'
import type { Tag } from '@/store/tagList'
import type { AutoTagId } from '@/utils/mediaIndex'
import { Api, Core } from '@115master/drive115'
import { Button, scrollbar } from '@115master/ui'
import { useStorage } from '@vueuse/core'
import { computed, h, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAppDialog } from '@/app/dialog'
import { useToast } from '@/components'
import { useDragMultiSelect } from '@/hooks/useDragMultiSelect'
import { I, Icon } from '@/icons'
import TagFormContent from '@/pages/tags/TagFormContent'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { useTagStore } from '@/store/tagList'
import { useActorFilter } from './actorFilter'
import { groupGenres } from './genreGroups'
import {
  filterAutoTagFacets,
  filterGenreGroups,
  filterTagRailItems,
  mergeTagRailItems,
} from './tagRail'

const props = defineProps<{
  mobile?: boolean
}>()

const { LabelColor } = Api.TagApi.Req

const GENRE_GROUP_PREVIEW_LIMIT = 15
const tagTabs: ReadonlyArray<{ value: TagRailTab, label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'official', label: '115 标签' },
  { value: 'auto', label: '自动标签' },
]

const route = useRoute()
const router = useRouter()
const store = useMediaLibraryStore()
const actorFilter = useActorFilter()
const tagStore = useTagStore()
const dialog = useAppDialog()
const toast = useToast()

const isActorsRoute = computed(() => route.name === 'library-actors')
const visibleActorTotalCount = computed(() =>
  store.libraryIndex.actorStats.filter(actor => !store.isActorHidden(actor.key)).length,
)
const activeDriveLabel = computed(() =>
  isActorsRoute.value ? actorFilter.driveLabel.value : store.filter.driveLabel,
)
const activeAutoTag = computed(() =>
  isActorsRoute.value ? actorFilter.autoTag.value : store.filter.autoTag,
)
const activeGenre = computed(() =>
  isActorsRoute.value ? actorFilter.genre.value : store.filter.genre,
)

const managing = ref(false)
const manageListRef = ref<HTMLElement>()
const activeTab = useStorage<TagRailTab>('115Master_library_tag_rail_tab', 'all')
const searchKeyword = ref('')
const onlyWithWorks = ref(false)
const selectedTagIds = ref(new Set<string>())
const autoSectionCollapsed = ref(false)
const officialSectionCollapsed = ref(false)
const expandedGenreSections = ref(new Set<GenreGroupKey>())
const expandedGenreGroups = ref(new Set<GenreGroupKey>())

const allItems = computed(() =>
  mergeTagRailItems(tagStore.tags, store.libraryIndex.driveLabels, LabelColor.Blank),
)

const visibleItems = computed(() =>
  filterTagRailItems(allItems.value, {
    keyword: searchKeyword.value,
    mode: managing.value ? 'manage' : 'filter',
    onlyWithWorks: onlyWithWorks.value,
  }),
)

const visibleAutoTags = computed(() =>
  filterAutoTagFacets(store.libraryIndex.autoTags, searchKeyword.value),
)

const groupedGenres = computed(() =>
  groupGenres(store.libraryIndex.genres),
)

const visibleGenreGroups = computed(() =>
  filterGenreGroups(groupedGenres.value, searchKeyword.value),
)

const visibleGenreCount = computed(() =>
  visibleGenreGroups.value.reduce((sum, group) => sum + group.items.length, 0),
)

const showOfficialSection = computed(() => activeTab.value !== 'auto')
const showAutoSection = computed(() => activeTab.value !== 'official')

const headerBadgeCount = computed(() => {
  if (managing.value || activeTab.value === 'official')
    return allItems.value.length
  if (activeTab.value === 'auto')
    return store.libraryIndex.autoTags.length + store.libraryIndex.genres.length
  return allItems.value.length + store.libraryIndex.autoTags.length + store.libraryIndex.genres.length
})

const manageableVisibleIds = computed(() =>
  visibleItems.value.filter(item => item.fromDrive).map(item => item.id),
)

const allVisibleSelected = computed(() =>
  manageableVisibleIds.value.length > 0
  && manageableVisibleIds.value.every(id => selectedTagIds.value.has(id)),
)

const tagDragSelect = useDragMultiSelect({
  container: () => manageListRef.value,
  enabled: () => managing.value,
  orderedKeys: () => manageableVisibleIds.value,
  getSelectedKeys: () => selectedTagIds.value,
  setSelectedKeys: (next) => {
    selectedTagIds.value = new Set(next)
  },
})

function toggleManaging() {
  managing.value = !managing.value
  if (!managing.value) {
    selectedTagIds.value = new Set()
    tagDragSelect.resetAnchor()
  }
}

function handleTagCheckboxClick(id: string, event: MouseEvent) {
  const checked = tagDragSelect.selectItemClick(id, event)
  const input = event.currentTarget as HTMLInputElement | null
  if (input)
    input.checked = checked
}

function toggleSelectAllVisible() {
  if (allVisibleSelected.value) {
    const next = new Set(selectedTagIds.value)
    for (const id of manageableVisibleIds.value)
      next.delete(id)
    selectedTagIds.value = next
    return
  }
  const next = new Set(selectedTagIds.value)
  for (const id of manageableVisibleIds.value)
    next.add(id)
  selectedTagIds.value = next
}

function isGenreGroupExpanded(key: GenreGroupKey): boolean {
  if (searchKeyword.value.trim())
    return true
  return expandedGenreSections.value.has(key)
}

function toggleGenreGroup(key: GenreGroupKey) {
  const next = new Set(expandedGenreSections.value)
  if (next.has(key))
    next.delete(key)
  else
    next.add(key)
  expandedGenreSections.value = next
}

function toggleGenreGroupExpandAll(key: GenreGroupKey) {
  const next = new Set(expandedGenreGroups.value)
  if (next.has(key))
    next.delete(key)
  else
    next.add(key)
  expandedGenreGroups.value = next
}

function getDisplayedGenreItems(group: GenreGroup) {
  if (searchKeyword.value.trim() || expandedGenreGroups.value.has(group.key))
    return group.items
  return group.items.slice(0, GENRE_GROUP_PREVIEW_LIMIT)
}

function findDriveTag(id: string): Tag | undefined {
  return tagStore.tags.find(tag => tag.id === id)
}

function finalizeTagSelectionNavigation() {
  if (route.name !== 'library' || route.query.view) {
    if (route.name !== 'library')
      store.scrollTop = 0
    void router.push({ name: 'library', query: props.mobile ? {} : { tags: '1' } })
  }
  if (props.mobile)
    store.setTagRailOpen(false)
}

function handleSelectAllWorks() {
  if (isActorsRoute.value) {
    actorFilter.driveLabel.value = undefined
    actorFilter.autoTag.value = undefined
    actorFilter.genre.value = undefined
    if (props.mobile)
      store.setTagRailOpen(false)
    return
  }
  if (store.filter.view !== 'all')
    store.setView('all')
  store.selectDriveLabel(undefined)
  store.selectAutoTag(undefined)
  store.selectGenre(undefined)
  finalizeTagSelectionNavigation()
}

function handleSelectLabel(labelId?: string) {
  if (isActorsRoute.value) {
    actorFilter.autoTag.value = undefined
    actorFilter.genre.value = undefined
    actorFilter.driveLabel.value = actorFilter.driveLabel.value === labelId ? undefined : labelId
    if (props.mobile)
      store.setTagRailOpen(false)
    return
  }
  if (store.filter.view !== 'all')
    store.setView('all')
  store.selectAutoTag(undefined)
  store.selectGenre(undefined)
  store.selectDriveLabel(labelId)
  finalizeTagSelectionNavigation()
}

function handleSelectAutoTag(tagId: AutoTagId) {
  if (isActorsRoute.value) {
    actorFilter.driveLabel.value = undefined
    actorFilter.genre.value = undefined
    actorFilter.autoTag.value = actorFilter.autoTag.value === tagId ? undefined : tagId
    if (props.mobile)
      store.setTagRailOpen(false)
    return
  }
  if (store.filter.view !== 'all')
    store.setView('all')
  store.selectDriveLabel(undefined)
  store.selectGenre(undefined)
  store.selectAutoTag(tagId)
  finalizeTagSelectionNavigation()
}

function handleSelectGenre(genre: string) {
  if (isActorsRoute.value) {
    actorFilter.driveLabel.value = undefined
    actorFilter.autoTag.value = undefined
    actorFilter.genre.value = actorFilter.genre.value === genre ? undefined : genre
    if (props.mobile)
      store.setTagRailOpen(false)
    return
  }
  if (store.filter.view !== 'all')
    store.setView('all')
  store.selectDriveLabel(undefined)
  store.selectAutoTag(undefined)
  store.selectGenre(genre)
  finalizeTagSelectionNavigation()
}

function openTagForm(tag?: Tag) {
  const form = reactive<TagFormState>({
    name: tag?.name ?? '',
    color: tag?.color ?? LabelColor.Blank,
    error: '',
    submitting: false,
  })
  dialog.create({
    title: tag ? '编辑标签' : '新建标签',
    content: () => h(TagFormContent, { form }),
    confirmText: tag ? '保存' : '创建',
    cancelText: '取消',
    closeOnBackdrop: true,
    onConfirm: async () => {
      if (form.submitting)
        return false
      const err = tagStore.checkName(form.name, tag?.id)
      if (err) {
        form.error = err
        return false
      }
      form.submitting = true
      try {
        if (tag)
          await tagStore.update(tag.id, form.name.trim(), form.color)
        else
          await tagStore.create(form.name.trim(), form.color)
      }
      catch (e) {
        form.error = Core.toDrive115Error(e).message
        return false
      }
      finally {
        form.submitting = false
      }
    },
  })
}

async function deleteTag(tag?: Tag) {
  if (!tag)
    return
  const confirmed = await dialog.confirm({
    title: '删除标签',
    content: `确定删除「${tag.name}」吗？该标签会从所有关联文件移除，且不可恢复。`,
    confirmText: '删除',
    cancelText: '取消',
  })
  if (!confirmed)
    return
  try {
    await tagStore.remove(tag.id)
    if (store.filter.driveLabel === tag.id)
      store.selectDriveLabel(undefined)
    if (actorFilter.driveLabel.value === tag.id)
      actorFilter.driveLabel.value = undefined
    if (selectedTagIds.value.has(tag.id)) {
      const next = new Set(selectedTagIds.value)
      next.delete(tag.id)
      selectedTagIds.value = next
    }
  }
  catch (e) {
    toast.error(Core.toDrive115Error(e).message)
  }
}

async function deleteBatchSelected() {
  const ids = Array.from(selectedTagIds.value)
  if (ids.length === 0)
    return
  if (ids.length === 1) {
    const tag = findDriveTag(ids[0])
    if (tag) {
      await deleteTag(tag)
      return
    }
  }

  const confirmed = await dialog.confirm({
    title: '批量删除标签',
    content: `将删除选中的 ${ids.length} 个标签，并从所有关联文件移除，且不可恢复。`,
    confirmText: '删除',
    cancelText: '取消',
  })
  if (!confirmed)
    return

  const failed = await tagStore.removeBatch(ids)
  const failedSet = new Set(failed.map(item => item.id))
  for (const id of ids) {
    if (!failedSet.has(id) && store.filter.driveLabel === id)
      store.selectDriveLabel(undefined)
    if (!failedSet.has(id) && actorFilter.driveLabel.value === id)
      actorFilter.driveLabel.value = undefined
  }
  selectedTagIds.value = failedSet

  if (failed.length > 0) {
    const names = failed.map(f => findDriveTag(f.id)?.name ?? f.id).join('、')
    toast.error(`${failed.length} 个删除失败：${names}`)
    return
  }
  toast.success(`已删除 ${ids.length} 个标签`)
}
</script>
