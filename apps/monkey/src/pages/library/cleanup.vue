<template>
  <div class="relative min-h-[60vh] w-full px-(--main-content-gutter) pb-36">
    <!-- 顶部模块切换 -->
    <div class="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div
        role="tablist"
        aria-label="去重与清理模块"
        class="bg-base-200/70 border-base-content/8 inline-flex items-center gap-1 rounded-full border p-1"
      >
        <button
          type="button"
          role="tab"
          :aria-selected="activeTab === 'duplicates'"
          class="flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs transition-colors"
          :class="activeTab === 'duplicates'
            ? 'bg-primary text-primary-content font-medium shadow-xs'
            : 'text-base-content/70 hover:text-base-content'"
          @click="activeTab = 'duplicates'"
        >
          <span>重复影片</span>
          <span class="text-[11px] tabular-nums opacity-80">{{ store.duplicateGroups.length }}</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeTab === 'junk'"
          class="flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs transition-colors"
          :class="activeTab === 'junk'
            ? 'bg-primary text-primary-content font-medium shadow-xs'
            : 'text-base-content/70 hover:text-base-content'"
          @click="activeTab = 'junk'"
        >
          <span>垃圾文件清理</span>
          <span v-if="junkBadgeCount !== null" class="text-[11px] tabular-nums opacity-80">
            {{ junkBadgeCount }}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeTab === 'organize'"
          class="flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs transition-colors"
          :class="activeTab === 'organize'
            ? 'bg-primary text-primary-content font-medium shadow-xs'
            : 'text-base-content/70 hover:text-base-content'"
          @click="activeTab = 'organize'"
        >
          <span>文件整理</span>
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-3">
        <p class="text-base-content/55 text-xs">
          所有删除操作均移入 115 回收站，支持勾选「安全联动清理空/独立父目录」
        </p>
        <Button
          variant="soft"
          color="error"
          size="xs"
          class="gap-1.5 rounded-full"
          :disabled="emptyingRecycleBin || deleting"
          title="清空 115 网盘回收站（彻底删除，按账号设置校验安全密码）"
          @click="emptyRecycleBin"
        >
          <Icon
            :name="emptyingRecycleBin ? I.LOADING : I.DELETE_LIGHT"
            size="xs"
            :class="emptyingRecycleBin ? 'animate-spin' : ''"
          />
          <span>{{ emptyingRecycleBin ? '正在清空...' : '清空回收站' }}</span>
        </Button>
      </div>
    </div>

    <CleanupDuplicatesTab
      v-show="activeTab === 'duplicates'"
      ref="dupTabRef"
      :active="activeTab === 'duplicates'"
      :deleting-fid="deletingFid"
      @play-video="playVideo"
      @open-detail="openMediaDetail"
      @edit-tags="handleEditVideoTags"
      @rename-file="handleRenameVideo"
      @delete-item="executeSingleCleanup"
    />

    <CleanupJunkTab
      v-show="activeTab === 'junk'"
      ref="junkTabRef"
      :active="activeTab === 'junk'"
      :deleting-fid="deletingFid"
      @play-video="playVideo"
      @edit-tags="handleEditVideoTags"
      @rename-file="handleRenameVideo"
      @delete-item="executeSingleCleanup"
    />

    <CleanupOrganizeTab
      v-if="activeTab === 'organize'"
      :enable-cinema-library="store.enableCinemaLibrary"
      @navigate-view="goToLibraryView"
    />

    <CleanupBatchActionBar
      v-model:delete-empty-parent="deleteEmptyParent"
      :visible="activeTab !== 'organize' && activeSelectedCount > 0"
      :deleting="deleting"
      :selected-count="activeSelectedCount"
      :selected-size="activeSelectedSize"
      :delete-progress="deleteProgress"
      @abort="abortBatchCleanup"
      @execute="executeBatchCleanup"
    />
  </div>
</template>

<script setup lang="ts">
import type { LibraryFileItem, SafeDeleteProgress } from '@/utils/mediaIndex'
import { Button } from '@115master/ui'
import { format } from '@115master/utils'
import { useEventListener, useTitle } from '@vueuse/core'
import { computed, onActivated, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAppDialog } from '@/app/dialog'
import { useToast } from '@/components'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { safeDeleteFiles } from '@/utils/mediaIndex'
import CleanupBatchActionBar from './components/cleanup/CleanupBatchActionBar.vue'
import CleanupDuplicatesTab from './components/cleanup/CleanupDuplicatesTab.vue'
import CleanupJunkTab from './components/cleanup/CleanupJunkTab.vue'
import CleanupOrganizeTab from './components/cleanup/CleanupOrganizeTab.vue'
import { useEmptyRecycleBin } from './useEmptyRecycleBin'
import { useLibraryFileActions } from './useLibraryFileActions'

