<template>
  <div class="relative min-h-[60vh] w-full px-(--main-content-gutter) pb-16">
    <!-- 顶部统计、性别筛选与排序 -->
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-3">
        <!-- 女演员 / 男演员 / 收藏 / 隐藏 互斥标签切换 -->
        <div
          class="inline-flex items-center gap-1 rounded-full border border-white/[0.06] bg-[#18181B] p-1"
          role="tablist"
          aria-label="演员分类切换"
        >
          <button
            type="button"
            role="tab"
            class="flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-colors"
            :class="activeTab === 'female'
              ? 'bg-[#B6F508] font-semibold text-[#09090B]'
              : 'text-[#A1A1AA] hover:text-[#F4F4F5]'"
            :aria-selected="activeTab === 'female'"
            @click="activeTab = 'female'"
          >
            <span>女演员</span>
            <span class="text-[11px] tabular-nums opacity-75">{{ femaleCount }}</span>
          </button>
          <button
            type="button"
            role="tab"
            class="flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-colors"
            :class="activeTab === 'male'
              ? 'bg-[#B6F508] font-semibold text-[#09090B]'
              : 'text-[#A1A1AA] hover:text-[#F4F4F5]'"
            :aria-selected="activeTab === 'male'"
            @click="activeTab = 'male'"
          >
            <span>男演员</span>
            <span class="text-[11px] tabular-nums opacity-75">{{ maleCount }}</span>
          </button>
          <button
            type="button"
            role="tab"
            class="flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-colors"
            :class="activeTab === 'favorite'
              ? 'bg-[#B6F508] font-semibold text-[#09090B]'
              : 'text-[#A1A1AA] hover:text-[#F4F4F5]'"
            :aria-selected="activeTab === 'favorite'"
            @click="activeTab = 'favorite'"
          >
            <Icon
              :name="activeTab === 'favorite' ? I.HEART_FILL : I.HEART"
              class="text-xs"
              :class="activeTab === 'favorite' ? 'text-[#09090B]' : 'text-[#F43F5E]'"
            />
            <span>收藏</span>
            <span class="text-[11px] tabular-nums opacity-75">{{ favoriteCount }}</span>
          </button>
          <button
            type="button"
            role="tab"
            class="flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-colors"
            :class="activeTab === 'hidden'
              ? 'bg-[#B6F508] font-semibold text-[#09090B]'
              : 'text-[#A1A1AA] hover:text-[#F4F4F5]'"
            :aria-selected="activeTab === 'hidden'"
            @click="activeTab = 'hidden'"
          >
            <span>隐藏</span>
            <span class="text-[11px] tabular-nums opacity-75">{{ hiddenCount }}</span>
          </button>
        </div>

        <div class="flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
          <span>
            共 <strong class="text-[#F4F4F5] tabular-nums">{{ sortedActors.length }}</strong> 位
            <template v-if="hasAnyFilter && sortedActors.length !== totalActors">
              （全部 {{ totalActors }} 位）
            </template>
          </span>
          <span class="text-[#71717A]">·</span>
          <span>点击演员查看名下作品</span>
          <template v-if="collabTokenCount >= 2">
            <span class="text-[#71717A]">·</span>
            <button
              type="button"
              class="rounded-full bg-[#B6F508]/15 px-2 py-0.5 text-[#B6F508] transition-colors hover:bg-[#B6F508]/25"
              title="在作品墙查看这些演员的合作作品"
              @click="router.push({ name: 'library' })"
            >
              合作作品 {{ store.filteredEntries.length }} 部 · 查看
            </button>
          </template>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <!-- 每页显示数量 -->
        <div
          class="hidden h-8 items-center rounded-full border border-white/[0.08] bg-[#18181B] px-2 md:inline-flex"
          title="演员墙每页显示数量"
        >
          <select
            :value="safeActorPageSize"
            aria-label="每页显示数量"
            class="cursor-pointer bg-transparent px-1 text-xs text-[#E4E4E7] outline-none"
            @change="handleMobileActorPageSizeChange"
          >
            <option
              v-for="size in WALL_PAGE_SIZE_OPTIONS"
              :key="size"
              :value="size"
              class="bg-[#18181B] text-[#F4F4F5]"
            >
              {{ size }} / 页
            </option>
          </select>
        </div>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors"
          :class="mergeSelectionMode
            ? 'border-[#B6F508]/50 bg-[#B6F508] font-semibold text-[#09090B]'
            : 'border-white/[0.08] bg-[#18181B] text-[#A1A1AA] hover:text-[#F4F4F5]'"
          @click="toggleMergeSelectionMode"
        >
          <Icon :name="I.PEOPLE" class="text-xs" />
          <span>{{ mergeSelectionMode ? '退出合并' : '合并演员' }}</span>
        </button>

        <div class="inline-flex items-center gap-1 rounded-full border border-white/[0.06] bg-[#18181B] p-1">
          <button
            v-for="option in sortOptions"
            :key="option.value"
            type="button"
            class="rounded-full px-3 py-1 text-xs transition-colors"
            :class="sortBy === option.value
              ? 'bg-[#B6F508] font-semibold text-[#09090B]'
              : 'text-[#A1A1AA] hover:text-[#F4F4F5]'"
            @click="sortBy = option.value"
          >
            {{ option.label }}
          </button>
        </div>
      </div>
    </div>

    <!-- 加载态 -->
    <div
      v-if="(store.initializing || store.indexing) && totalActors === 0"
      class="text-base-content/65 flex min-h-[50vh] flex-col items-center justify-center gap-3"
    >
      <Icon :name="I.LOADING" class="text-primary animate-spin text-3xl" />
      <p class="text-sm font-medium">
        正在汇总演员索引...
      </p>
    </div>

    <!-- 空状态 -->
    <div
      v-else-if="sortedActors.length === 0"
      class="flex min-h-[50vh] flex-col items-center justify-center gap-3"
    >
      <Empty
        :description="hasAnyFilter ? '未找到符合筛选条件的演员' : '当前筛选下暂无演员信息'"
        size="lg"
      />
      <Button
        v-if="hasAnyFilter"
        variant="soft"
        size="sm"
        class="rounded-full"
        @click="clearActorFilters"
      >
        清空筛选
      </Button>
      <Button
        v-else
        variant="soft"
        size="sm"
        class="rounded-full"
        @click="router.push({ name: 'library' })"
      >
        返回作品海报墙
      </Button>
    </div>

    <!-- 演员头像图片墙（分页 + 原生 CSS Grid） -->
    <div v-else class="flex flex-col gap-6">
      <div
        ref="actorGridRef"
        class="grid w-full gap-3"
        :style="{ gridTemplateColumns: `repeat(${actorColumns}, minmax(0, 1fr))` }"
      >
        <article
          v-for="actor in pagedActors"
          :key="actor.key"
          role="button"
          tabindex="0"
          :data-drag-select-key="actor.key"
          class="group bg-base-200/45 hover:bg-base-200/75 flex h-full cursor-pointer flex-col overflow-hidden rounded-xl border text-left transition-[border-color,background-color] duration-200"
          style="content-visibility: auto; contain-intrinsic-size: auto 250px;"
          :class="mergeSelectionMode && selectedActorKeys.has(actor.key)
            ? 'border-[#B6F508] ring-2 ring-[#B6F508]'
            : 'border-base-content/8 hover:border-primary/45'"
          @click="handleActorCardClick(actor, $event)"
          @keydown.enter.prevent="handleActorCardKeydown(actor)"
          @keydown.space.prevent="handleActorCardKeydown(actor)"
          @contextmenu.prevent="openActorMenu($event, actor)"
          @dragstart.prevent
        >
          <div class="bg-base-300/60 relative aspect-[3/4] w-full shrink-0 overflow-hidden">
            <img
              v-if="getActorAvatar(actor)"
              :src="getActorAvatar(actor)"
              :alt="actor.name"
              loading="lazy"
              decoding="async"
              draggable="false"
              referrerpolicy="no-referrer"
              class="size-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.03]"
              @error="markAvatarFailed(actor, getActorAvatar(actor))"
            >
            <div
              v-else
              class="from-base-content/10 via-base-300/80 to-base-content/5 text-base-content/45 flex size-full flex-col items-center justify-center gap-2 bg-gradient-to-br"
            >
              <span class="bg-base-content/10 text-base-content/75 flex size-12 items-center justify-center rounded-full text-lg font-semibold">
                {{ actor.name.slice(0, 1) }}
              </span>
            </div>

            <!-- 右上角：收藏爱心按钮 -->
            <button
              type="button"
              :title="store.isActorFavorite(actor.key) ? '取消收藏' : '收藏演员'"
              :aria-label="store.isActorFavorite(actor.key) ? '取消收藏' : '收藏演员'"
              :aria-pressed="store.isActorFavorite(actor.key)"
              class="fav-icon-outline absolute top-1.5 right-1.5 z-10 inline-flex cursor-pointer items-center justify-center p-0.5 drop-shadow-sm transition-[opacity,transform,color] hover:scale-110"
              :class="store.isActorFavorite(actor.key)
                ? 'text-rose-500 opacity-100'
                : 'text-rose-400/80 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-rose-500'"
              @click.stop="handleToggleFavorite(actor)"
            >
              <Icon :name="store.isActorFavorite(actor.key) ? I.HEART_FILL : I.HEART" size="custom" class="size-4" />
            </button>

            <!-- 左上角：多选勾选框或有打点作品数 -->
            <span
              v-if="mergeSelectionMode"
              class="pointer-events-none absolute top-1.5 left-1.5 z-10 flex size-5 items-center justify-center rounded-md border text-xs font-bold shadow-sm transition-colors"
              :class="selectedActorKeys.has(actor.key)
                ? 'border-[#B6F508] bg-[#B6F508] text-[#121215]'
                : 'border-white/40 bg-black/60 text-transparent'"
            >
              ✓
            </span>
            <span
              v-else-if="actor.markedCount > 0"
              title="有打点的作品数"
              class="lib-card-badge lib-card-badge-marker pointer-events-none absolute top-1.5 left-1.5"
            >
              <Icon :name="I.MARKER" :filled="true" size="custom" class="lib-card-badge-icon" />
              <span>{{ actor.markedCount }}</span>
            </span>

            <!-- 左下角：作品数 -->
            <span class="lib-card-badge pointer-events-none absolute bottom-1.5 left-1.5">
              {{ actor.count }} 部
            </span>

            <!-- 右下角：悬停更换头像 -->
            <button
              type="button"
              title="更换头像"
              aria-label="更换头像"
              class="btn btn-circle btn-xs border-base-content/15 absolute right-1.5 bottom-1.5 border bg-black/80 text-white opacity-0 shadow-sm transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-black/90"
              @click.stop="store.openAvatarPicker(actor)"
            >
              <Icon :name="I.RENAME" class="text-xs" />
            </button>
          </div>

          <div class="flex flex-col gap-0.5 p-2">
            <h3
              :title="actor.name"
              class="text-base-content truncate text-xs leading-snug font-semibold"
            >
              {{ actor.name }}
            </h3>
            <p
              v-if="store.getActorNote(actor.key)"
              :title="store.getActorNote(actor.key)"
              class="text-primary/85 truncate text-[10px] leading-tight"
            >
              {{ store.getActorNote(actor.key) }}
            </p>
            <div class="text-base-content/55 flex items-center justify-between gap-2 text-[10px] tabular-nums">
              <span>{{ actor.count }} 部作品</span>
              <span>{{ format.fileSize(actor.totalSize) }}</span>
            </div>
          </div>
        </article>
      </div>

      <!-- 底部分页切换与每页数量控制 -->
      <div
        v-if="sortedActors.length >= WALL_PAGE_SIZE_OPTIONS[0]"
        class="mt-2 flex flex-col items-center gap-3"
      >
        <Pagination
          surface="floating"
          :current-page="currentActorPage"
          :current-page-size="safeActorPageSize"
          :total="sortedActors.length"
          :page-size-options="WALL_PAGE_SIZE_OPTIONS"
          :show-size-changer="true"
          :show-quick-jumper="true"
          :labels="paginationLabels"
          :on-current-page-change="handleActorPageChange"
          :on-page-size-change="handleActorPageSizeChange"
        />
        <div class="text-base-content/55 flex flex-wrap items-center justify-center gap-3 text-xs tabular-nums">
          <span>第 {{ currentActorPage }} / {{ actorTotalPages }} 页 · 共 {{ sortedActors.length }} 位</span>
          <label
            v-if="actorTotalPages > 1 && actorTotalPages <= 500"
            class="inline-flex items-center gap-1.5 md:hidden"
          >
            <span>跳转</span>
            <select
              :value="currentActorPage"
              aria-label="跳转页码"
              class="select select-ghost select-xs bg-base-200/70 rounded-full tabular-nums"
              @change="handleMobileActorPageChange"
            >
              <option
                v-for="page in actorTotalPages"
                :key="page"
                :value="page"
              >
                第 {{ page }} 页
              </option>
            </select>
          </label>
          <label class="inline-flex items-center gap-1.5 md:hidden">
            <span>每页</span>
            <select
              :value="safeActorPageSize"
              aria-label="每页显示数量"
              class="select select-ghost select-xs bg-base-200/70 rounded-full"
              @change="handleMobileActorPageSizeChange"
            >
              <option
                v-for="size in WALL_PAGE_SIZE_OPTIONS"
                :key="size"
                :value="size"
              >
                {{ size }} 位
              </option>
            </select>
          </label>
        </div>
      </div>
    </div>

    <!-- 底部悬浮合并操作栏 -->
    <div
      v-if="mergeSelectionMode"
      class="ui-z-elevated pointer-events-none fixed right-0 bottom-16 left-[calc(var(--sider-width)+var(--rail2-width,0px))] flex justify-center px-4"
    >
      <div class="ui-glass-panel pointer-events-auto flex flex-wrap items-center gap-2 rounded-full px-4 py-2 shadow-xl">
        <span class="px-1 text-xs text-[#F4F4F5] tabular-nums">
          已选 <strong>{{ selectedActorKeys.size }}</strong> 位演员
        </span>
        <Button
          size="xs"
          color="primary"
          class="gap-1 rounded-full"
          :disabled="selectedActorKeys.size < 2"
          @click="openMergeDialogFromSelection"
        >
          <Icon :name="I.PEOPLE" class="text-xs" />
          <span>合并所选</span>
        </Button>
        <Button
          variant="ghost"
          size="xs"
          class="rounded-full"
          :disabled="selectedActorKeys.size === 0"
          @click="clearMergeSelection"
        >
          清空
        </Button>
        <Button
          variant="ghost"
          size="xs"
          class="rounded-full"
          @click="exitMergeSelectionMode"
        >
          退出
        </Button>
      </div>
    </div>

    <ActorMergeDialog
      v-model:open="mergeDialogOpen"
      :initial-actors="mergeDialogInitialActors"
      @merged="handleActorsMerged"
    />

    <ActionMenu
      aria-label="演员操作"
      :groups="actorMenuGroups"
      :open="menuOpen"
      :position="menuPosition"
      @update:open="menuOpen = $event"
    />
  </div>
