<template>
  <aside
    aria-label="演员个人资料"
    class="w-full shrink-0 lg:sticky lg:top-20 lg:w-72 lg:self-start xl:w-80"
  >
    <div class="bg-base-200/55 border-base-content/8 relative flex max-h-[calc(100dvh-6rem)] flex-col overflow-hidden rounded-3xl border lg:max-h-[calc(100dvh-6.5rem)]">
      <!-- 氛围模糊底图 -->
      <div
        v-if="avatarSrc"
        class="pointer-events-none absolute inset-x-0 top-0 h-44 scale-110 bg-cover bg-center opacity-20 blur-2xl"
        :style="{ backgroundImage: `url(${avatarSrc})` }"
      />
      <div class="from-base-200/30 via-base-200/80 to-base-200 pointer-events-none absolute inset-x-0 top-0 h-48 bg-gradient-to-b" />

      <div class="actor-profile-scroll relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-4">
        <!-- 顶部工具按钮 -->
        <div class="flex items-center justify-between gap-2">
          <span class="text-base-content/55 text-[11px] font-medium tracking-wide">
            演员资料
          </span>
          <div class="flex items-center gap-1">
            <Button
              variant="ghost"
              size="xs"
              shape="circle"
              title="更换头像"
              aria-label="更换头像"
              @click="openAvatarPicker"
            >
              <Icon :name="I.RENAME" class="text-sm" />
            </Button>
            <Button
              variant="ghost"
              size="xs"
              shape="circle"
              title="刷新个人资料"
              aria-label="刷新个人资料"
              :disabled="loading"
              @click="loadProfile(true)"
            >
              <Icon :name="I.RESTART" class="text-sm" :class="loading && 'animate-spin'" />
            </Button>
            <Button
              variant="ghost"
              size="xs"
              shape="circle"
              title="退出演员筛选"
              aria-label="退出演员筛选"
              @click="closeActorRail"
            >
              <Icon :name="I.CLOSE" class="text-sm" />
            </Button>
          </div>
        </div>

        <!-- 头像与姓名 -->
        <div class="flex items-center gap-3.5 lg:flex-col lg:items-center lg:text-center">
          <div class="bg-base-300/70 border-base-content/10 size-20 shrink-0 overflow-hidden rounded-2xl border shadow-md lg:size-36 lg:rounded-3xl">
            <img
              v-if="avatarSrc && !avatarFailed"
              :src="avatarSrc"
              :alt="displayName"
              referrerpolicy="no-referrer"
              class="size-full object-cover object-top"
              @error="avatarFailed = true"
            >
            <div
              v-else
              class="text-base-content/55 flex size-full items-center justify-center text-3xl font-semibold"
            >
              {{ displayName.slice(0, 1) }}
            </div>
          </div>

          <div class="flex min-w-0 flex-1 flex-col gap-1 lg:w-full lg:items-center">
            <h2 class="text-base-content truncate text-lg leading-snug font-bold">
              {{ displayName }}
            </h2>
            <p
              v-if="activeYearRange"
              class="text-base-content/55 text-xs tabular-nums"
            >
              本库作品年份 {{ activeYearRange }}
            </p>
            <div class="mt-1 flex w-full flex-col gap-1 lg:items-center">
              <span v-if="displayAliasEntries.length > 0" class="text-base-content/45 text-[10px]">曾用名</span>
              <div class="flex flex-wrap items-center gap-1 lg:justify-center">
                <template v-for="item in displayAliasEntries" :key="item.name">
                  <button
                    v-if="item.mergeableActor"
                    type="button"
                    class="border-primary/40 bg-primary/15 text-primary hover:bg-primary/25 inline-flex max-w-40 cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors"
                    :title="`点击将本库独立演员「${item.mergeableActor.name}」（${item.mergeableActor.count} 部作品）合并到「${displayName}」`"
                    @click.stop="handleMergeSuggestedActor(item.mergeableActor)"
                  >
                    <span class="truncate">{{ item.name }}</span>
                    <span class="shrink-0 opacity-80">· 可合并</span>
                  </button>
                  <span
                    v-else
                    class="bg-base-content/8 text-base-content/75 inline-flex max-w-40 items-center gap-0.5 rounded-full py-0.5 pr-1 pl-2 text-[10px]"
                    :title="item.removable ? `${item.name}（点击右侧更多操作可设为默认名或删除）` : `${item.name}（点击右侧更多操作可设为默认名）`"
                  >
                    <span class="truncate">{{ item.name }}</span>
                    <button
                      type="button"
                      class="text-base-content/50 hover:text-base-content inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full p-0.5 transition-colors"
                      :aria-label="`更多操作：${item.name}`"
                      title="设为默认名或删除"
                      @click.stop="openAliasMenu($event, item)"
                    >
                      <Icon :name="I.MORE" class="size-3" />
                    </button>
                  </span>
                </template>
                <button
                  v-if="!addingAlias"
                  type="button"
                  class="text-base-content/50 hover:text-primary hover:border-primary/40 border-base-content/15 inline-flex cursor-pointer items-center gap-0.5 rounded-full border border-dashed px-2 py-0.5 text-[10px] transition-colors"
                  title="手动添加曾用名标签（多个可用逗号分隔）"
                  @click="startAddAlias"
                >
                  <span>+ 曾用名</span>
                </button>
              </div>
              <div v-if="addingAlias" class="mt-1 flex w-full items-center gap-1">
                <input
                  v-model="aliasDraft"
                  type="text"
                  class="input input-xs input-bordered bg-base-100/70 min-w-0 flex-1 rounded-xl"
                  placeholder="输入曾用名（逗号分隔可填多个）"
                  autofocus
                  @keydown.enter.prevent="saveManualAliases"
                  @keydown.esc.prevent="commitAliasOnBlurOrEsc"
                  @blur="commitAliasOnBlurOrEsc"
                >
                <button
                  type="button"
                  class="btn btn-primary btn-xs shrink-0 rounded-lg"
                  @mousedown.prevent
                  @click="saveManualAliases"
                >
                  添加
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs shrink-0 rounded-lg"
                  @mousedown.prevent
                  @click="cancelAddAlias"
                >
                  取消
                </button>
              </div>
            </div>

            <!-- 演员备注栏（特征 / 观影笔记等） -->
            <div class="mt-1.5 w-full">
              <label class="bg-base-100/50 border-base-content/10 focus-within:border-primary/50 flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-left transition-colors">
                <span class="text-base-content/45 shrink-0 text-[10px] font-medium">备注</span>
                <input
                  v-model="noteDraft"
                  type="text"
                  aria-label="演员备注栏"
                  class="text-base-content placeholder:text-base-content/35 min-w-0 flex-1 bg-transparent text-[11px] outline-none"
                  placeholder="特征、偏好或观影笔记（回车保存）"
                  @keydown.enter.prevent="commitNoteOnEnter"
                  @keydown.esc.prevent="commitNoteOnEnter"
                  @blur="saveNoteIfChanged"
                >
              </label>
            </div>
          </div>
        </div>

        <!-- 收藏与隐藏快捷操作 -->
        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            class="btn btn-xs gap-1.5 rounded-xl font-medium"
            :class="isFavorite
              ? 'btn-error btn-soft'
              : 'btn-ghost bg-base-100/50 border-base-content/8 text-base-content/75 hover:text-error border'"
            @click="handleToggleFavorite"
          >
            <Icon :name="isFavorite ? I.HEART_FILL : I.HEART" class="text-xs" />
            <span>{{ isFavorite ? '已收藏' : '收藏演员' }}</span>
          </button>
          <button
            type="button"
            class="btn btn-xs gap-1.5 rounded-xl font-medium"
            :class="isHidden
              ? 'btn-warning btn-soft'
              : 'btn-ghost bg-base-100/50 border-base-content/8 text-base-content/75 hover:text-warning border'"
            @click="handleToggleHidden"
          >
            <Icon :name="isHidden ? I.VIEW : I.PREVIEW_OFF" class="text-xs" />
            <span>{{ isHidden ? '已隐藏' : '隐藏演员' }}</span>
          </button>
        </div>

        <!-- 单演员范围批量去重与合并 -->
        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            class="btn btn-xs gap-1.5 rounded-xl font-medium"
            :title="actorDuplicateRedundantCount > 0 ? `共 ${actorDuplicateRedundantCount} 个可清理冗余文件` : '查看演员范围去重'"
            :class="actorDuplicateGroups.length > 0
              ? 'btn-warning btn-soft'
              : 'btn-ghost bg-base-100/50 border-base-content/8 text-base-content/60 border'"
            @click="duplicateDialogOpen = true"
          >
            <Icon :name="I.COPY" class="text-xs" />
            <span class="truncate">
              {{ actorDuplicateGroups.length > 0
                ? `去重 (${actorDuplicateGroups.length})`
                : '演员去重' }}
            </span>
          </button>
          <button
            type="button"
            class="btn btn-xs btn-ghost bg-base-100/50 border-base-content/8 text-base-content/75 hover:text-primary gap-1.5 rounded-xl border font-medium"
            @click="mergeDialogOpen = true"
          >
            <Icon :name="I.PEOPLE" class="text-xs" />
            <span class="truncate">合并演员</span>
          </button>
        </div>

        <!-- 本库统计 2 格卡片 -->
        <div class="bg-base-100/45 border-base-content/6 divide-base-content/8 grid grid-cols-2 divide-x rounded-2xl border py-2.5 text-center">
          <div class="flex flex-col gap-0.5 px-1">
            <span class="text-base-content text-sm font-semibold tabular-nums">
              {{ actorStat?.count ?? actorEntries.length }}
            </span>
            <span class="text-base-content/50 text-[10px]">本库作品</span>
          </div>
          <div class="flex flex-col gap-0.5 px-1">
            <span class="text-base-content text-sm font-semibold tabular-nums">
              {{ format.fileSize(actorStat?.totalSize ?? totalSizeFallback) }}
            </span>
            <span class="text-base-content/50 text-[10px]">总容量</span>
          </div>
        </div>

        <!-- 常合作演员：点击即按「本人 × 对方」做合作搜索 -->
        <div
          v-if="coStars.length > 0"
          class="bg-base-100/40 border-base-content/6 flex flex-col gap-1.5 rounded-2xl border px-3 py-2"
        >
          <span class="text-base-content/55 text-[11px] font-medium">常合作演员</span>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="item in coStars"
              :key="item.name"
              type="button"
              class="bg-base-content/8 hover:bg-primary/15 hover:text-primary rounded-full px-2 py-0.5 text-[11px] transition-colors"
              :title="`查看「${displayName}」与「${item.name}」的 ${item.count} 部合作作品`"
              @click="searchTogether([displayName, item.name])"
            >
              {{ item.name }}
              <span class="text-base-content/45 tabular-nums">{{ item.count }}</span>
            </button>
          </div>
        </div>

        <!-- 全库作品反查状态栏 -->
        <div
          v-if="worksLoading || worksEntry || worksError"
          class="bg-base-100/40 border-base-content/6 flex flex-col gap-1.5 rounded-2xl border px-3 py-2 text-[11px]"
        >
          <div v-if="worksLoading" class="text-base-content/75 flex items-center gap-2">
            <Icon :name="I.LOADING" class="text-primary size-3.5 shrink-0 animate-spin" />
            <span class="min-w-0 flex-1 leading-snug">{{ worksProgressText }}</span>
          </div>
          <div v-else-if="worksEntry" class="flex items-center justify-between gap-2">
            <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              <span class="text-base-content/70 truncate">
                已反查 {{ worksEntry.avNumbers.length }} 部（{{ worksEntry.fetchedPages }} 页）
              </span>
              <span
                v-if="unscrapedCount > 0"
                class="bg-primary/15 text-primary shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
              >
                含 {{ unscrapedCount }} 部未刮削
              </span>
            </div>
            <div class="flex shrink-0 items-center gap-1">
              <button
                v-if="canLoadMoreWorks"
                type="button"
                class="btn btn-ghost btn-xs text-primary h-6 min-h-0 rounded-lg px-1.5 text-[10px]"
                @click="syncActorWorks({ loadMore: true })"
              >
                加载更多
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-xs text-base-content/55 hover:text-base-content size-6 min-h-0 rounded-lg p-0"
                title="重新反查作品列表"
                aria-label="重新反查作品列表"
                @click="syncActorWorks({ forceRefresh: true })"
              >
                <Icon :name="I.RESTART" class="size-3" />
              </button>
            </div>
          </div>
          <div v-else-if="worksError" class="flex items-center justify-between gap-2">
            <span class="text-warning/90 min-w-0 flex-1 truncate" :title="worksError">
              {{ worksError }}
            </span>
            <button
              type="button"
              class="btn btn-ghost btn-xs text-primary h-6 min-h-0 shrink-0 rounded-lg px-1.5 text-[10px]"
              @click="syncActorWorks({ forceRefresh: true })"
            >
              重试
            </button>
          </div>
        </div>

        <!-- 个人资料详情 -->
        <div class="flex flex-col gap-2">
          <div v-if="loading && infoRows.length === 0" class="flex flex-col gap-2 py-1">
            <div v-for="n in 4" :key="n" class="skeleton h-4 w-full rounded-lg opacity-50" />
          </div>

          <dl v-else-if="infoRows.length > 0" class="flex flex-col gap-1.5 text-xs">
            <div
              v-for="row in infoRows"
              :key="row.label"
              class="flex items-start justify-between gap-3 py-0.5"
            >
              <dt class="text-base-content/50 shrink-0">
                {{ row.label }}
              </dt>
              <dd class="text-base-content/90 text-right leading-relaxed font-medium">
                {{ row.value }}
              </dd>
            </div>
          </dl>

          <div
            v-else
            class="text-base-content/50 bg-base-100/35 flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
          >
            <span>暂未获取到在线个人资料</span>
            <button
              type="button"
              class="text-primary hover:underline"
              @click="loadProfile(true)"
            >
              重试
            </button>
          </div>
        </div>

        <!-- 网盘标签（点击全量筛选该标签） -->
        <div v-if="actorDriveLabels.length > 0" class="flex flex-col gap-2">
          <span class="text-base-content/50 text-[11px] font-medium">网盘标签</span>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="tag in actorDriveLabels"
              :key="tag.id"
              type="button"
              class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] transition-colors"
              :class="store.filter.driveLabel === tag.id
                ? 'bg-primary text-primary-content font-medium'
                : 'bg-base-content/8 text-base-content/75 hover:bg-primary/20 hover:text-primary'"
              @click="store.selectDriveLabelGlobal(tag.id)"
            >
              <span
                class="size-2 shrink-0 rounded-full"
                :class="!tag.color || tag.color === LabelColor.Blank ? 'border-current/40 border' : ''"
                :style="tag.color && tag.color !== LabelColor.Blank ? { backgroundColor: tag.color } : undefined"
              />
              <span class="max-w-28 truncate">{{ tag.name }}</span>
              <span class="tabular-nums opacity-65">{{ tag.count }}</span>
            </button>
          </div>
        </div>

        <!-- 常拍题材（点击全量筛选该题材） -->
        <div v-if="topGenres.length > 0" class="flex flex-col gap-2">
          <span class="text-base-content/50 text-[11px] font-medium">常拍题材</span>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="genre in topGenres"
              :key="genre.name"
              type="button"
              class="rounded-full px-2.5 py-0.5 text-[11px] transition-colors"
              :class="store.filter.genre === genre.name
                ? 'bg-primary text-primary-content font-medium'
                : 'bg-base-content/8 text-base-content/75 hover:bg-primary/20 hover:text-primary'"
              @click="store.selectGenreGlobal(genre.name)"
            >
              {{ genre.name }}
              <span class="ml-0.5 tabular-nums opacity-65">{{ genre.count }}</span>
            </button>
          </div>
        </div>

        <!-- 原站主页外链 -->
        <a
          v-if="profile?.profileUrl"
          :href="profile.profileUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="btn btn-ghost btn-xs border-base-content/8 text-base-content/70 hover:text-base-content w-full rounded-full border font-normal"
        >
          {{ profileSourceLabel }}
        </a>
      </div>
    </div>
    <ActorDuplicateDialog
      v-model:open="duplicateDialogOpen"
      :actor-name="displayName"
      :groups="actorDuplicateGroups"
    />
    <ActorMergeDialog
      v-model:open="mergeDialogOpen"
      :initial-actors="actorStat ? [actorStat] : []"
      @merged="handleActorMerged"
    />
    <ActionMenu
      data-actor-alias-menu
      :groups="aliasMenuGroups"
      :open="aliasMenuOpen"
      :position="aliasMenuPosition"
      @update:open="aliasMenuOpen = $event"
    />
  </aside>
