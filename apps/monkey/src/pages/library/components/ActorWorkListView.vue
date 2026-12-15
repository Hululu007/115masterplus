<template>
  <div class="flex w-full flex-col gap-3 pb-16">
    <!-- 顶部目录归集区（可筛选、可作为拖拽合并目标） -->
    <section
      v-if="entries.length > 0"
      data-actor-folder-dropzones
      class="flex flex-col gap-2.5 rounded-2xl border border-white/[0.08] bg-[#18181B]/90 p-3.5"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-xs font-semibold text-[#F4F4F5]">
            目录分布（{{ directorySummaries.length }} 个目录）
          </span>
          <span class="text-[11px] text-[#71717A]">
            将下方作品拖放到任意目录即可直接移动合并（支持先勾选多部后批量拖放）
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <Button
            v-if="selectedMediaKeys.size > 0"
            size="xs"
            color="primary"
            variant="soft"
            class="rounded-full"
            @click="moveSelectedEntries"
          >
            <Icon :name="I.MOVE" class="text-xs" />
            <span>移到其他目录… ({{ selectedMediaKeys.size }})</span>
          </Button>
          <Button
            v-if="selectedMediaKeys.size > 0"
            size="xs"
            variant="ghost"
            class="rounded-full text-[#A1A1AA]"
            @click="selectedMediaKeys = new Set()"
          >
            清空勾选
          </Button>
          <Button
            v-if="visibleEntries.length > 0"
            size="xs"
            variant="ghost"
            class="rounded-full text-[#A1A1AA]"
            @click="toggleSelectAllVisible"
          >
            {{ allVisibleSelected ? '取消全选' : `全选 (${visibleEntries.length})` }}
          </Button>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-all"
          :class="!activeFolderCid
            ? 'border-primary/50 bg-primary/15 text-primary font-medium'
            : 'border-white/10 bg-white/[0.04] text-[#D4D4D8] hover:border-white/20 hover:bg-white/[0.08]'"
          @click="activeFolderCid = null"
        >
          <span>全部目录</span>
          <span class="text-[11px] opacity-75 tabular-nums">{{ entries.length }}</span>
        </button>

        <button
          v-for="dir in directorySummaries"
          :key="dir.cid"
          type="button"
          data-actor-folder-dropzone
          :data-cid="dir.cid"
          :title="`${folderPaths.getTooltip(dir.cid)}（点击筛选，或将作品拖放到此处移入该目录）`"
          class="inline-flex max-w-64 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-all"
          :class="[
            dragOverTargetCid === dir.cid
              ? 'border-primary bg-primary/20 text-primary ring-primary/35 scale-[1.03] ring-2'
              : draggingMediaKeys.length > 0
                ? 'border-primary/40 border-dashed bg-white/[0.05] text-[#F4F4F5] hover:border-primary/70'
                : activeFolderCid === dir.cid
                  ? 'border-primary/50 bg-primary/15 text-primary font-medium'
                  : 'border-white/10 bg-white/[0.04] text-[#D4D4D8] hover:border-white/20 hover:bg-white/[0.08]',
          ]"
          @click="activeFolderCid = activeFolderCid === dir.cid ? null : dir.cid"
          @dragover.prevent="handleZoneDragOver(dir.cid)"
          @dragleave="handleZoneDragLeave(dir.cid)"
          @drop.prevent="handleDropToCid(dir.cid)"
        >
          <Icon :name="I.FOLDER_OPEN" class="shrink-0 text-xs opacity-80" />
          <span class="min-w-0 truncate">{{ folderPaths.getLabel(dir.cid) }}</span>
          <span class="shrink-0 rounded-full bg-black/30 px-1.5 py-0.2 text-[10px] tabular-nums opacity-85">
            {{ dir.count }}
          </span>
        </button>
      </div>
    </section>

    <!-- 空状态 -->
    <div
      v-if="visibleEntries.length === 0"
      class="flex min-h-[35vh] flex-col items-center justify-center gap-2 rounded-2xl border border-white/[0.06] bg-[#18181B]/60 p-8"
    >
      <Empty description="当前目录下暂无该演员作品" size="md" />
      <Button
        v-if="activeFolderCid"
        size="xs"
        variant="soft"
        class="rounded-full"
        @click="activeFolderCid = null"
      >
        查看全部目录作品
      </Button>
    </div>

    <!-- 作品列表 -->
    <div v-else class="flex flex-col gap-1.5">
      <div
        v-for="entry in visibleEntries"
        :key="entry.mediaKey"
        data-actor-work-row
        :data-media-key="entry.mediaKey"
        draggable="true"
        class="group/row flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3 py-2 text-xs transition-all select-none"
        :class="[
          dragOverRowKey === entry.mediaKey
            ? 'border-primary bg-primary/12 ring-primary/30 ring-1'
            : selectedMediaKeys.has(entry.mediaKey)
              ? 'border-primary/45 bg-primary/[0.08]'
              : 'border-white/[0.06] bg-[#18181B] hover:bg-[#27272A]',
          draggingMediaKeys.includes(entry.mediaKey) && 'opacity-55',
        ]"
        @dragstart="handleRowDragStart($event, entry)"
        @dragend="handleDragEnd"
        @dragover.prevent="handleRowDragOver(entry)"
        @dragleave="handleRowDragLeave(entry)"
        @drop.prevent="handleRowDrop(entry)"
      >
        <div class="flex min-w-0 flex-1 items-center gap-2.5">
          <input
            type="checkbox"
            class="checkbox checkbox-xs shrink-0"
            :checked="selectedMediaKeys.has(entry.mediaKey)"
            :aria-label="`选择 ${getEntryTitle(entry)}`"
            @click.stop="toggleEntrySelection(entry.mediaKey)"
          >

          <span
            class="cursor-grab text-[#52525B] transition-colors group-hover/row:text-[#A1A1AA] active:cursor-grabbing"
            title="按住拖动到目标目录或其它行"
          >
            <Icon :name="I.MENU" class="size-3.5" />
          </span>

          <button
            v-if="entry.meta?.coverUrl"
            type="button"
            class="relative h-9 w-14 shrink-0 cursor-pointer overflow-hidden rounded-md border border-white/10 bg-black/50"
            title="打开作品详情"
            @click="openEntryDetail(entry.mediaKey)"
          >
            <img
              :src="entry.meta.coverUrl"
              :alt="getEntryTitle(entry)"
              loading="lazy"
              referrerpolicy="no-referrer"
              class="size-full object-cover"
            >
          </button>

          <div class="flex min-w-0 flex-1 flex-col gap-0.5">
            <div class="flex min-w-0 items-center gap-1.5">
              <span
                v-if="entry.externalId"
                class="shrink-0 rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide text-[#E4E4E7]"
              >
                {{ entry.externalId }}
              </span>
              <button
                type="button"
                class="min-w-0 cursor-pointer truncate text-left text-[13px] font-medium text-[#F4F4F5] hover:underline"
                :title="getEntryTitle(entry)"
                @click="openEntryDetail(entry.mediaKey)"
              >
                {{ getEntryTitle(entry) }}
              </button>
              <span
                v-if="entry.files.length > 1"
                class="shrink-0 rounded-full border border-white/10 bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-[#A1A1AA] tabular-nums"
              >
                {{ entry.files.length }} 文件
              </span>
            </div>

            <div class="flex flex-wrap items-center gap-2.5 text-[11px] text-[#71717A] tabular-nums">
              <span>{{ format.fileSize(entry.totalSize) }}</span>
              <span v-if="entry.meta?.year">{{ entry.meta.year }}</span>
              <span v-if="entry.files[0]?.duration && entry.files[0].duration > 0">
                {{ formatTime(entry.files[0].duration) }}
              </span>
              <span v-if="entry.files.length === 1 && entry.files[0]?.name" class="max-w-72 truncate opacity-75">
                {{ entry.files[0].name }}
              </span>
            </div>
          </div>
        </div>

        <div class="flex shrink-0 items-center gap-1.5">
          <span
            v-if="dragOverRowKey === entry.mediaKey"
            class="border-primary/40 bg-primary/15 text-primary rounded-full border px-2 py-0.5 text-[10px] font-medium"
          >
            松开移入此目录
          </span>

          <div class="pointer-events-none flex items-center gap-1 opacity-0 transition-opacity group-hover/row:pointer-events-auto group-hover/row:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100">
            <Button
              v-if="entry.files[0]?.pickCode"
              size="xs"
              variant="ghost"
              class="rounded-full"
              title="播放影片"
              @click="playEntry(entry)"
            >
              <Icon :name="I.PLAY" class="text-xs" />
              <span>播放</span>
            </Button>
            <Button
              size="xs"
              variant="ghost"
              class="rounded-full"
              title="选择目标目录移动"
              @click="moveSingleEntry(entry)"
            >
              <Icon :name="I.MOVE" class="text-xs" />
              <span>移动</span>
            </Button>
            <Button
              size="xs"
              variant="ghost"
              class="rounded-full"
              title="查看作品详情页"
              @click="openEntryDetail(entry.mediaKey)"
            >
              <Icon :name="I.TOAST_INFO" class="text-xs" />
              <span>详情</span>
            </Button>
          </div>

          <a
            :href="buildNativeFolderUrl(getEntryPrimaryCid(entry), nativeFolderTarget)"
            target="_blank"
            rel="noreferrer"
            class="inline-flex max-w-52 items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-[#D4D4D8] transition-colors hover:border-white/25 hover:bg-white/[0.09] hover:text-white sm:max-w-64"
            :title="folderPaths.getTooltip(getEntryPrimaryCid(entry))"
            @click.stop
          >
            <Icon :name="I.FOLDER_OPEN" class="shrink-0 text-xs opacity-80" />
            <span class="min-w-0 truncate">{{ folderPaths.getLabel(getEntryPrimaryCid(entry)) }}</span>
            <span
              v-if="getEntryDistinctCids(entry).length > 1"
              class="shrink-0 text-[10px] opacity-70"
            >
              +{{ getEntryDistinctCids(entry).length - 1 }}
            </span>
          </a>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { LibraryEntry } from '@/utils/mediaIndex'
