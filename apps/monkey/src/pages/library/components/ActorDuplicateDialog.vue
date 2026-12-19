<template>
  <Dialog
    :open="open"
    size="xl"
    data-theme="dark"
    :close-on-backdrop="!deleting"
    :close-on-escape="!deleting"
    @update:open="handleOpenChange"
  >
    <template #title>
      <div class="flex flex-wrap items-center gap-2">
        <span>演员去重 · {{ actorName }}</span>
        <span
          v-if="groups.length > 0"
          class="rounded-full bg-[#B6F508]/15 px-2.5 py-0.5 text-xs font-medium text-[#B6F508] tabular-nums"
        >
          {{ groups.length }} 组 · {{ redundantCount }} 冗余 · 可释放 {{ format.fileSize(reclaimableSize) }}
        </span>
      </div>
    </template>

    <div class="flex flex-col gap-3">
      <!-- 筛选与智能选择栏 -->
      <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#18181B] px-3 py-2">
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            v-for="chip in kindOptions"
            :key="chip.value"
            type="button"
            class="cursor-pointer rounded-full px-2.5 py-1 text-xs transition-colors"
            :class="filterKind === chip.value
              ? 'bg-white/[0.14] font-medium text-[#F4F4F5]'
              : 'text-[#A1A1AA] hover:bg-white/[0.06] hover:text-[#F4F4F5]'"
            @click="filterKind = chip.value"
          >
            {{ chip.label }} ({{ chip.count }})
          </button>
          <label class="ml-1.5 flex cursor-pointer items-center gap-1.5 text-xs text-[#A1A1AA]">
            <input
              v-model="hideMultiPartGroups"
              type="checkbox"
              class="checkbox checkbox-xs"
            >
            <span>隐藏疑似分段 (CD1/CD2)</span>
          </label>
          <label
            class="ml-1.5 flex cursor-pointer items-center gap-1.5 text-xs text-[#A1A1AA]"
            title="默认已按 1–8GB 体积区间 → 入库时间更新优先 → 综合评分（星标/打点/LTX/中字等）保留"
          >
            <input
              v-model="store.dedupePreferNewest"
              type="checkbox"
              class="checkbox checkbox-xs"
            >
            <span>优先保留最新</span>
          </label>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <Button
            size="xs"
            variant="soft"
            color="primary"
            class="rounded-full"
            :disabled="visibleGroups.length === 0 || deleting"
            title="自动勾选非推荐保留的冗余文件（自动跳过疑似分段组）"
            @click="smartSelectRedundant"
          >
            智能勾选冗余
          </Button>
          <Button
            v-if="selectedFids.size > 0"
            size="xs"
            variant="ghost"
            class="rounded-full"
            :disabled="deleting"
            @click="clearSelection"
          >
            清空勾选
          </Button>
        </div>
      </div>

      <!-- 空状态 -->
      <div
        v-if="visibleGroups.length === 0"
        class="flex min-h-[30vh] flex-col items-center justify-center gap-2"
      >
        <Empty
          :description="groups.length === 0 ? '当前演员作品中未发现可去重的重复文件' : '当前筛选条件下无重复组'"
          size="md"
        />
      </div>

      <!-- 重复组列表 -->
      <div v-else ref="actorDupListRef" class="relative flex flex-col gap-3">
        <article
          v-for="group in visibleGroups"
          :key="group.id"
          class="flex flex-col gap-2 rounded-xl border border-white/[0.06] bg-[#18181B] p-3.5"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex min-w-0 flex-wrap items-center gap-2">
              <span class="rounded-md bg-white/[0.07] px-2 py-0.5 text-[11px] text-[#A1A1AA]">
                {{ dupKindLabel(group.kind) }}
              </span>
              <h3 class="truncate text-sm font-semibold text-[#F4F4F5]">
                {{ group.title }}
              </h3>
              <span
                v-if="group.allAdJunk"
                class="rounded-md border border-[#F43F5E]/35 bg-[#F43F5E]/15 px-2 py-0.5 text-[11px] text-[#FDA4AF]"
                title="命中明确垃圾/广告视频关键词，智能勾选将全选删除"
              >
                垃圾广告 · 建议全删
              </span>
              <Button
                v-if="group.allAdJunk"
                size="xs"
                variant="ghost"
                class="rounded-full text-[11px] text-[#B6F508] hover:bg-[#B6F508]/10"
                title="标记为非垃圾视频，今后不再被列为广告全删"
                @click="markGroupAsNonJunk(group)"
              >
                标为非垃圾
              </Button>
              <span
                v-if="group.suspectedMultiPart"
                class="rounded-md border border-[#ECA617]/30 bg-[#ECA617]/10 px-2 py-0.5 text-[11px] text-[#ECA617]"
                title="文件名包含 CD1/CD2/Part 等分段标识，智能勾选已自动跳过"
              >
                疑似分段
              </span>
              <span class="text-xs text-[#71717A] tabular-nums">
                {{ group.files.length }} 个文件 · 可释放 {{ format.fileSize(group.reclaimableSize) }}
              </span>
            </div>

            <Button
              v-if="group.mediaKey"
              size="xs"
              variant="ghost"
              class="shrink-0 rounded-full text-xs text-[#A1A1AA] hover:text-[#F4F4F5]"
              :disabled="deleting"
              @click="openDetail(group.mediaKey)"
            >
              <span>查看详情</span>
              <Icon :name="I.RIGHT" class="text-xs" />
            </Button>
          </div>

          <div class="flex flex-col gap-1.5">
            <div
              v-for="candidate in group.files"
              :key="candidate.fid"
              :data-drag-select-key="candidate.fid"
              class="group/row flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors"
              :class="selectedFids.has(candidate.fid)
                ? 'border-[#F43F5E]/35 bg-[#F43F5E]/[0.08]'
                : candidate.recommendedKeep
                  ? 'border-[#B6F508]/25 bg-[#B6F508]/[0.04]'
                  : 'border-white/[0.06] bg-[#121215]/70'"
            >
              <label class="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  class="checkbox checkbox-xs shrink-0"
                  :disabled="deleting"
                  :checked="selectedFids.has(candidate.fid)"
                  @click="handleCandidateCheckboxClick(candidate.fid, $event)"
                >
                <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div class="flex min-w-0 items-center gap-2">
                    <span class="truncate text-[13px] font-medium text-[#F4F4F5]" :title="videoByFidMap.get(candidate.fid)?.name ?? candidate.name">
                      {{ videoByFidMap.get(candidate.fid)?.name ?? candidate.name }}
                    </span>
                    <span
                      v-if="candidate.recommendedKeep"
                      :title="candidate.keepReasons.join(' · ') || '推荐保留'"
                      class="shrink-0 rounded-md bg-[#B6F508]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#B6F508]"
                    >
                      推荐保留
                    </span>
                    <span
                      v-if="candidate.markerCount > 0"
                      class="shrink-0 rounded-md bg-amber-400/15 px-1.5 py-0.5 text-[10px] text-amber-300 tabular-nums"
                    >
                      {{ candidate.markerCount }} 打点
                    </span>
                  </div>
                  <div class="flex flex-wrap items-center gap-3 text-[11px] text-[#71717A] tabular-nums">
                    <span>{{ format.fileSize(candidate.size) }}</span>
                    <span v-if="candidate.duration > 0">{{ formatTime(candidate.duration) }}</span>
                    <span v-if="candidate.mtime > 0">{{ format.dateTime(candidate.mtime) }}</span>
                    <span v-if="candidate.sha1" class="font-mono opacity-75">{{ candidate.sha1.slice(0, 10) }}</span>
                    <template v-if="videoByFidMap.get(candidate.fid)?.labels?.length">
                      <span
                        v-for="label in videoByFidMap.get(candidate.fid)?.labels"
                        :key="label.id"
                        class="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-[#D4D4D8]"
                      >
                        <span
                          class="size-1.5 shrink-0 rounded-full"
                          :style="{ backgroundColor: label.color || '#A1A1AA' }"
                        />
                        <span>{{ label.name }}</span>
                      </span>
                    </template>
                  </div>
                </div>
              </label>

              <div class="flex shrink-0 items-center gap-1">
                <div class="pointer-events-none flex items-center gap-1 opacity-0 transition-opacity group-hover/row:pointer-events-auto group-hover/row:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100">
                  <Button
                    size="xs"
                    variant="ghost"
                    class="rounded-full"
                    title="播放预览"
                    @click="playCandidate(candidate.pickCode)"
                  >
                    <Icon :name="I.PLAY" class="text-xs" />
                    <span>播放</span>
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    class="rounded-full"
                    :disabled="deleting"
                    title="编辑 115 标签"
                    @click="editCandidateTags(candidate)"
                  >
                    <Icon :name="I.TAG" class="text-xs" />
                    <span>标签</span>
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    class="rounded-full"
                    :disabled="deleting"
                    title="重命名视频"
                    @click="renameCandidateFile(candidate)"
                  >
                    <Icon :name="I.RENAME" class="text-xs" />
                    <span>改名</span>
                  </Button>
                </div>
                <Button
                  size="xs"
                  variant="ghost"
                  class="max-w-44 rounded-full sm:max-w-56"
                  :title="folderPaths.getTooltip(candidate.cid)"
                  @click="openNativeFolder(candidate.cid)"
                >
                  <Icon :name="I.FOLDER_OPEN" class="shrink-0 text-xs" />
                  <span class="min-w-0 truncate">{{ folderPaths.getLabel(candidate.cid) }}</span>
                </Button>
              </div>
            </div>
          </div>
        </article>
      </div>
    </div>

    <template #actions>
      <div class="flex w-full flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-3 text-xs">
          <label class="flex cursor-pointer items-center gap-1.5 text-[#A1A1AA]">
            <input
              v-model="deleteEmptyParent"
              type="checkbox"
              class="checkbox checkbox-xs"
              :disabled="deleting"
            >
            <span>安全清理空/独立父目录</span>
          </label>
          <span v-if="deleting" class="text-primary tabular-nums">
            正在移入回收站：{{ deleteProgress.completedFiles }} / {{ deleteProgress.totalFiles }}
            <template v-if="deleteProgress.deletedFolders > 0">
              · 已清理 {{ deleteProgress.deletedFolders }} 个空目录
            </template>
          </span>
          <span v-else-if="selectedFiles.length > 0" class="text-[#F4F4F5] tabular-nums">
            已选 <strong class="text-[#F43F5E]">{{ selectedFiles.length }}</strong> 个文件（{{ format.fileSize(selectedSize) }}）
          </span>
        </div>

        <div class="flex items-center gap-2">
          <Button
            v-if="deleting"
            size="sm"
            variant="soft"
            color="warning"
            class="rounded-full"
            @click="abortDelete"
          >
            停止
          </Button>
          <Button
            v-else
            size="sm"
            variant="ghost"
            class="rounded-full"
            @click="handleOpenChange(false)"
          >
            关闭
          </Button>
          <Button
            size="sm"
            color="error"
            class="rounded-full"
            :disabled="selectedFiles.length === 0 || deleting"
            @click="executeDelete"
          >
            移入回收站
          </Button>
        </div>
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import type { DuplicateGroup, DuplicateKind, LibraryFileItem, SafeDeleteProgress } from '@/utils/mediaIndex'
import { Button, Dialog, Empty } from '@115master/ui'
import { format } from '@115master/utils'
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAppDialog } from '@/app/dialog'
import { useToast } from '@/components'
import { formatTime } from '@/components/XPlayer/utils/time'
import { useDragMultiSelect } from '@/hooks/useDragMultiSelect'
import { I, Icon } from '@/icons'
import { openNativeFolder, useLibraryFileActions } from '@/pages/library/useLibraryFileActions'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { useFolderPathLabels } from '@/utils/driveFolderPath'
import { applyDedupeKeepStrategy, safeDeleteFiles, selectSmartRedundantFids } from '@/utils/mediaIndex'