</template>

<script setup lang="ts">
import type { ActionMenuGroup, PaginationLabels } from '@115master/ui'
import type { ActorFacetStat } from '@/utils/mediaIndex'
import { ActionMenu, Button, Empty, Pagination } from '@115master/ui'
import { format } from '@115master/utils'
import { useEventListener, useResizeObserver, useStorage, useTitle } from '@vueuse/core'
import { computed, h, nextTick, onActivated, onDeactivated, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAppDialog } from '@/app/dialog'
import { useToast } from '@/components'
import { syncReactiveSet, useDragMultiSelect } from '@/hooks/useDragMultiSelect'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { actionIcon } from '@/utils/action'
import { splitKeywordTokens } from '@/utils/actorCollab'
import { normalizeActressName } from '@/utils/actressNameMatcher'
import { matchesActorFilter, useActorFilter } from './components/actorFilter'
import ActorMergeDialog from './components/ActorMergeDialog.vue'
import {
  clampWallPage,
  DEFAULT_WALL_PAGE_SIZE,
  getWallTotalPages,
  normalizeWallPageSize,
  sliceWallPage,
  WALL_PAGE_SIZE_OPTIONS,
} from './components/wallPagination'

defineOptions({ name: 'LibraryActors' })

const pageTitle = useTitle('演员 · 影视库 · 115Master Fusion')