import { Button, Empty } from '@115master/ui'
import { format } from '@115master/utils'
import { computed, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useToast } from '@/components'
import { formatTime } from '@/components/XPlayer/utils/time'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { useFolderPathLabels } from '@/utils/driveFolderPath'
import { buildNativeFolderUrl, useUserSetting } from '@/utils/userSettings'
import { useLibraryFileActions } from '../useLibraryFileActions'

const store = useMediaLibraryStore()
const router = useRouter()
const toast = useToast()
const folderPaths = useFolderPathLabels()
const fileActions = useLibraryFileActions()
const nativeFolderTarget = useUserSetting('nativeFolderTarget')

const entries = computed(() => store.filteredEntries)
const activeFolderCid = shallowRef<string | null>(null)
const selectedMediaKeys = ref<Set<string>>(new Set())

const draggingMediaKeys = shallowRef<string[]>([])
const dragOverTargetCid = shallowRef<string | null>(null)
const dragOverRowKey = shallowRef<string | null>(null)

function getEntryTitle(entry: LibraryEntry): string {
  return entry.meta?.title || entry.externalId || entry.files[0]?.name || entry.mediaKey
}

function getEntryPrimaryCid(entry: LibraryEntry): string {
  return entry.files[0]?.cid || '0'
}

function getEntryDistinctCids(entry: LibraryEntry): string[] {
  const seen = new Set<string>()
  for (const file of entry.files) {
    const cid = file.cid?.trim()
    if (cid)
      seen.add(cid)
  }
  return seen.size > 0 ? Array.from(seen) : ['0']
}