const props = defineProps<{
  open: boolean
  actorName: string
  groups: DuplicateGroup[]
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const router = useRouter()
const store = useMediaLibraryStore()
const dialog = useAppDialog()
const toast = useToast()
const folderPaths = useFolderPathLabels()
const fileActions = useLibraryFileActions()
const videoByFidMap = computed(() => new Map(store.videos.map(video => [video.fid, video])))

function resolveCandidateFile(candidate: DuplicateGroup['files'][number]): LibraryFileItem {
  const indexed = videoByFidMap.value.get(candidate.fid)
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
    fid: candidate.fid,
    cid: candidate.cid,
    pickCode: candidate.pickCode,
    sha1: candidate.sha1,
    name: candidate.name,
    size: candidate.size,
    duration: candidate.duration,
    mtime: candidate.mtime,
    starred: candidate.starred,
    labels: candidate.labels,
  }
}

function editCandidateTags(candidate: DuplicateGroup['files'][number]) {
  void fileActions.editTags(resolveCandidateFile(candidate))
}

function renameCandidateFile(candidate: DuplicateGroup['files'][number]) {
  void fileActions.renameFile(resolveCandidateFile(candidate))
}

const actorDupListRef = ref<HTMLElement>()
const filterKind = shallowRef<'all' | DuplicateKind>('all')
const hideMultiPartGroups = shallowRef(false)
const deleteEmptyParent = shallowRef(true)
const selectedFids = shallowRef<Set<string>>(new Set())
const deleting = shallowRef(false)
const reopenAfterPlayer = shallowRef(false)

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