type ActorSortBy = 'count' | 'recent' | 'name'
type ActorTab = 'female' | 'male' | 'favorite' | 'hidden'

const sortOptions: Array<{ value: ActorSortBy, label: string }> = [
  { value: 'count', label: '按作品数' },
  { value: 'recent', label: '按最近入库' },
  { value: 'name', label: '按姓名' },
]

const router = useRouter()
const store = useMediaLibraryStore()
const actorFilter = useActorFilter()
const dialog = useAppDialog()
const toast = useToast()
const sortBy = useStorage<ActorSortBy>('115Master_library_actors_sort', 'count')
const activeTab = useStorage<ActorTab>('115Master_library_actors_tab', 'female')
const actorPageSize = useStorage<number>('115Master_library_actors_page_size', DEFAULT_WALL_PAGE_SIZE)
const actorPage = shallowRef(1)
const genderOverrides = useStorage<Record<string, 0 | 1>>('115Master_library_actor_gender_overrides', {})

const paginationLabels: PaginationLabels = {
  previousPage: '上一页',
  nextPage: '下一页',
  jumpToPage: '跳转页码',
  pageSize: '每页显示数量',
  pageSizeUnit: '位 / 页',
}
const failedAvatarUrls = ref(new Set<string>())

const menuTarget = shallowRef<ActorFacetStat | undefined>(undefined)
const menuOpen = shallowRef(false)
const menuPosition = shallowRef({ x: 0, y: 0 })