</template>

<script setup lang="ts">
import type { ActionMenuGroup, ActionMenuItem } from '@115master/ui'
import type { ActorFacetStat, ActorProfile } from '@/utils/mediaIndex'
import type { ActorFetchProgress, ActorWorksCacheEntry } from '@/utils/superSearch'
import { Api } from '@115master/drive115'
import { ActionMenu, Button } from '@115master/ui'
import { format } from '@115master/utils'
import { computed, onUnmounted, shallowRef, watch } from 'vue'
import { useAppDialog } from '@/app/dialog'
import { useToast } from '@/components'
import { I, Icon } from '@/icons'
import { useCoStarSearch } from '@/pages/library/useCoStarSearch'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { useTagStore } from '@/store/tagList'
import { actionIcon } from '@/utils/action'
import { normalizeActressName } from '@/utils/actressNameMatcher'
import { fetchActorProfile, normalizeActorMergeKey } from '@/utils/mediaIndex'
import { fetchActorWorks, HARD_MAX_PAGES, normalizeActorKey } from '@/utils/superSearch'
import { analyzeActorDuplicateGroups } from './actorDuplicate'
import ActorDuplicateDialog from './ActorDuplicateDialog.vue'
import ActorMergeDialog from './ActorMergeDialog.vue'
import { resolveDriveLabelName } from './tagRail'

