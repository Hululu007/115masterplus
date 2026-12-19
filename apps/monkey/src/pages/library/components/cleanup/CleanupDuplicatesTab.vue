<template>
  <section class="flex flex-col gap-4">
    <!-- 统计卡片 -->
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <div class="rounded-xl border border-white/[0.06] bg-[#18181B] px-4 py-3">
        <div class="text-xs text-[#71717A]">
          检出重复组
        </div>
        <div class="mt-1 text-xl font-bold text-[#F4F4F5] tabular-nums">
          {{ duplicateGroups.length }} 组
        </div>
      </div>
      <div class="rounded-xl border border-white/[0.06] bg-[#18181B] px-4 py-3">
        <div class="text-xs text-[#71717A]">
          冗余文件数（非分段）
        </div>
        <div class="mt-1 text-xl font-bold text-[#F4F4F5] tabular-nums">
          {{ totalRedundantCount }} 个
        </div>
      </div>
      <div class="rounded-xl border border-white/[0.06] bg-[#18181B] px-4 py-3">
        <div class="text-xs text-[#71717A]">
          预计可释放空间
        </div>
        <div class="mt-1 text-xl font-bold text-[#B6F508] tabular-nums">
          {{ format.fileSize(totalReclaimableSize) }}
        </div>
      </div>
    </div>

    <!-- 筛选与智能选择栏 -->
    <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#18181B] px-4 py-2.5">
      <div class="flex flex-wrap items-center gap-1.5">
        <button
          v-for="chip in dupKindOptions"
          :key="chip.value"
          type="button"
          class="rounded-full px-3 py-1 text-xs transition-colors"
          :class="dupFilterKind === chip.value
            ? 'bg-white/[0.12] font-medium text-[#F4F4F5]'
            : 'text-[#A1A1AA] hover:bg-white/[0.06] hover:text-[#F4F4F5]'"
          @click="dupFilterKind = chip.value"
        >
          {{ chip.label }} ({{ chip.count }})
        </button>
        <label class="ml-2 flex cursor-pointer items-center gap-1.5 text-xs text-[#A1A1AA]">
          <input
            v-model="hideMultiPartGroups"
            type="checkbox"
            class="checkbox checkbox-xs"
          >
          <span>隐藏疑似分段 (CD1/CD2)</span>
        </label>
        <label
          class="ml-2 flex cursor-pointer items-center gap-1.5 text-xs text-[#A1A1AA]"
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
        <span
          v-if="lastAnalyzedLabel"
          class="text-base-content/45 text-[11px] tabular-nums"
          title="本地索引变动时会在浏览器空闲时后台自动重算"
        >
          {{ lastAnalyzedLabel }}
        </span>
        <select
          v-model="dupSortBy"
          aria-label="重复影片排序方式"
          class="select select-xs select-bordered bg-base-100/70 w-auto rounded-full"
        >
          <option value="reclaimable_desc">
            可释放空间 (大→小)
          </option>
          <option value="size_desc">
            总大小 (大→小)
          </option>
          <option value="size_asc">
            总大小 (小→大)
          </option>
          <option value="duration_desc">
            时长 (长→短)
          </option>
          <option value="duration_asc">
            时长 (短→长)
          </option>
          <option value="count_desc">
            文件数 (多→少)
          </option>
        </select>
        <Button
          v-if="manualMultiPartItems.length > 0"
          size="xs"
          :variant="showManualMultiPartPanel ? 'soft' : 'ghost'"
          color="info"
          class="rounded-full"
          @click="showManualMultiPartPanel = !showManualMultiPartPanel"
        >
          已指定多集 ({{ manualMultiPartItems.length }})
        </Button>
        <Button
          size="xs"
          variant="ghost"
          class="gap-1 rounded-full"
          :disabled="store.duplicateAnalyzing"
          @click="handleManualReanalyze"
        >
          <Icon :name="I.RESTART" class="text-xs" :class="store.duplicateAnalyzing && 'animate-spin'" />
          <span>{{ store.duplicateAnalyzing ? '检测中...' : '重新检测' }}</span>
        </Button>
        <Button
          size="xs"
          variant="soft"
          color="primary"
          class="rounded-full"
          :disabled="renderedDuplicateGroups.length === 0"
          title="仅勾选当前页展示的重复组冗余文件，防止误删其他页文件"
          @click="smartSelectRedundant"
        >
          智能勾选本页冗余
        </Button>
        <Button
          v-if="selectedDupFids.size > 0"
          size="xs"
          variant="ghost"
          class="rounded-full"
          @click="clearDupSelection"
        >
          清空勾选
        </Button>
      </div>
    </div>

    <!-- 首次后台分析中状态 -->
    <div
      v-if="showManualMultiPartPanel && manualMultiPartItems.length > 0"
      data-cleanup-manual-multipart-panel
      class="flex flex-col gap-2 rounded-xl border border-sky-400/20 bg-sky-500/[0.06] px-4 py-3"
    >
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-semibold text-sky-200">
          已指定为多集视频（{{ manualMultiPartItems.length }} 组，已跳过重复检测）
        </span>
        <button
          type="button"
          class="text-xs text-[#A1A1AA] hover:text-[#F4F4F5]"
          @click="showManualMultiPartPanel = false"
        >
          收起
        </button>
      </div>
      <div class="flex flex-col gap-1.5">
        <div
          v-for="item in manualMultiPartItems"
          :key="item.key"
          class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#121215]/70 px-3 py-2 text-xs"
        >
          <div class="min-w-0 flex-1">
            <span class="font-medium text-[#F4F4F5]">{{ item.title }}</span>
            <span class="ml-2 text-[#71717A] tabular-nums">{{ item.fids.length }} 个文件</span>
          </div>
          <div class="flex shrink-0 items-center gap-1.5">
            <Button
              size="xs"
              variant="soft"
              color="warning"
              class="rounded-full text-xs"
              @click="handleRevertMultiPartToDuplicate(item)"
            >
              改为疑似重复
            </Button>
            <Button
              v-if="item.mediaKey"
              size="xs"
              variant="ghost"
              class="rounded-full text-xs text-[#A1A1AA] hover:text-[#F4F4F5]"
              @click="emit('openDetail', item.mediaKey)"
            >
              <span>查看详情</span>
              <Icon :name="I.RIGHT" class="text-xs" />
            </Button>
          </div>
        </div>
      </div>
    </div>

    <div
      v-if="store.duplicateAnalyzing && duplicateGroups.length === 0"
      class="text-base-content/60 flex min-h-[35vh] flex-col items-center justify-center gap-2.5 text-xs"
    >
      <Icon :name="I.LOADING" class="text-primary animate-spin text-2xl" />
      <span>正在分片分析本地索引，页面保持响应...</span>
    </div>

    <!-- 空状态 -->
    <div
      v-else-if="visibleDuplicateGroups.length === 0"
      class="flex min-h-[40vh] flex-col items-center justify-center gap-3"
    >
      <Empty
        :description="duplicateGroups.length === 0 ? '未在本地视频索引中发现重复影片' : '当前筛选条件下无重复组'"
        size="lg"
      />
    </div>

    <!-- 重复组列表 -->
    <div v-else ref="dupListRef" class="relative flex flex-col gap-3">
      <article
        v-for="group in renderedDuplicateGroups"
        :key="group.id"
        class="flex flex-col gap-2.5 rounded-xl border border-white/[0.06] bg-[#18181B] p-4"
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
              @click="markDupGroupNonJunk(group)"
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

          <div class="flex shrink-0 items-center gap-1.5">
            <Button
              v-if="group.kind !== 'sha1' && !hasUniformSha1(group.files) && group.files.length >= 2"
              size="xs"
              variant="soft"
              color="info"
              class="rounded-full text-xs"
              title="将当前文件列表锁定为多集视频，后续不再识别为疑似重复"
              @click="handleMarkGroupAsMultiPart(group)"
            >
              指定为多集
            </Button>
            <Button
              v-if="group.files.length > 1 && hasGroupMarkers(group)"
              size="xs"
              variant="soft"
              color="secondary"
              class="gap-1 rounded-full text-xs"
              :disabled="syncingGroupIds.has(group.id)"
              title="合并组内所有文件的打点并同步写入全部 115 文件备注"
              @click="handleSyncGroupMarkers(group)"
            >
              <Icon :name="I.MARKER" class="text-xs" />
              <span>{{ syncingGroupIds.has(group.id) ? '同步中...' : '同步打点' }}</span>
            </Button>
            <Button
              v-if="group.mediaKey"
              size="xs"
              variant="ghost"
              class="rounded-full text-xs text-[#A1A1AA] hover:text-[#F4F4F5]"
              @click="emit('openDetail', group.mediaKey)"
            >
              <span>查看详情</span>
              <Icon :name="I.RIGHT" class="text-xs" />
            </Button>
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <div
            v-for="candidate in group.files"
            :key="candidate.fid"
            :data-drag-select-key="candidate.fid"
            class="group/row flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs transition-colors"
            :class="selectedDupFids.has(candidate.fid)
              ? 'border-[#F43F5E]/35 bg-[#F43F5E]/[0.08]'
              : candidate.recommendedKeep
                ? 'border-[#B6F508]/25 bg-[#B6F508]/[0.04]'
                : 'border-white/[0.06] bg-[#121215]/70'"
          >
            <label class="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                class="checkbox checkbox-xs shrink-0"
                :checked="selectedDupFids.has(candidate.fid)"
                @click="handleDupCheckboxClick(candidate.fid, $event)"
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
                  @click="emit('playVideo', candidate.pickCode)"
                >
                  <Icon :name="I.PLAY" class="text-xs" />
                  <span>播放</span>
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  class="rounded-full"
                  title="编辑 115 标签"
                  @click="emit('editTags', { fid: candidate.fid, cid: candidate.cid, pickCode: candidate.pickCode, name: videoByFidMap.get(candidate.fid)?.name ?? candidate.name, size: candidate.size, duration: candidate.duration, mtime: candidate.mtime, sha1: candidate.sha1 })"
                >
                  <Icon :name="I.TAG" class="text-xs" />
                  <span>标签</span>
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  class="rounded-full"
                  title="重命名视频"
                  @click="emit('renameFile', { fid: candidate.fid, cid: candidate.cid, pickCode: candidate.pickCode, name: videoByFidMap.get(candidate.fid)?.name ?? candidate.name, size: candidate.size, duration: candidate.duration, mtime: candidate.mtime, sha1: candidate.sha1 })"
                >
                  <Icon :name="I.RENAME" class="text-xs" />
                  <span>改名</span>
                </Button>
              </div>
              <Button
                size="xs"
                variant="ghost"
                class="max-w-52 rounded-full sm:max-w-64"
                :title="folderPaths.getTooltip(candidate.cid)"
                @click="openNativeFolder(candidate.cid)"
              >
                <Icon :name="I.FOLDER_OPEN" class="shrink-0 text-xs" />
                <span class="min-w-0 truncate">{{ folderPaths.getLabel(candidate.cid) }}</span>
              </Button>
              <Button
                size="xs"
                variant="ghost"
                class="rounded-full text-[#F43F5E] hover:bg-[#F43F5E]/10"
                :disabled="deletingFid === candidate.fid"
                title="直接移入 115 回收站"
                @click="emit('deleteItem', { fid: candidate.fid, cid: candidate.cid, name: videoByFidMap.get(candidate.fid)?.name ?? candidate.name, size: candidate.size })"
              >
                <Icon :name="I.DELETE" class="text-xs" />
                <span>{{ deletingFid === candidate.fid ? '删除中...' : '删除' }}</span>
              </Button>
            </div>
          </div>
        </div>
      </article>

      <div class="ui-glass-panel sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-xs shadow-lg">
        <div class="flex flex-wrap items-center gap-3">
          <span class="text-base-content/60 tabular-nums">
            共 {{ visibleDuplicateGroups.length }} 组 · 当前第 {{ dupPageStart + 1 }}–{{ Math.min(dupPageStart + dupPageSize, visibleDuplicateGroups.length) }} 组
          </span>
          <label class="flex shrink-0 items-center gap-1.5">
            <span class="text-base-content/55 shrink-0 whitespace-nowrap">每页</span>
            <select
              v-model.number="dupPageSize"
              aria-label="重复影片每页显示数量"
              class="select select-xs select-bordered bg-base-100/70 w-auto min-w-16 rounded-full tabular-nums"
            >
              <option v-for="n in PAGE_SIZE_OPTIONS" :key="n" :value="n">
                {{ n }}
              </option>
            </select>
            <span class="text-base-content/55 shrink-0 whitespace-nowrap">组</span>
          </label>
          <Button
            size="xs"
            variant="soft"
            color="primary"
            class="rounded-full"
            :disabled="renderedDuplicateGroups.length === 0"
            title="仅勾选当前页展示的重复组冗余文件，防止误删其他页文件"
            @click="smartSelectRedundant"
          >
            智能勾选本页冗余
          </Button>
          <Button
            v-if="selectedDupFids.size > 0"
            size="xs"
            variant="ghost"
            class="rounded-full"
            @click="clearDupSelection"
          >
            清空勾选
          </Button>
        </div>

        <nav
          v-if="dupTotalPages > 1"
          role="navigation"
          aria-label="分页导航"
          class="flex flex-wrap items-center gap-1"
        >
          <Button
            size="xs"
            variant="ghost"
            class="rounded-full"
            :disabled="dupPage <= 1"
            @click="dupPage = Math.max(1, dupPage - 1)"
          >
            上一页
          </Button>
          <template v-for="(item, idx) in dupPaginationItems" :key="`dup-p-${idx}-${item}`">
            <span v-if="item === 'ellipsis'" class="text-base-content/45 px-1">…</span>
            <button
              v-else
              type="button"
              class="cursor-pointer rounded-full px-2.5 py-1 text-xs tabular-nums transition-colors"
              :class="dupPage === item
                ? 'bg-primary text-primary-content font-medium'
                : 'text-base-content/70 hover:bg-base-content/5 hover:text-base-content'"
              :aria-current="dupPage === item ? 'page' : undefined"
              @click="dupPage = item"
            >
              {{ item }}
            </button>
          </template>
          <Button
            size="xs"
            variant="ghost"
            class="rounded-full"
            :disabled="dupPage >= dupTotalPages"
            @click="dupPage = Math.min(dupTotalPages, dupPage + 1)"
          >
            下一页
          </Button>
        </nav>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { DuplicateKind } from '@/utils/mediaIndex'