const mergeSelectionMode = shallowRef(false)
const selectedActorKeys = reactive(new Set<string>())
const mergeDialogOpen = shallowRef(false)
const mergeDialogInitialActors = shallowRef<ActorFacetStat[]>([])

let enteredMergeViaDrag = false
let actorDragSelect!: ReturnType<typeof useDragMultiSelect>

function toggleMergeSelectionMode() {
  mergeSelectionMode.value = !mergeSelectionMode.value
  if (!mergeSelectionMode.value) {
    selectedActorKeys.clear()
    actorDragSelect.resetAnchor()
  }
}

function clearMergeSelection() {
  selectedActorKeys.clear()
  actorDragSelect.resetAnchor()
}

function exitMergeSelectionMode() {
  mergeSelectionMode.value = false
  selectedActorKeys.clear()
  actorDragSelect.resetAnchor()
}

function handleActorCardClick(actor: ActorFacetStat, event: MouseEvent) {
  if (mergeSelectionMode.value || event.shiftKey || event.metaKey || event.ctrlKey) {
    event.preventDefault()
    if (!mergeSelectionMode.value)
      mergeSelectionMode.value = true
    actorDragSelect.selectItemClick(actor.key, event)
    return
  }
  openActorWorks(actor.name)
}

function handleActorCardKeydown(actor: ActorFacetStat) {
  if (mergeSelectionMode.value) {
    actorDragSelect.selectItemClick(actor.key)
    return
  }
  openActorWorks(actor.name)
}