const props = defineProps<{
  actorName: string
}>()

const { LabelColor } = Api.TagApi.Req

const store = useMediaLibraryStore()
const { searchTogether } = useCoStarSearch()
const tagStore = useTagStore()
const dialog = useAppDialog()
const toast = useToast()
const profile = shallowRef<ActorProfile | null>(null)
const profileSourceLabel = computed(() => {
  switch (profile.value?.source) {
    case 'avbase':
      return '查看 AVBASE 演员主页'
    case 'minnano-av':
      return '查看 MINNANO-AV 演员主页'
    case 'xslist':
      return '查看 XSList 演员主页'
    case 'javdb':
      return '查看 JavDB 演员主页'
    case 'wikipedia':
      return '查看 Wikipedia 演员词条'
    default:
      return '查看 JavBus 演员主页'
  }
})
const loading = shallowRef(false)
const avatarFailed = shallowRef(false)
const worksLoading = shallowRef(false)
const worksEntry = shallowRef<ActorWorksCacheEntry | null>(null)
const worksProgress = shallowRef<ActorFetchProgress | null>(null)
const worksError = shallowRef('')

let activeController: AbortController | null = null
let worksController: AbortController | null = null

const normalizedName = computed(() => normalizeActressName(props.actorName) || props.actorName.trim().toLowerCase())