import { Button, Empty } from '@115master/ui'
import { format } from '@115master/utils'
import { useStorage } from '@vueuse/core'
import { computed, ref, shallowRef, watch } from 'vue'
import { useAppDialog } from '@/app/dialog'
import { useToast } from '@/components'
import { formatTime } from '@/components/XPlayer/utils/time'
import { useDragMultiSelect } from '@/hooks/useDragMultiSelect'
import { I, Icon } from '@/icons'
import { openNativeFolder } from '@/pages/library/useLibraryFileActions'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { useFolderPathLabels } from '@/utils/driveFolderPath'
import { syncMarkersAcrossFiles } from '@/utils/markers'
import { applyDedupeKeepStrategy, hasUniformSha1, selectSmartRedundantFids } from '@/utils/mediaIndex'
import {
  buildPaginationItems,
  DEFAULT_DUP_PAGE_SIZE,
  normalizePageSize,
  PAGE_SIZE_OPTIONS,
} from './cleanupShared'

const props = defineProps<{
  active: boolean
  deletingFid?: string | null
}>()

const emit = defineEmits<{
  playVideo: [pickCode: string]
  openDetail: [mediaKey: string]
  editTags: [target: { fid: string, cid: string, pickCode: string, name: string, size: number, duration?: number, mtime?: number, sha1?: string }]
  renameFile: [target: { fid: string, cid: string, pickCode: string, name: string, size: number, duration?: number, mtime?: number, sha1?: string }]
  deleteItem: [target: { fid: string, cid: string, name: string, size: number }]
}>()