function openMergeDialogFromSelection() {
  const list = store.libraryIndex.actorStats.filter(actor => selectedActorKeys.has(actor.key))
  if (list.length < 2)
    return
  mergeDialogInitialActors.value = list
  mergeDialogOpen.value = true
}

function openMergeDialogForActor(actor: ActorFacetStat) {
  mergeDialogInitialActors.value = [actor]
  mergeDialogOpen.value = true
}

function handleActorsMerged() {
  exitMergeSelectionMode()
}

function isMaleActor(actor: ActorFacetStat): boolean {
  const override = genderOverrides.value[actor.key]
  if (override !== undefined)
    return override === 0
  return (
    actor.sex === 0
    && !store.actorAvatars[actor.name]
    && !store.actorAvatars[actor.key]
    && !store.customAvatarUrls[actor.key]
  )
}

function setActorGender(actor: ActorFacetStat, sex: 0 | 1) {
  genderOverrides.value = {
    ...genderOverrides.value,
    [actor.key]: sex,
  }
  toast.success(sex === 0 ? `已将「${actor.name}」标记为男演员` : `已将「${actor.name}」标记为女演员`)
}

function resetActorGender(actor: ActorFacetStat) {
  if (genderOverrides.value[actor.key] === undefined)
    return
  const next = { ...genderOverrides.value }
  delete next[actor.key]
  genderOverrides.value = next
  toast.success(`已恢复「${actor.name}」的自动性别判定`)
}

function handleToggleFavorite(actor: ActorFacetStat) {
  const favorited = store.toggleFavoriteActor(actor.key)
  toast.success(favorited ? `已收藏「${actor.name}」` : `已取消收藏「${actor.name}」`)
}

async function handleEditActorNote(actor: ActorFacetStat) {
  const draft = ref(store.getActorNote(actor.key))
  const confirmed = await dialog.confirm({
    title: `编辑演员备注 · ${actor.name}`,
    confirmText: '保存',
    cancelText: '取消',
    content: () => h('div', { class: 'flex flex-col gap-2 py-1 text-sm' }, [
      h('p', { class: 'text-base-content/70 text-xs' }, '可用于记录外貌特征、偏好或观影笔记（支持在演员页与片库顶部搜索；曾用名请使用演员资料页的「+ 曾用名」）'),
      h('input', {
        type: 'text',
        class: 'input input-sm input-bordered w-full rounded-xl',
        placeholder: '输入备注名，留空即清除',
        value: draft.value,
        autofocus: true,
        onInput: (event: Event) => {
          draft.value = (event.target as HTMLInputElement).value
        },
      }),
    ]),
  })
  if (!confirmed)
    return
  store.setActorNote(actor.key, draft.value)
  toast.success(draft.value.trim() ? `已保存「${actor.name}」的备注` : `已清除「${actor.name}」的备注`)
}