const kindOptions = computed(() => {
  const counts: Record<DuplicateKind, number> = {
    sha1: 0,
    avNumber: 0,
    edition: 0,
    similar: 0,
  }
  for (const group of props.groups)
    counts[group.kind] += 1

  return [
    { value: 'all' as const, label: '全部', count: props.groups.length },
    { value: 'sha1' as const, label: 'SHA1 完全重复', count: counts.sha1 },
    { value: 'avNumber' as const, label: '同番号多版本', count: counts.avNumber },
    { value: 'edition' as const, label: '蓝光/普通版', count: counts.edition },
    { value: 'similar' as const, label: '疑似重复', count: counts.similar },
  ]
})

const effectiveGroups = computed(() =>
  applyDedupeKeepStrategy(props.groups, {
    preferNewest: store.dedupePreferNewest,
    excludedFids: store.nonJunkFidSet,
    excludedCids: store.effectiveNonJunkCidSet,
    protectedFids: store.dedupeProtectedFids,
    folderDedupePolicyByCid: store.dedupeFolderPolicyByCid,
  }),
)

const visibleGroups = computed(() =>
  effectiveGroups.value
    .filter((group) => {
      if (filterKind.value !== 'all' && group.kind !== filterKind.value)
        return false
      if (hideMultiPartGroups.value && group.suspectedMultiPart)
        return false
      return true
    })
    .sort((a, b) => b.reclaimableSize - a.reclaimableSize || b.totalSize - a.totalSize || a.id.localeCompare(b.id)),
)