const store = useMediaLibraryStore()
const dialog = useAppDialog()
const toast = useToast()
const folderPaths = useFolderPathLabels()

const syncingGroupIds = ref(new Set<string>())

function hasGroupMarkers(group: (typeof duplicateGroups.value)[number]): boolean {
  return group.files.some((file) => {
    if (file.markerCount > 0)
      return true
    const doc = store.markerDocs[file.pickCode]
    return (doc?.markers?.filter(m => !m.deleted).length ?? 0) > 0
  })
}

async function handleSyncGroupMarkers(group: (typeof duplicateGroups.value)[number]) {
  if (syncingGroupIds.value.has(group.id) || group.files.length < 2)
    return

  if (group.suspectedMultiPart) {
    const confirmed = await dialog.confirm({
      title: '疑似分段文件确认',
      content: '该重复组可能包含 CD1/CD2 分段视频，合并同步后所有文件将写入相同的打点时间点，确定继续吗？',
      confirmText: '继续同步',
      cancelText: '取消',
    })
    if (!confirmed)
      return
  }

  const next = new Set(syncingGroupIds.value)
  next.add(group.id)
  syncingGroupIds.value = next

  try {
    const res = await syncMarkersAcrossFiles(group.files)
    for (const [pickCode, doc] of Object.entries(res.docs))
      store.applyMarkerDoc(pickCode, doc)

    if (res.mergedCount === 0) {
      toast.info('该重复组所有文件均暂无可同步的打点')
      return
    }
    if (res.failedFiles === 0 && res.truncatedFiles === 0) {
      toast.success(`已合并 ${res.mergedCount} 个打点并同步至 ${res.totalFiles} 个文件备注`)
      return
    }
    toast.warning(
      `已合并 ${res.mergedCount} 个打点（写入 ${res.syncedFiles}，已一致 ${res.skippedFiles}，失败 ${res.failedFiles}，超长跳过 ${res.truncatedFiles}）`,
    )
  }
  finally {
    const after = new Set(syncingGroupIds.value)
    after.delete(group.id)
    syncingGroupIds.value = after
  }
}