watch(
  entries,
  (list) => {
    const cids = new Set<string>()
    for (const entry of list) {
      for (const file of entry.files) {
        if (file.cid)
          cids.add(file.cid)
      }
    }
    if (cids.size > 0)
      folderPaths.prefetch(cids)

    if (activeFolderCid.value && !list.some(entry => getEntryDistinctCids(entry).includes(activeFolderCid.value!))) {
      activeFolderCid.value = null
    }
  },
  { immediate: true },
)

watch(
  () => store.filter.actor,
  () => {
    activeFolderCid.value = null
    selectedMediaKeys.value = new Set()
    handleDragEnd()
  },
)

const directorySummaries = computed(() => {
  const counts = new Map<string, number>()
  for (const entry of entries.value) {
    for (const cid of getEntryDistinctCids(entry)) {
      counts.set(cid, (counts.get(cid) ?? 0) + 1)
    }
  }
  return Array.from(counts.entries())
    .map(([cid, count]) => ({ cid, count }))
    .sort((a, b) => {
      if (b.count !== a.count)
        return b.count - a.count
      return folderPaths.getLabel(a.cid).localeCompare(folderPaths.getLabel(b.cid), 'zh-Hans-CN')
    })
})

const visibleEntries = computed(() => {
  const targetCid = activeFolderCid.value
  if (!targetCid)
    return entries.value
  return entries.value.filter(entry => getEntryDistinctCids(entry).includes(targetCid))
})