defineOptions({ name: 'LibraryCleanup' })

const pageTitle = useTitle('去重与清理 · 影视库 · 115Master Fusion')

onActivated(() => {
  pageTitle.value = '去重与清理 · 影视库 · 115Master Fusion'
})

const route = useRoute()
const router = useRouter()
const store = useMediaLibraryStore()
const dialog = useAppDialog()
const toast = useToast()
const fileActions = useLibraryFileActions()
const { emptyingRecycleBin, emptyRecycleBin } = useEmptyRecycleBin()

const dupTabRef = ref<InstanceType<typeof CleanupDuplicatesTab>>()
const junkTabRef = ref<InstanceType<typeof CleanupJunkTab>>()

const activeTab = ref<'duplicates' | 'junk' | 'organize'>(
  route.query.tab === 'junk'
    ? 'junk'
    : route.query.tab === 'organize'
      ? 'organize'
      : 'duplicates',
)
const deleteEmptyParent = ref(false)
const deleting = shallowRef(false)
const deletingFid = shallowRef<string | null>(null)

interface CleanupDeleteTarget {
  fid: string
  cid: string
  name: string
  size: number
  isFolder?: boolean
  hasArchive?: boolean
}

interface CleanupVideoActionTarget {
  fid: string
  cid: string
  pickCode: string
  name: string
  size: number
  duration?: number
  mtime?: number
  sha1?: string
}

function resolveLibraryFile(target: CleanupVideoActionTarget): LibraryFileItem {
  const indexed = store.videos.find(video => video.fid === target.fid)
  if (indexed) {
    return {
      fid: indexed.fid,
      cid: indexed.cid,
      pickCode: indexed.pickCode,
      sha1: indexed.sha1,
      name: indexed.name,
      size: indexed.size,
      duration: indexed.duration,
      mtime: indexed.mtime,
      starred: indexed.starred,
      labels: indexed.labels,
    }
  }
  return {
    fid: target.fid,
    cid: target.cid,
    pickCode: target.pickCode,
    sha1: target.sha1 ?? '',
    name: target.name,
    size: target.size,
    duration: target.duration ?? 0,
    mtime: target.mtime ?? 0,
  }
}

function handleEditVideoTags(target: CleanupVideoActionTarget) {
  void fileActions.editTags(resolveLibraryFile(target))
}

function handleRenameVideo(target: CleanupVideoActionTarget) {
  void fileActions.renameFile(resolveLibraryFile(target))
}

watch(() => route.query.tab, (tab) => {
  if (tab === 'junk' || tab === 'duplicates' || tab === 'organize')
    activeTab.value = tab
})

watch(activeTab, (tab) => {
  if (route.name !== 'library-cleanup')
    return
  const currentTab = route.query.tab === 'junk' || route.query.tab === 'organize' ? route.query.tab : undefined
  const targetTab = tab === 'junk' || tab === 'organize' ? tab : undefined
  if (currentTab === targetTab)
    return
  const nextQuery = { ...route.query }
  if (targetTab)
    nextQuery.tab = targetTab
  else
    delete nextQuery.tab
  void router.replace({ name: 'library-cleanup', query: nextQuery })
})

onMounted(() => {
  if (store.duplicateStale || store.duplicateAnalyzedAt === 0)
    void store.runDuplicateAnalysis()
})

function goToLibraryView(view: 'all' | 'cinema' | 'starred') {
  void router.push({
    name: 'library',
    query: view === 'all' ? undefined : { view },
  })
}

function playVideo(pickCode: string) {
  store.openPlayerOverlay(pickCode)
}

function openMediaDetail(mediaKey: string) {
  void router.push({ name: 'library-detail', params: { mediaKey } })
}

const junkBadgeCount = computed(() => junkTabRef.value?.badgeCount ?? null)

const activeSelectedFiles = computed(() => {
  if (activeTab.value === 'duplicates')
    return dupTabRef.value?.selectedFiles ?? []
  if (activeTab.value === 'junk')
    return junkTabRef.value?.selectedFiles ?? []
  return []
})

const activeSelectedCount = computed(() => activeSelectedFiles.value.length)
const activeSelectedSize = computed(() =>
  activeSelectedFiles.value.reduce((sum, item) => sum + item.size, 0),
)

const deleteProgress = reactive<SafeDeleteProgress>({
  phase: 'files',
  completedFiles: 0,
  totalFiles: 0,
  deletedFiles: 0,
  failedFiles: 0,
  completedDirs: 0,
  totalDirs: 0,
  checkedFolders: 0,
  totalFolders: 0,
  deletedFolders: 0,
  lastError: undefined,
})
let deleteController: AbortController | null = null