const dupFilterKind = ref<'all' | DuplicateKind>('all')
const dupSortBy = ref<'reclaimable_desc' | 'size_desc' | 'size_asc' | 'duration_desc' | 'duration_asc' | 'count_desc'>('reclaimable_desc')
const hideMultiPartGroups = ref(false)
const showManualMultiPartPanel = ref(false)

interface ManualMultiPartListItem {
  key: string
  mediaKey?: string
  title: string
  fids: string[]
}

const videoByFidMap = computed(() => new Map(store.videos.map(video => [video.fid, video])))

const manualMultiPartItems = computed<ManualMultiPartListItem[]>(() => {
  const entriesByKey = new Map(store.entries.map(entry => [entry.mediaKey, entry]))

  return Object.entries(store.manualMultiPartMap).map(([key, fids]) => {
    const entry = entriesByKey.get(key)
    const firstFile = fids.map(fid => videoByFidMap.value.get(fid)).find(Boolean)
    return {
      key,
      mediaKey: entry?.mediaKey,
      title: entry?.meta?.title || entry?.externalId || firstFile?.avNumber || firstFile?.name || key,
      fids,
    }
  })
})

const dupPageSize = useStorage<number>('115Master_cleanup_dup_page_size', DEFAULT_DUP_PAGE_SIZE)
const initialDupPageSize = normalizePageSize(dupPageSize.value, DEFAULT_DUP_PAGE_SIZE)
if (dupPageSize.value !== initialDupPageSize)
  dupPageSize.value = initialDupPageSize