function openActorMenu(event: MouseEvent, actor: ActorFacetStat) {
  menuTarget.value = actor
  menuPosition.value = { x: event.clientX, y: event.clientY }
  menuOpen.value = true
}

const actorMenuGroups = computed<ActionMenuGroup[]>(() => {
  const target = menuTarget.value
  if (!target)
    return []
  const male = isMaleActor(target)
  const hasOverride = genderOverrides.value[target.key] !== undefined

  return [
    [
      {
        id: 'open-works',
        label: '查看名下作品',
        leading: actionIcon(I.LIBRARY),
        onSelect: () => openActorWorks(target.name),
      },
      {
        id: 'toggle-favorite',
        label: store.isActorFavorite(target.key) ? '取消收藏' : '收藏演员',
        leading: actionIcon(store.isActorFavorite(target.key) ? I.HEART_FILL : I.HEART),
        onSelect: () => handleToggleFavorite(target),
      },
      {
        id: 'change-avatar',
        label: '更换头像',
        leading: actionIcon(I.RENAME),
        onSelect: () => store.openAvatarPicker(target),
      },
      {
        id: 'edit-note',
        label: store.getActorNote(target.key) ? '编辑备注' : '添加备注',
        leading: actionIcon(I.DOCUMENT),
        onSelect: () => void handleEditActorNote(target),
      },
      {
        id: 'merge-actor',
        label: '合并到其他演员...',
        leading: actionIcon(I.PEOPLE),
        onSelect: () => openMergeDialogForActor(target),
      },
    ],
    [
      {
        id: 'mark-gender',
        label: male ? '标记为女演员' : '标记为男演员',
        leading: actionIcon(male ? I.GENDER_FEMALE : I.GENDER_MALE),
        onSelect: () => setActorGender(target, male ? 1 : 0),
      },
      ...(hasOverride
        ? [{
            id: 'reset-gender',
            label: '恢复自动判定',
            leading: actionIcon(I.RESTART),
            onSelect: () => resetActorGender(target),
          }]
        : []),
    ],
    [
      store.isActorHidden(target.key)
        ? {
            id: 'unhide-actor',
            label: '取消隐藏',
            leading: actionIcon(I.VIEW),
            onSelect: () => {
              store.unhideActor(target.key)
              toast.success(`已取消隐藏「${target.name}」`)
            },
          }
        : {
            id: 'hide-actor',
            label: '隐藏演员',
            leading: actionIcon(I.PREVIEW_OFF),
            onSelect: () => {
              store.hideActor(target.key)
              toast.success(`已隐藏「${target.name}」，可在「隐藏」标签查看`)
            },
          },
    ],
  ]
})

const hiddenCount = computed(() =>
  store.libraryIndex.actorStats.filter(actor => store.isActorHidden(actor.key)).length,
)
const favoriteCount = computed(() =>
  store.libraryIndex.actorStats.filter(actor => store.isActorFavorite(actor.key)).length,
)
const visibleActors = computed(() =>
  store.libraryIndex.actorStats.filter(actor => !store.isActorHidden(actor.key)),
)
const maleCount = computed(() => visibleActors.value.filter(isMaleActor).length)
const femaleCount = computed(() => visibleActors.value.length - maleCount.value)
const totalActors = computed(() => {
  if (activeTab.value === 'hidden')
    return hiddenCount.value
  if (activeTab.value === 'favorite')
    return favoriteCount.value
  if (activeTab.value === 'male')
    return maleCount.value
  return femaleCount.value
})
const hasKeyword = computed(() => Boolean(store.filter.keyword.trim()))
const hasAnyFilter = computed(() => hasKeyword.value || actorFilter.hasActiveFilter.value)

function clearActorFilters() {
  store.filter.keyword = ''
  actorFilter.resetFilters()
}
/** 多个空格分隔的词：演员墙按「任一词命中」并集展示，并提示合作作品数量 */
const keywordTokenMatchers = computed(() =>
  splitKeywordTokens(store.filter.keyword).map(token => ({
    lower: token.toLowerCase(),
    normalized: normalizeActressName(token),
  })),
)
const collabTokenCount = computed(() => keywordTokenMatchers.value.length)

function matchesActorSearch(actor: ActorFacetStat, rawKeyword: string, normalizedKeyword: string): boolean {
  const note = store.getActorNote(actor.key)
  if (note && note.toLowerCase().includes(rawKeyword))
    return true
  const candidates = [actor.name, ...actor.aliases]
  return candidates.some((name) => {
    if (name.toLowerCase().includes(rawKeyword))
      return true
    return Boolean(normalizedKeyword) && normalizeActressName(name).includes(normalizedKeyword)
  })
}