useEventListener(window, 'beforeunload', (event: BeforeUnloadEvent) => {
  if (!deleting.value)
    return
  event.preventDefault()
  event.returnValue = ''
})

function abortBatchCleanup() {
  deleteController?.abort()
  toast.info('正在停止剩余清理任务...')
}

async function applyDeletedBatch(fids: string[]) {
  if (fids.length === 0)
    return
  if (activeTab.value === 'duplicates')
    dupTabRef.value?.freezeOrder()
  await store.applyFilesDelete(fids)
  const deletedSet = new Set(fids)
  dupTabRef.value?.pruneDeleted(deletedSet)
  junkTabRef.value?.pruneDeleted(deletedSet)
}

async function executeSingleCleanup(target: CleanupDeleteTarget) {
  if (deleting.value || deletingFid.value)
    return

  const confirmed = await dialog.confirm({
    title: '确认移入回收站',
    content: target.isFolder
      ? `确定将文件夹「${target.name}」移入 115 回收站吗？`
      : deleteEmptyParent.value
        ? `确定将「${target.name}」（${format.fileSize(target.size)}）移入 115 回收站，并尝试安全清理空/独立父目录吗？`
        : `确定将「${target.name}」（${format.fileSize(target.size)}）移入 115 回收站吗？`,
    confirmText: '移入回收站',
    cancelText: '取消',
  })
  if (!confirmed)
    return

  deletingFid.value = target.fid
  try {
    const res = await safeDeleteFiles([target], {
      deleteEmptyParent: !target.isFolder && deleteEmptyParent.value,
      allIndexedVideos: store.videos,
      onBatchDeleted: applyDeletedBatch,
    })

    if (res.deletedFileIds.length > 0) {
      const parts = [`已将「${target.name}」移入回收站`]
      if (res.deletedFolders.length > 0)
        parts.push(`并清理 ${res.deletedFolders.length} 个空父目录`)
      toast.success(parts.join(''))
      return
    }
    toast.error(res.lastError ? `删除失败：${res.lastError}` : `删除「${target.name}」失败`)
  }
  finally {
    deletingFid.value = null
  }
}

async function executeBatchCleanup() {
  const targets = activeSelectedFiles.value
  if (targets.length === 0 || deleting.value)
    return

  const confirmed = await dialog.confirm({
    title: '确认移入回收站',
    content: deleteEmptyParent.value
      ? `确定将选中的 ${targets.length} 个文件（${format.fileSize(activeSelectedSize.value)}）移入 115 回收站，并尝试安全清理空/独立父目录吗？`
      : `确定将选中的 ${targets.length} 个文件（${format.fileSize(activeSelectedSize.value)}）移入 115 回收站吗？`,
    confirmText: '移入回收站',
    cancelText: '取消',
  })
  if (!confirmed)
    return

  deleteController?.abort()
  const controller = new AbortController()
  deleteController = controller

  Object.assign(deleteProgress, {
    phase: 'files',
    completedFiles: 0,
    totalFiles: targets.length,
    deletedFiles: 0,
    failedFiles: 0,
    completedDirs: 0,
    totalDirs: 0,
    checkedFolders: 0,
    totalFolders: 0,
    deletedFolders: 0,
    lastError: undefined,
  })

  deleting.value = true
  try {
    const res = await safeDeleteFiles(targets, {
      deleteEmptyParent: deleteEmptyParent.value,
      allIndexedVideos: store.videos,
      signal: controller.signal,
      onProgress: (progress) => {
        Object.assign(deleteProgress, progress)
      },
      onBatchDeleted: applyDeletedBatch,
    })

    const parts = [`已将 ${res.deletedFileIds.length} 个文件移入回收站`]
    if (res.deletedFolders.length > 0)
      parts.push(`安全清理 ${res.deletedFolders.length} 个空/独立父目录`)
    if (res.skippedFolders.length > 0)
      parts.push(`保留 ${res.skippedFolders.length} 个非空或受保护父目录`)
    if (res.failedFileIds.length > 0)
      parts.push(`${res.failedFileIds.length} 个删除失败`)
    if (res.aborted)
      parts.push('已停止剩余清理')

    if (res.deletedFileIds.length > 0) {
      toast.success(res.lastError ? `${parts.join('，')}（${res.lastError}）` : parts.join('，'))
    }
    else if (res.aborted) {
      toast.info('已取消批量清理')
    }
    else {
      toast.error(res.lastError ? `清理失败：${res.lastError}` : '清理失败，未成功删除任何文件')
    }
  }
  finally {
    if (deleteController === controller)
      deleteController = null
    deleting.value = false
  }
}
</script>