const dupPage = ref(1)
const dupListRef = ref<HTMLElement>()
const selectedDupFids = ref(new Set<string>())
const frozenDupOrder = shallowRef<Map<string, number> | null>(null)

const duplicateGroups = computed(() =>
  applyDedupeKeepStrategy(store.duplicateGroups, {
    preferNewest: store.dedupePreferNewest,
    excludedFids: store.nonJunkFidSet,
    excludedCids: store.effectiveNonJunkCidSet,
    protectedFids: store.dedupeProtectedFids,
    folderDedupePolicyByCid: store.dedupeFolderPolicyByCid,
  }),
)

function handleMarkGroupAsMultiPart(group: (typeof duplicateGroups.value)[number]) {
  const key = group.mediaKey || group.id
  const fids = group.files.map(file => file.fid)
  if (!key || fids.length < 2)
    return
  store.setManualMultiPart(key, fids)
  const nextSelected = new Set(selectedDupFids.value)
  for (const fid of fids)
    nextSelected.delete(fid)
  selectedDupFids.value = nextSelected
  toast.success(`已将「${group.title}」指定为多集视频，后续不再识别为疑似重复`)
}

async function handleRevertMultiPartToDuplicate(item: ManualMultiPartListItem) {
  store.markAsSuspectedDuplicate(item.key)
  toast.info(`已将「${item.title}」改为疑似重复，正在重新检测...`)
  await store.runDuplicateAnalysis(true)
}