function matchesActorSearchTokens(actor: ActorFacetStat): boolean {
  const tokens = keywordTokenMatchers.value
  if (tokens.length === 0)
    return true
  return tokens.some(token => matchesActorSearch(actor, token.lower, token.normalized))
}

function collectMatchedActorKeys(targetMediaKeys: Set<string> | undefined): Set<string> {
  if (!targetMediaKeys || targetMediaKeys.size === 0)
    return new Set()
  const matched = new Set<string>()
  for (const actor of store.libraryIndex.actorStats) {
    const names = [actor.name, ...actor.aliases]
    const hasMatch = names.some((name) => {
      const works = store.libraryIndex.byActor.get(name)
      if (!works || works.size === 0)
        return false
      for (const mediaKey of works) {
        if (targetMediaKeys.has(mediaKey))
          return true
      }
      return false
    })
    if (hasMatch)
      matched.add(actor.key)
  }
  return matched
}

const matchedActorKeysForGenre = computed<Set<string> | null>(() => {
  const selectedGenre = actorFilter.genre.value
  if (!selectedGenre)
    return null
  return collectMatchedActorKeys(store.libraryIndex.byGenre.get(selectedGenre))
})

const matchedActorKeysForDriveLabel = computed<Set<string> | null>(() => {
  const selectedLabel = actorFilter.driveLabel.value
  if (!selectedLabel)
    return null
  return collectMatchedActorKeys(store.libraryIndex.byDriveLabel.get(selectedLabel))
})

const matchedActorKeysForAutoTag = computed<Set<string> | null>(() => {
  const selectedAutoTag = actorFilter.autoTag.value
  if (!selectedAutoTag)
    return null
  return collectMatchedActorKeys(store.libraryIndex.byAutoTag.get(selectedAutoTag))
})