const redundantCount = computed(() =>
  effectiveGroups.value
    .filter(g => !g.suspectedMultiPart)
    .reduce((sum, g) => sum + Math.max(0, g.files.length - 1), 0),
)

const reclaimableSize = computed(() =>
  effectiveGroups.value
    .filter(g => !g.suspectedMultiPart)
    .reduce((sum, g) => sum + g.reclaimableSize, 0),
)

const selectedFiles = computed(() => {
  const map = new Map<string, { fid: string, cid: string, name: string, size: number }>()
  for (const group of visibleGroups.value) {
    for (const file of group.files) {
      if (selectedFids.value.has(file.fid))
        map.set(file.fid, { fid: file.fid, cid: file.cid, name: file.name, size: file.size })
    }
  }
  return Array.from(map.values())
})

const selectedSize = computed(() =>
  selectedFiles.value.reduce((sum, item) => sum + item.size, 0),
)

watch(() => props.actorName, () => {
  selectedFids.value = new Set()
  filterKind.value = 'all'
  reopenAfterPlayer.value = false
  if (props.open && !deleting.value)
    emit('update:open', false)
})

watch(
  [() => props.open, () => props.groups],
  ([open, groups]) => {
    const validFids = new Set(groups.flatMap(g => g.files.map(f => f.fid)))
    if (selectedFids.value.size > 0) {
      const pruned = Array.from(selectedFids.value).filter(fid => validFids.has(fid))
      if (pruned.length !== selectedFids.value.size)
        selectedFids.value = new Set(pruned)
    }
    if (open && groups.length > 0)
      folderPaths.prefetch(groups.flatMap(g => g.files.map(f => f.cid)))
  },
  { immediate: true },
)