const actorStat = computed(() =>
  store.libraryIndex.actorStats.find(stat =>
    stat.name === props.actorName
    || stat.key === normalizedName.value
    || stat.aliases.includes(props.actorName),
  ),
)

const displayName = computed(() => actorStat.value?.name || profile.value?.name || props.actorName)
const actorKey = computed(() => actorStat.value?.key ?? normalizedName.value)
const isFavorite = computed(() => store.isActorFavorite(actorKey.value))
const isHidden = computed(() => store.isActorHidden(actorKey.value))
const actorNote = computed(() => store.getActorNote(actorKey.value))
const noteDraft = shallowRef('')
const duplicateDialogOpen = shallowRef(false)
const mergeDialogOpen = shallowRef(false)
const addingAlias = shallowRef(false)
const aliasDraft = shallowRef('')
const aliasMenuOpen = shallowRef(false)
const aliasMenuPosition = shallowRef({ x: 0, y: 0 })
const aliasMenuTarget = shallowRef<{ name: string, removable: boolean } | null>(null)

watch(actorKey, () => {
  addingAlias.value = false
  aliasDraft.value = ''
  aliasMenuOpen.value = false
  duplicateDialogOpen.value = false
  mergeDialogOpen.value = false
})

watch([actorKey, actorNote], () => {
  noteDraft.value = actorNote.value
}, { immediate: true })