const lastAnalyzedLabel = computed(() => {
  if (!store.duplicateAnalyzedAt)
    return ''
  const d = new Date(store.duplicateAnalyzedAt)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `上次检测 ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
})

const dupKindOptions = computed(() => [
  { value: 'all' as const, label: '全部', count: duplicateGroups.value.length },
  { value: 'sha1' as const, label: 'SHA1 完全重复', count: duplicateGroups.value.filter(g => g.kind === 'sha1').length },
  { value: 'avNumber' as const, label: '同番号多版本', count: duplicateGroups.value.filter(g => g.kind === 'avNumber').length },
  { value: 'edition' as const, label: '蓝光/普通版', count: duplicateGroups.value.filter(g => g.kind === 'edition').length },
  { value: 'similar' as const, label: '疑似重复', count: duplicateGroups.value.filter(g => g.kind === 'similar').length },
])

function groupMaxDuration(group: (typeof duplicateGroups.value)[number]): number {
  let max = 0
  for (const file of group.files) {
    if (file.duration > max)
      max = file.duration
  }
  return max
}

function compareDuplicateGroups(
  a: (typeof duplicateGroups.value)[number],
  b: (typeof duplicateGroups.value)[number],
): number {
  switch (dupSortBy.value) {
    case 'size_desc':
      return b.totalSize - a.totalSize || b.reclaimableSize - a.reclaimableSize || a.id.localeCompare(b.id)
    case 'size_asc':
      return a.totalSize - b.totalSize || a.reclaimableSize - b.reclaimableSize || a.id.localeCompare(b.id)
    case 'duration_desc':
      return groupMaxDuration(b) - groupMaxDuration(a) || b.totalSize - a.totalSize || a.id.localeCompare(b.id)
    case 'duration_asc': {
      const da = groupMaxDuration(a)
      const db = groupMaxDuration(b)
      const va = da > 0 ? da : Number.POSITIVE_INFINITY
      const vb = db > 0 ? db : Number.POSITIVE_INFINITY
      return va - vb || a.totalSize - b.totalSize || a.id.localeCompare(b.id)
    }
    case 'count_desc':
      return b.files.length - a.files.length || b.reclaimableSize - a.reclaimableSize || a.id.localeCompare(b.id)
    case 'reclaimable_desc':
    default:
      return b.reclaimableSize - a.reclaimableSize || b.totalSize - a.totalSize || a.id.localeCompare(b.id)
  }
}

const visibleDuplicateGroups = computed(() => {
  const filtered = duplicateGroups.value.filter((group) => {
    if (dupFilterKind.value !== 'all' && group.kind !== dupFilterKind.value)
      return false
    if (hideMultiPartGroups.value && group.suspectedMultiPart)
      return false
    return true
  })

  const orderSnapshot = frozenDupOrder.value
  return [...filtered].sort((a, b) => {
    if (orderSnapshot) {
      const ia = orderSnapshot.get(a.id) ?? Number.POSITIVE_INFINITY
      const ib = orderSnapshot.get(b.id) ?? Number.POSITIVE_INFINITY
      if (ia !== ib)
        return ia - ib
    }
    return compareDuplicateGroups(a, b)
  })
})

const dupTotalPages = computed(() =>
  Math.max(1, Math.ceil(visibleDuplicateGroups.value.length / dupPageSize.value)),
)

const dupPageStart = computed(() =>
  (dupPage.value - 1) * dupPageSize.value,
)

const dupPaginationItems = computed(() =>
  buildPaginationItems(dupPage.value, dupTotalPages.value),
)

const renderedDuplicateGroups = computed(() =>
  visibleDuplicateGroups.value.slice(dupPageStart.value, dupPageStart.value + dupPageSize.value),
)

watch([dupFilterKind, hideMultiPartGroups, dupPageSize, dupSortBy], () => {
  frozenDupOrder.value = null
  dupPage.value = 1
  selectedDupFids.value = new Set()
})

function handleManualReanalyze() {
  frozenDupOrder.value = null
  void store.runDuplicateAnalysis(true)
}

watch(dupTotalPages, (total) => {
  if (dupPage.value > total)
    dupPage.value = total
})

watch(dupPage, () => {
  selectedDupFids.value = new Set()
})

watch(
  [() => props.active, renderedDuplicateGroups],
  ([active, groups]) => {
    if (active)
      folderPaths.prefetch(groups.flatMap(group => group.files.map(file => file.cid)))
  },
  { immediate: true },
)

const totalRedundantCount = computed(() =>
  duplicateGroups.value
    .filter(g => !g.suspectedMultiPart)
    .reduce((sum, g) => sum + Math.max(0, g.files.length - 1), 0),
)

const totalReclaimableSize = computed(() =>
  duplicateGroups.value
    .filter(g => !g.suspectedMultiPart)
    .reduce((sum, g) => sum + g.reclaimableSize, 0),
)

function dupKindLabel(kind: DuplicateKind): string {
  if (kind === 'sha1')
    return 'SHA1 完全重复'
  if (kind === 'avNumber')
    return '同番号多版本'
  if (kind === 'edition')
    return '蓝光/普通版'
  return '疑似重复'
}

const dupDragSelect = useDragMultiSelect({
  container: () => dupListRef.value,
  enabled: () => props.active,
  orderedKeys: () => renderedDuplicateGroups.value.flatMap(group => group.files.map(file => file.fid)),
  getSelectedKeys: () => selectedDupFids.value,
  setSelectedKeys: (next) => {
    selectedDupFids.value = new Set(next)
  },
})

function handleDupCheckboxClick(fid: string, event: MouseEvent) {
  const checked = dupDragSelect.selectItemClick(fid, event)
  const input = event.currentTarget as HTMLInputElement | null
  if (input)
    input.checked = checked
}

function clearDupSelection() {
  selectedDupFids.value = new Set()
  dupDragSelect.resetAnchor()
}

function markDupGroupNonJunk(group: (typeof duplicateGroups.value)[number]) {
  store.markFilesAsNonJunk(group.files.map(file => ({
    fid: file.fid,
    cid: file.cid,
    name: file.name,
  })))
  const next = new Set(selectedDupFids.value)
  for (const file of group.files)
    next.delete(file.fid)
  selectedDupFids.value = next
  toast.success('已将该组文件标记为非垃圾视频，恢复保留最优版本')
}

function smartSelectRedundant() {
  const { fids: next, skippedMultiPart, adJunkGroupCount } = selectSmartRedundantFids(
    renderedDuplicateGroups.value,
    {
      preferNewest: store.dedupePreferNewest,
      excludedFids: store.nonJunkFidSet,
      excludedCids: store.effectiveNonJunkCidSet,
      protectedFids: store.dedupeProtectedFids,
      folderDedupePolicyByCid: store.dedupeFolderPolicyByCid,
    },
  )
  selectedDupFids.value = next
  if (next.size === 0) {
    toast.info('当前页无可安全自动勾选的冗余文件')
    return
  }
  const notes: string[] = []
  if (adJunkGroupCount > 0)
    notes.push(`含 ${adJunkGroupCount} 组垃圾广告已全选`)
  if (skippedMultiPart > 0)
    notes.push(`已跳过 ${skippedMultiPart} 个疑似分段组`)
  toast.success(
    notes.length > 0
      ? `已智能勾选本页 ${next.size} 个冗余文件（${notes.join('，')}）`
      : `已智能勾选本页 ${next.size} 个冗余文件`,
  )
}

const selectedFiles = computed(() => {
  const map = new Map<string, { fid: string, cid: string, name: string, size: number }>()
  for (const group of renderedDuplicateGroups.value) {
    for (const file of group.files) {
      if (selectedDupFids.value.has(file.fid))
        map.set(file.fid, { fid: file.fid, cid: file.cid, name: file.name, size: file.size })
    }
  }
  return Array.from(map.values())
})

function freezeOrder() {
  if (frozenDupOrder.value === null)
    frozenDupOrder.value = new Map(visibleDuplicateGroups.value.map((g, idx) => [g.id, idx]))
}

function pruneDeleted(deletedSet: ReadonlySet<string>) {
  selectedDupFids.value = new Set(
    Array.from(selectedDupFids.value).filter(fid => !deletedSet.has(fid)),
  )
}

defineExpose({
  selectedFiles,
  freezeOrder,
  pruneDeleted,
})
</script>