watch(() => store.playerOverlayPickCode, (pickCode) => {
  if (!pickCode && reopenAfterPlayer.value) {
    reopenAfterPlayer.value = false
    emit('update:open', true)
  }
})

function handleOpenChange(value: boolean) {
  if (!value && deleting.value)
    return
  emit('update:open', value)
}

function dupKindLabel(kind: DuplicateKind): string {
  if (kind === 'sha1')
    return 'SHA1 完全重复'
  if (kind === 'avNumber')
    return '同番号多版本'
  if (kind === 'edition')
    return '蓝光/普通版'
  return '疑似重复'
}

const actorDupDragSelect = useDragMultiSelect({
  container: () => actorDupListRef.value,
  enabled: () => props.open && !deleting.value,
  orderedKeys: () => visibleGroups.value.flatMap(group => group.files.map(file => file.fid)),
  getSelectedKeys: () => selectedFids.value,
  setSelectedKeys: (next) => {
    selectedFids.value = new Set(next)
  },
})

function handleCandidateCheckboxClick(fid: string, event: MouseEvent) {
  const checked = actorDupDragSelect.selectItemClick(fid, event)
  const input = event.currentTarget as HTMLInputElement | null
  if (input)
    input.checked = checked
}

function clearSelection() {
  selectedFids.value = new Set()
  actorDupDragSelect.resetAnchor()
}

function markGroupAsNonJunk(group: DuplicateGroup) {
  store.markFilesAsNonJunk(group.files.map(file => ({
    fid: file.fid,
    cid: file.cid,
    name: file.name,
  })))
  const next = new Set(selectedFids.value)
  for (const file of group.files)
    next.delete(file.fid)
  selectedFids.value = next
  toast.success('已将该组文件标记为非垃圾视频，恢复保留最优版本')
}

function smartSelectRedundant() {
  const { fids, skippedMultiPart, adJunkGroupCount } = selectSmartRedundantFids(
    visibleGroups.value,
    {
      preferNewest: store.dedupePreferNewest,
      excludedFids: store.nonJunkFidSet,
      excludedCids: store.effectiveNonJunkCidSet,
      protectedFids: store.dedupeProtectedFids,
      folderDedupePolicyByCid: store.dedupeFolderPolicyByCid,
    },
  )
  selectedFids.value = fids
  if (fids.size === 0) {
    toast.info('当前无可安全自动勾选的冗余文件')
    return
  }
  const notes: string[] = []
  if (adJunkGroupCount > 0)
    notes.push(`含 ${adJunkGroupCount} 组垃圾广告已全选`)
  if (skippedMultiPart > 0)
    notes.push(`已跳过 ${skippedMultiPart} 个疑似分段组`)
  toast.success(
    notes.length > 0
      ? `已智能勾选 ${fids.size} 个冗余文件（${notes.join('，')}）`
      : `已智能勾选 ${fids.size} 个冗余文件`,
  )
}

function playCandidate(pickCode: string) {
  reopenAfterPlayer.value = true
  emit('update:open', false)
  store.openPlayerOverlay(pickCode)
}

function openDetail(mediaKey: string) {
  emit('update:open', false)
  void router.push({ name: 'library-detail', params: { mediaKey } })
}

function abortDelete() {
  deleteController?.abort()
  toast.info('正在停止剩余清理任务...')
}

async function executeDelete() {
  const targets = selectedFiles.value
  if (targets.length === 0 || deleting.value)
    return

  const confirmed = await dialog.confirm({
    title: '确认移入回收站',
    content: deleteEmptyParent.value
      ? `确定将选中的 ${targets.length} 个「${props.actorName}」相关文件（${format.fileSize(selectedSize.value)}）移入 115 回收站，并尝试安全清理空/独立父目录吗？`
      : `确定将选中的 ${targets.length} 个「${props.actorName}」相关文件（${format.fileSize(selectedSize.value)}）移入 115 回收站吗？`,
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
      onBatchDeleted: async (fids) => {
        if (fids.length === 0)
          return
        await store.applyFilesDelete(fids)
        const deletedSet = new Set(fids)
        selectedFids.value = new Set(
          Array.from(selectedFids.value).filter(fid => !deletedSet.has(fid)),
        )
      },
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
    deleting.value = false
    if (deleteController === controller)
      deleteController = null
  }
}
</script>