function saveNoteIfChanged() {
  const next = noteDraft.value.trim()
  if (next === actorNote.value.trim())
    return
  store.setActorNote(actorKey.value, noteDraft.value)
  toast.success(next ? '已保存演员备注' : '已清除演员备注')
}

function commitNoteOnEnter(event: KeyboardEvent) {
  saveNoteIfChanged()
  ;(event.target as HTMLInputElement | null)?.blur()
}

function handleToggleFavorite() {
  const favorited = store.toggleFavoriteActor(actorKey.value)
  toast.success(favorited ? `已收藏「${displayName.value}」` : `已取消收藏「${displayName.value}」`)
}

function handleToggleHidden() {
  if (store.isActorHidden(actorKey.value)) {
    store.unhideActor(actorKey.value)
    toast.success(`已取消隐藏「${displayName.value}」`)
    return
  }
  store.hideActor(actorKey.value)
  toast.success(`已隐藏「${displayName.value}」，可在演员页「隐藏」标签查看`)
}

const actorEntries = computed(() => {
  const keys = store.libraryIndex.byActor.get(displayName.value)
  if (!keys)
    return []
  return Array.from(keys)
    .map(key => store.libraryIndex.entryMap.get(key))
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
})

/** 同本人合作次数最多的其他演员（本库内统计，前 8 位；排除本人及全部曾用名） */
const coStars = computed(() => {
  const selfKeys = new Set<string>()
  const addSelfName = (raw?: string) => {
    const trimmed = raw?.trim()
    if (!trimmed)
      return
    const rawKey = normalizeActressName(trimmed) || trimmed.toLowerCase()
    const mergeKey = normalizeActorMergeKey(trimmed)
    if (rawKey)
      selfKeys.add(rawKey)
    if (mergeKey)
      selfKeys.add(mergeKey)
  }

  addSelfName(actorKey.value)
  addSelfName(normalizedName.value)
  addSelfName(displayName.value)
  addSelfName(props.actorName)
  for (const alias of actorStat.value?.aliases ?? [])
    addSelfName(alias)
  for (const alias of profile.value?.aliases ?? [])
    addSelfName(alias)

  for (const candidate of [actorStat.value?.key, displayName.value, props.actorName]) {
    if (!candidate)
      continue
    const group = store.getActorMergeGroup(candidate)
    if (!group)
      continue
    selfKeys.add(group.id)
    addSelfName(group.canonical)
    for (const alias of group.aliases)
      addSelfName(alias)
  }

  const counts = new Map<string, { name: string, count: number }>()
  for (const entry of actorEntries.value) {
    const seenInEntry = new Set<string>()
    for (const actor of entry.meta?.actors ?? []) {
      const rawKey = normalizeActressName(actor.name) || actor.name.trim().toLowerCase()
      const mergeKey = normalizeActorMergeKey(actor.name)
      if (!rawKey && !mergeKey)
        continue
      const group = store.getActorMergeGroup(actor.name)
      if (
        (rawKey && selfKeys.has(rawKey))
        || (mergeKey && selfKeys.has(mergeKey))
        || (group && selfKeys.has(group.id))
      ) {
        continue
      }

      const resolvedKey = group?.id || rawKey || mergeKey
      const resolvedName = group?.canonical || actor.name
      if (!resolvedKey || seenInEntry.has(resolvedKey) || store.isActorHidden(resolvedKey))
        continue
      seenInEntry.add(resolvedKey)

      const hit = counts.get(resolvedKey)
      if (hit)
        hit.count += 1
      else
        counts.set(resolvedKey, { name: resolvedName, count: 1 })
    }
  }
  return Array.from(counts.values())
    .filter(item => item.count >= 2)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
    .slice(0, 8)
})

const unscrapedCount = computed(() =>
  actorEntries.value.filter(entry => entry.meta === null).length,
)

const canLoadMoreWorks = computed(() =>
  Boolean(worksEntry.value?.hasMore && worksEntry.value.fetchedPages < HARD_MAX_PAGES),
)