const sortedActors = computed(() => {
  const keyword = store.filter.keyword.trim().toLowerCase()
  const list = store.libraryIndex.actorStats.filter((actor) => {
    if (activeTab.value === 'favorite') {
      if (!store.isActorFavorite(actor.key))
        return false
    }
    else if (activeTab.value === 'hidden') {
      if (!store.isActorHidden(actor.key))
        return false
    }
    else {
      if (store.isActorHidden(actor.key))
        return false
      const male = isMaleActor(actor)
      if (activeTab.value === 'male' && !male)
        return false
      if (activeTab.value === 'female' && male)
        return false
    }
    if (keyword && !matchesActorSearchTokens(actor))
      return false
    const profileMetrics = actorFilter.actorProfilesByKey.value[actor.key]
    if (!matchesActorFilter(actor, actorFilter.snapshot.value, {
      hasAvatar: Boolean(getActorAvatar(actor)),
      hasNote: Boolean(store.getActorNote(actor.key)),
      matchesGenre: matchedActorKeysForGenre.value ? matchedActorKeysForGenre.value.has(actor.key) : true,
      matchesDriveLabel: matchedActorKeysForDriveLabel.value ? matchedActorKeysForDriveLabel.value.has(actor.key) : true,
      matchesAutoTag: matchedActorKeysForAutoTag.value ? matchedActorKeysForAutoTag.value.has(actor.key) : true,
      age: profileMetrics?.age,
      cup: profileMetrics?.cup,
      heightCm: profileMetrics?.heightCm,
    })) {
      return false
    }
    return true
  })

  if (sortBy.value === 'recent')
    return list.sort((a, b) => b.latestMtime - a.latestMtime || b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
  if (sortBy.value === 'name')
    return list.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
  return list.sort((a, b) => b.count - a.count || b.latestMtime - a.latestMtime || a.name.localeCompare(b.name, 'zh-CN'))
})

const safeActorPageSize = computed(() => normalizeWallPageSize(actorPageSize.value))
const actorTotalPages = computed(() => getWallTotalPages(sortedActors.value.length, safeActorPageSize.value))
const currentActorPage = computed(() => clampWallPage(actorPage.value, sortedActors.value.length, safeActorPageSize.value))
const pagedActors = computed(() => sliceWallPage(sortedActors.value, currentActorPage.value, safeActorPageSize.value))

watch([activeTab, sortBy, () => store.filter.keyword, () => actorFilter.snapshot.value], () => {
  actorPage.value = 1
})

watch([() => sortedActors.value.length, safeActorPageSize], () => {
  actorPage.value = clampWallPage(actorPage.value, sortedActors.value.length, safeActorPageSize.value)
})

function handleActorPageChange(nextPage: number) {
  actorPage.value = clampWallPage(nextPage, sortedActors.value.length, safeActorPageSize.value)
  if (typeof window !== 'undefined')
    window.scrollTo({ top: 0, behavior: 'auto' })
}

function handleActorPageSizeChange(nextSize: number) {
  actorPageSize.value = normalizeWallPageSize(nextSize)
  actorPage.value = 1
  if (typeof window !== 'undefined')
    window.scrollTo({ top: 0, behavior: 'auto' })
}

function handleMobileActorPageChange(event: Event) {
  const value = Number((event.target as HTMLSelectElement).value)
  handleActorPageChange(value)
}

function handleMobileActorPageSizeChange(event: Event) {
  const value = Number((event.target as HTMLSelectElement).value)
  handleActorPageSizeChange(value)
}

const ACTOR_CARD_GAP = 12
const actorGridRef = ref<HTMLElement>()
const actorGridWidth = shallowRef(960)

actorDragSelect = useDragMultiSelect({
  container: () => actorGridRef.value,
  orderedKeys: () => pagedActors.value.map(actor => actor.key),
  getSelectedKeys: () => selectedActorKeys,
  setSelectedKeys: next => syncReactiveSet(selectedActorKeys, next),
  onDragStart: () => {
    enteredMergeViaDrag = !mergeSelectionMode.value
    if (!mergeSelectionMode.value)
      mergeSelectionMode.value = true
  },
  onDragEnd: ({ totalSelected }) => {
    if (enteredMergeViaDrag && totalSelected === 0)
      mergeSelectionMode.value = false
    enteredMergeViaDrag = false
  },
})

const actorColumns = computed(() =>
  Math.max(3, Math.floor((Math.max(280, actorGridWidth.value) + ACTOR_CARD_GAP) / (132 + ACTOR_CARD_GAP))),
)

const isActive = shallowRef(true)

function updateActorGridMetrics() {
  if (!isActive.value || !actorGridRef.value)
    return
  const width = actorGridRef.value.clientWidth
  if (width <= 0)
    return
  actorGridWidth.value = width
}

watch(
  () => pagedActors.value.length,
  () => {
    void nextTick().then(updateActorGridMetrics)
  },
)

watch(
  () => store.libraryIndex.actorStats.length,
  (len) => {
    if (isActive.value && len > 0) {
      store.ensureActorAvatarsMatched()
      void actorFilter.hydrateActorProfiles(store.libraryIndex.actorStats)
    }
  },
)

onMounted(() => {
  store.ensureActorAvatarsMatched()
  void actorFilter.hydrateActorProfiles(store.libraryIndex.actorStats)
  updateActorGridMetrics()
})

onActivated(() => {
  isActive.value = true
  failedAvatarUrls.value = new Set()
  pageTitle.value = '演员 · 影视库 · 115Master Fusion'
  store.ensureActorAvatarsMatched()
  void actorFilter.hydrateActorProfiles(store.libraryIndex.actorStats)
  void nextTick().then(updateActorGridMetrics)
})

onDeactivated(() => {
  menuOpen.value = false
  mergeSelectionMode.value = false
  selectedActorKeys.clear()
  isActive.value = false
  store.pauseActorAvatarMatch()
})

useResizeObserver(actorGridRef, updateActorGridMetrics)
useEventListener(window, 'resize', updateActorGridMetrics)
useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (event.key !== 'Escape' || !mergeSelectionMode.value)
    return
  if (menuOpen.value || mergeDialogOpen.value || store.playerOverlayPickCode)
    return
  if (document.querySelector('dialog[open], [role="dialog"]'))
    return
  event.preventDefault()
  exitMergeSelectionMode()
})

function getActorAvatar(actor: ActorFacetStat): string {
  const candidates = store.getActorAvatarCandidates(actor)
  return candidates.find(url => !failedAvatarUrls.value.has(url)) ?? ''
}

function markAvatarFailed(actor: ActorFacetStat, url: string) {
  if (!url)
    return
  const nextFailed = new Set(failedAvatarUrls.value)
  nextFailed.add(url)
  failedAvatarUrls.value = nextFailed

  const hasNextCandidate = store.getActorAvatarCandidates(actor).some(candidate => !nextFailed.has(candidate))
  if (!hasNextCandidate)
    void store.proxyFailedActorAvatar(actor, url)
}

function openActorWorks(name: string) {
  store.setActorFilter(name, { fromActorsWall: true })
  store.scrollTop = 0
  void router.push({ name: 'library' })
}
</script>