const selectedEntries = computed(() =>
  entries.value.filter(entry => selectedMediaKeys.value.has(entry.mediaKey)),
)

const allVisibleSelected = computed(() =>
  visibleEntries.value.length > 0
  && visibleEntries.value.every(entry => selectedMediaKeys.value.has(entry.mediaKey)),
)

function toggleEntrySelection(mediaKey: string) {
  const next = new Set(selectedMediaKeys.value)
  if (next.has(mediaKey))
    next.delete(mediaKey)
  else
    next.add(mediaKey)
  selectedMediaKeys.value = next
}

function toggleSelectAllVisible() {
  if (allVisibleSelected.value) {
    const next = new Set(selectedMediaKeys.value)
    for (const entry of visibleEntries.value)
      next.delete(entry.mediaKey)
    selectedMediaKeys.value = next
    return
  }
  const next = new Set(selectedMediaKeys.value)
  for (const entry of visibleEntries.value)
    next.add(entry.mediaKey)
  selectedMediaKeys.value = next
}

function openEntryDetail(mediaKey: string) {
  void router.push({ name: 'library-detail', params: { mediaKey } })
}

function playEntry(entry: LibraryEntry) {
  const pickCode = entry.files[0]?.pickCode
  if (pickCode)
    store.openPlayerOverlay(pickCode)
}

function moveSingleEntry(entry: LibraryEntry) {
  void fileActions.moveEntries([entry])
}

function moveSelectedEntries() {
  if (selectedEntries.value.length === 0)
    return
  void fileActions.moveEntries(selectedEntries.value)
}

function handleRowDragStart(event: DragEvent, entry: LibraryEntry) {
  const keys = selectedMediaKeys.value.has(entry.mediaKey) && selectedMediaKeys.value.size > 1
    ? Array.from(selectedMediaKeys.value)
    : [entry.mediaKey]
  draggingMediaKeys.value = keys
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', JSON.stringify(keys))
  }
}

function handleDragEnd() {
  draggingMediaKeys.value = []
  dragOverTargetCid.value = null
  dragOverRowKey.value = null
}

function handleZoneDragOver(cid: string) {
  if (draggingMediaKeys.value.length === 0)
    return
  dragOverTargetCid.value = cid
  dragOverRowKey.value = null
}

function handleZoneDragLeave(cid: string) {
  if (dragOverTargetCid.value === cid)
    dragOverTargetCid.value = null
}

function canDropOnRow(entry: LibraryEntry): boolean {
  if (draggingMediaKeys.value.length === 0)
    return false
  if (draggingMediaKeys.value.includes(entry.mediaKey))
    return false
  const targetCid = getEntryPrimaryCid(entry)
  const keySet = new Set(draggingMediaKeys.value)
  return entries.value.some(item => keySet.has(item.mediaKey) && item.files.some(file => file.cid !== targetCid))
}

function handleRowDragOver(entry: LibraryEntry) {
  if (!canDropOnRow(entry))
    return
  dragOverRowKey.value = entry.mediaKey
  dragOverTargetCid.value = getEntryPrimaryCid(entry)
}

function handleRowDragLeave(entry: LibraryEntry) {
  if (dragOverRowKey.value === entry.mediaKey)
    dragOverRowKey.value = null
}

function handleRowDrop(entry: LibraryEntry) {
  if (!canDropOnRow(entry)) {
    handleDragEnd()
    return
  }
  handleDropToCid(getEntryPrimaryCid(entry))
}

function handleDropToCid(targetCid: string) {
  const keySet = new Set(draggingMediaKeys.value)
  handleDragEnd()
  if (keySet.size === 0 || !targetCid)
    return

  const dragged = entries.value.filter(entry => keySet.has(entry.mediaKey))
  const movable = dragged.filter(entry => entry.files.some(file => file.cid !== targetCid))
  if (movable.length === 0) {
    toast.info('所选作品已在该目录中，无需移动')
    return
  }

  const targetLabel = folderPaths.getLabel(targetCid)
  void fileActions.moveEntriesToCid(movable, targetCid, targetLabel)

  const nextSelected = new Set(selectedMediaKeys.value)
  for (const entry of movable)
    nextSelected.delete(entry.mediaKey)
  selectedMediaKeys.value = nextSelected
}
</script>