const worksProgressText = computed(() => {
  const progress = worksProgress.value
  if (!progress)
    return '正在反查网盘未刮削作品…'
  if (progress.stage === 'searching')
    return `正在搜索「${displayName.value}」作品列表…`
  const sourceText = progress.source === 'javbus' ? 'JavBus' : 'JavDB'
  return `正在从 ${sourceText} 反查第 ${progress.page}/${progress.maxPages} 页（已收集 ${progress.collected} 部）…`
})

const actorDuplicateGroups = computed(() =>
  analyzeActorDuplicateGroups(actorEntries.value, store.videos, store.markerDocs),
)

const actorDuplicateRedundantCount = computed(() =>
  actorDuplicateGroups.value
    .filter(group => !group.suspectedMultiPart)
    .reduce((sum, group) => sum + Math.max(0, group.files.length - 1), 0),
)

const totalSizeFallback = computed(() =>
  actorEntries.value.reduce((sum, entry) => sum + entry.totalSize, 0),
)

const actorDriveLabels = computed(() => {
  const map = new Map<string, { id: string, name: string, color?: string, count: number }>()
  for (const entry of actorEntries.value) {
    const seenInEntry = new Set<string>()
    for (const label of entry.driveLabels) {
      if (seenInEntry.has(label.id))
        continue
      seenInEntry.add(label.id)

      const existing = map.get(label.id)
      if (existing) {
        existing.count += 1
        continue
      }

      const driveTag = tagStore.tags.find(tag => tag.id === label.id)
      map.set(label.id, {
        id: label.id,
        name: resolveDriveLabelName(label.id, tagStore.tags, store.libraryIndex.driveLabels),
        color: driveTag?.color || label.color,
        count: 1,
      })
    }
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
})

const activeYearRange = computed(() => {
  const years = actorEntries.value
    .map(entry => entry.meta?.year)
    .filter((year): year is number => typeof year === 'number' && year > 1900)
  if (years.length === 0)
    return ''
  const min = Math.min(...years)
  const max = Math.max(...years)
  return min === max ? `${min}` : `${min} – ${max}`
})

const topGenres = computed(() => {
  const counts = new Map<string, number>()
  actorEntries.value.forEach((entry) => {
    entry.meta?.genres.forEach((genre) => {
      counts.set(genre, (counts.get(genre) ?? 0) + 1)
    })
  })
  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
    .slice(0, 8)
})

const customMergeGroup = computed(() =>
  store.getActorMergeGroup(actorStat.value?.key || displayName.value),
)

const displayAliases = computed(() => {
  const manualAliases = customMergeGroup.value?.aliases ?? []
  const manualKeySet = new Set(manualAliases.map(item => normalizeActorMergeKey(item)))
  const autoMerged = new Set<string>([
    ...(actorStat.value?.aliases ?? []),
    ...(profile.value?.aliases ?? []),
  ])
  autoMerged.delete(displayName.value)
  const extraAuto = Array.from(autoMerged)
    .filter(item => !manualKeySet.has(normalizeActorMergeKey(item)))
    .slice(0, 6)
  return [...manualAliases, ...extraAuto]
})

const displayAliasEntries = computed(() => {
  const manualKeySet = new Set(
    (customMergeGroup.value?.aliases ?? []).map(item => normalizeActorMergeKey(item)),
  )
  const currentKey = actorKey.value
  const stats = store.libraryIndex.actorStats

  return displayAliases.value.map((name) => {
    const removable = manualKeySet.has(normalizeActorMergeKey(name))
    let mergeableActor: ActorFacetStat | undefined
    if (!removable) {
      const aliasKey = normalizeActorMergeKey(name)
      mergeableActor = stats.find(stat =>
        stat.key !== currentKey
        && (
          stat.key === aliasKey
          || stat.name === name
          || normalizeActorMergeKey(stat.name) === aliasKey
          || stat.aliases.some(item => normalizeActorMergeKey(item) === aliasKey)
        ),
      )
    }
    return {
      name,
      removable,
      mergeableActor,
    }
  })
})

const avatarSrc = computed(() =>
  store.customAvatarUrls[actorStat.value?.key ?? normalizedName.value]
  || store.actorAvatars[displayName.value]
  || profile.value?.avatarUrl
  || actorStat.value?.avatarUrl
  || '',
)

function startAddAlias() {
  aliasDraft.value = ''
  addingAlias.value = true
}

function cancelAddAlias() {
  addingAlias.value = false
  aliasDraft.value = ''
}

function commitAliasOnBlurOrEsc() {
  if (!addingAlias.value)
    return
  if (aliasDraft.value.trim()) {
    saveManualAliases()
    return
  }
  cancelAddAlias()
}

function saveManualAliases() {
  const list = aliasDraft.value
    .split(/[,，、\n]/)
    .map(item => item.trim())
    .filter(Boolean)
  if (list.length === 0) {
    cancelAddAlias()
    return
  }
  const merged = store.mergeActors(displayName.value, list)
  cancelAddAlias()
  if (merged) {
    toast.success(`已为「${displayName.value}」添加曾用名，正在自动补查资料与作品…`)
    void loadProfile(!profile.value || !avatarSrc.value)
    void syncActorWorks({ extraAliases: list })
  }
}

async function handleMergeSuggestedActor(target: ActorFacetStat) {
  const confirmed = await dialog.confirm({
    title: '合并曾用名演员',
    content: `本库中存在独立演员「${target.name}」（${target.count} 部作品），确定将其合并到「${displayName.value}」名下吗？`,
    confirmText: '确认合并',
    cancelText: '取消',
  })
  if (!confirmed)
    return
  store.mergeActors(displayName.value, [target.name, ...target.aliases])
  toast.success(`已将「${target.name}」合并到「${displayName.value}」`)
}

async function handleUnmergeAlias(aliasName: string) {
  const group = customMergeGroup.value
  if (!group)
    return
  const confirmed = await dialog.confirm({
    title: '拆出曾用名',
    content: `确定将「${aliasName}」从「${displayName.value}」的曾用名中拆出为独立演员吗？`,
    confirmText: '确认拆出',
    cancelText: '取消',
  })
  if (!confirmed)
    return
  store.unmergeActorAlias(group.id, aliasName)
  toast.success(`已将「${aliasName}」拆出为独立演员`)
}

function handleSetAliasAsPrimary(aliasName: string) {
  const targetKey = normalizeActorMergeKey(aliasName)
  if (!targetKey)
    return
  const aliasPool = Array.from(new Set([
    displayName.value,
    ...(customMergeGroup.value?.aliases ?? []),
    ...(actorStat.value?.aliases ?? []),
  ]))
    .map(item => item.trim())
    .filter(item => item && normalizeActorMergeKey(item) !== targetKey)

  const merged = store.mergeActors(aliasName, aliasPool)
  const nextActorName = merged?.canonical ?? aliasName.trim()
  if (nextActorName && store.filter.actor !== nextActorName)
    store.selectActor(nextActorName)
  toast.success(`已将「${nextActorName || aliasName}」设为默认名`)
}

function openAliasMenu(event: MouseEvent, item: { name: string, removable: boolean }) {
  aliasMenuTarget.value = item
  aliasMenuPosition.value = { x: event.clientX, y: event.clientY }
  aliasMenuOpen.value = true
}

const aliasMenuGroups = computed<ActionMenuGroup[]>(() => {
  const target = aliasMenuTarget.value
  if (!target)
    return []

  const items: ActionMenuItem[] = [
    {
      id: 'set-primary',
      label: '设为默认名',
      leading: actionIcon(I.STAR),
      onSelect: () => {
        handleSetAliasAsPrimary(target.name)
      },
    },
  ]

  if (target.removable) {
    items.push({
      id: 'delete',
      label: '删除',
      tone: 'destructive',
      leading: actionIcon(I.DELETE),
      onSelect: () => {
        void handleUnmergeAlias(target.name)
      },
    })
  }

  return [items]
})

function handleActorMerged(canonicalName: string) {
  if (canonicalName && store.filter.actor !== canonicalName)
    store.selectActor(canonicalName)
}

const knownProfileUrl = computed(() => {
  for (const entry of actorEntries.value) {
    const matched = entry.meta?.actors.find(actor =>
      normalizeActressName(actor.name) === normalizedName.value && actor.url && /javbus\.com\/star\//i.test(actor.url),
    )
    if (matched?.url)
      return matched.url
  }
  return undefined
})

const infoRows = computed(() => {
  const data = profile.value
  if (!data)
    return []

  const rows: Array<{ label: string, value: string }> = []
  if (data.birthday) {
    rows.push({
      label: '生日',
      value: data.age ? `${data.birthday}（${data.age}）` : data.birthday,
    })
  }
  else if (data.age) {
    rows.push({ label: '年龄', value: data.age })
  }

  if (data.height || data.cup) {
    rows.push({
      label: '身高 / 罩杯',
      value: [data.height, data.cup].filter(Boolean).join(' · '),
    })
  }

  const measurements = [
    data.bust ? `B ${data.bust}` : '',
    data.waist ? `W ${data.waist}` : '',
    data.hips ? `H ${data.hips}` : '',
  ].filter(Boolean)
  if (measurements.length > 0)
    rows.push({ label: '三围', value: measurements.join(' / ') })

  if (data.birthplace)
    rows.push({ label: '出生地', value: data.birthplace })
  if (data.hobby)
    rows.push({ label: '爱好', value: data.hobby })

  return rows
})

async function loadProfile(forceRefresh = false) {
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  loading.value = true
  if (forceRefresh)
    avatarFailed.value = false

  try {
    const profileAliases = Array.from(new Set([
      ...(actorStat.value?.aliases ?? []),
      ...(customMergeGroup.value?.aliases ?? []),
    ]))
    const fetched = await fetchActorProfile(displayName.value, {
      aliases: profileAliases,
      profileUrl: knownProfileUrl.value,
      forceRefresh,
      signal: controller.signal,
    })
    if (controller.signal.aborted)
      return
    profile.value = fetched
    if (fetched?.avatarUrl) {
      store.setActorAvatarFallback(displayName.value, fetched.avatarUrl)
      if (actorKey.value)
        store.setActorAvatarFallback(actorKey.value, fetched.avatarUrl)
    }
  }
  finally {
    if (activeController === controller)
      loading.value = false
  }
}

function upsertActorWorksIfNeeded(entry: ActorWorksCacheEntry, fromCache: boolean) {
  const targetKey = normalizeActorKey(entry.actorKey || entry.name)
  const alreadySynced = store.actorWorks.some(item =>
    normalizeActorKey(item.actorKey || item.name) === targetKey
    && item.avNumbers.length >= entry.avNumbers.length
    && item.cachedAt >= entry.cachedAt,
  )
  if (!alreadySynced || !fromCache)
    store.upsertActorWorks(entry)
}

async function syncActorWorks(options: { forceRefresh?: boolean, loadMore?: boolean, extraAliases?: string[] } = {}) {
  const targetName = displayName.value.trim()
  if (!targetName)
    return

  worksController?.abort()
  const controller = new AbortController()
  worksController = controller
  worksLoading.value = true
  worksError.value = ''
  worksProgress.value = null

  try {
    const isLoadMore = Boolean(options.loadMore && worksEntry.value)
    const onProgress = (progress: ActorFetchProgress) => {
      if (!controller.signal.aborted)
        worksProgress.value = progress
    }

    if (isLoadMore) {
      const result = await fetchActorWorks(targetName, {
        existingEntry: worksEntry.value,
        signal: controller.signal,
        onProgress,
      })
      if (!result || controller.signal.aborted)
        return
      worksEntry.value = result.entry
      upsertActorWorksIfNeeded(result.entry, result.fromCache)
      return
    }

    let primaryResult: { entry: ActorWorksCacheEntry, fromCache: boolean } | null = null
    let lastError: unknown = null

    try {
      primaryResult = await fetchActorWorks(targetName, {
        forceRefresh: options.forceRefresh,
        profileUrl: knownProfileUrl.value,
        signal: controller.signal,
        onProgress,
      })
      if (primaryResult && !controller.signal.aborted)
        upsertActorWorksIfNeeded(primaryResult.entry, primaryResult.fromCache)
    }
    catch (error) {
      if (controller.signal.aborted)
        return
      lastError = error
      const message = error instanceof Error ? error.message : String(error ?? '')
      if (/限流|冷却|防爬|AbortError/i.test(message))
        throw error
    }

    const aliasCandidates = Array.from(
      new Set([
        ...(actorStat.value?.aliases ?? []),
        ...(customMergeGroup.value?.aliases ?? []),
        ...(options.extraAliases ?? []),
      ]),
    )
      .filter(alias => alias && alias !== targetName)
      .slice(0, 3)

    for (const alias of aliasCandidates) {
      if (controller.signal.aborted)
        return
      try {
        const aliasResult = await fetchActorWorks(alias, {
          forceRefresh: false,
          signal: controller.signal,
          onProgress,
        })
        if (controller.signal.aborted)
          return
        upsertActorWorksIfNeeded(aliasResult.entry, aliasResult.fromCache)
        if (!primaryResult)
          primaryResult = aliasResult
      }
      catch (error) {
        if (controller.signal.aborted)
          return
        lastError = error
        const message = error instanceof Error ? error.message : String(error ?? '')
        if (/限流|冷却|防爬|AbortError/i.test(message)) {
          if (!primaryResult)
            throw error
          break
        }
      }
    }

    if (!primaryResult) {
      if (lastError)
        throw lastError
      return
    }
    if (controller.signal.aborted)
      return

    worksEntry.value = primaryResult.entry
  }
  catch (error) {
    if (controller.signal.aborted)
      return
    worksError.value = error instanceof Error ? error.message : '作品反查失败'
  }
  finally {
    if (worksController === controller) {
      worksLoading.value = false
      worksProgress.value = null
    }
  }
}

function closeActorRail() {
  store.selectActor(undefined)
}

function openAvatarPicker() {
  store.openAvatarPicker({
    key: actorStat.value?.key ?? normalizedName.value,
    name: displayName.value,
    aliases: displayAliases.value,
    avatarUrl: profile.value?.avatarUrl || actorStat.value?.avatarUrl,
  })
}

watch(
  () => props.actorName,
  () => {
    profile.value = null
    avatarFailed.value = false
    worksEntry.value = null
    worksError.value = ''
    worksProgress.value = null
    if (displayName.value)
      store.ensureActorAvatarsMatched([displayName.value])
    void loadProfile(false)
    void syncActorWorks()
  },
  { immediate: true },
)

onUnmounted(() => {
  activeController?.abort()
  activeController = null
  worksController?.abort()
  worksController = null
})
</script>

<style scoped>
.actor-profile-scroll {
  scrollbar-width: none;
  -ms-overflow-style: none;
}

.actor-profile-scroll::-webkit-scrollbar {
  display: none;
}
</style>
