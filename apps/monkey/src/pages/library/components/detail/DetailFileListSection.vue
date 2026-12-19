<template>
  <section class="flex flex-col gap-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="text-base-content text-base font-semibold">
          {{ isCollection ? `合集视频列表 (${displayedFiles.length})` : isEpisodeEntry ? `剧集选集 (${displayedFiles.length})` : isManualMultiPartActive ? `多集视频 (${displayedFiles.length})` : `网盘文件版本 (${displayedFiles.length})` }}
        </h2>
        <template v-if="!isCollection && entry.files.length > 1">
          <span
            v-if="hasExactSha1Duplicate"
            class="badge badge-error badge-soft badge-xs rounded-full"
          >
            SHA1 重复
          </span>
          <span
            v-else-if="isEpisodeEntry"
            class="badge badge-info badge-soft badge-xs rounded-full"
          >
            {{ seasonSummaryLabel }}
          </span>
          <template v-else-if="isManualMultiPartActive">
            <span class="badge badge-info badge-soft badge-xs rounded-full">
              已指定多集 ({{ multiPartSplit.confirmed.length }} 集)
            </span>
            <span
              v-if="unconfirmedMultiPartFidSet.size > 0"
              class="badge badge-warning badge-soft badge-xs rounded-full"
            >
              新增 {{ unconfirmedMultiPartFidSet.size }} 个未归入
            </span>
          </template>
          <span
            v-else
            class="badge badge-warning badge-soft badge-xs rounded-full"
          >
            多源版本
          </span>
          <span
            v-if="isDetailMultiPart && !isEpisodeEntry && !isManualMultiPartActive"
            class="badge badge-warning badge-outline badge-xs rounded-full"
          >
            疑似分段 (CD1/CD2)
          </span>
        </template>
      </div>

      <div v-if="isCollection" class="flex items-center gap-2">
        <select
          v-model="collectionSortByModel"
          aria-label="合集视频排序"
          class="select select-xs select-bordered bg-base-200/70 rounded-full text-xs"
        >
          <option value="name">
            按文件名排序
          </option>
          <option value="mtime">
            按最近更新
          </option>
          <option value="size">
            按文件体积
          </option>
          <option value="duration">
            按视频时长
          </option>
        </select>
      </div>
      <div v-else-if="entry.files.length > 1" class="flex items-center gap-1.5">
        <Button
          v-if="!isEpisodeEntry && !isManualMultiPartActive && !hasExactSha1Duplicate"
          size="xs"
          variant="soft"
          color="info"
          class="rounded-full"
          title="将当前文件列表锁定为多集视频，后续不再视为多源重复；新增文件不会自动混入"
          @click="handleMarkAsMultiPart"
        >
          指定为多集
        </Button>
        <Button
          v-if="isManualMultiPartActive || isEpisodeEntry"
          size="xs"
          variant="ghost"
          class="rounded-full"
          title="将该作品改为疑似重复（多源版本），可在去重管理或清理中心处理"
          @click="handleMarkAsSuspectedDuplicate"
        >
          改为疑似重复
        </Button>
        <Button
          v-if="!isEpisodeEntry && !isFullyConfirmedMultiPart && hasAnyMarkers"
          size="xs"
          variant="soft"
          color="secondary"
          class="gap-1 rounded-full"
          :disabled="syncingMarkers"
          title="合并所有版本的打点并同步写入全部 115 文件备注"
          @click="handleSyncMarkersAcrossFiles"
        >
          <Icon :name="I.MARKER" class="text-xs" />
          <span>{{ syncingMarkers ? '同步中...' : '同步打点' }}</span>
        </Button>
        <Button
          v-if="(!isEpisodeEntry && !isFullyConfirmedMultiPart) || hasExactSha1Duplicate"
          size="xs"
          :variant="dedupeMode ? 'soft' : 'ghost'"
          :color="dedupeMode ? 'primary' : 'default'"
          class="rounded-full"
          @click="toggleDetailDedupeMode"
        >
          {{ dedupeMode ? '退出去重' : '去重管理' }}
        </Button>
      </div>
    </div>

    <!-- 多季切换条 -->
    <div
      v-if="isEpisodeEntry && episodeGrouping && episodeGrouping.hasMultipleSeasons"
      class="flex flex-wrap items-center gap-1.5"
    >
      <button
        type="button"
        class="btn btn-xs rounded-full font-normal"
        :class="selectedSeasonKey === 'all' ? 'btn-primary' : 'btn-ghost bg-base-200/50'"
        @click="selectedSeasonKey = 'all'"
      >
        全部季 ({{ displayedFiles.length }})
      </button>
      <button
        v-for="group in episodeGrouping.groups"
        :key="group.key"
        type="button"
        class="btn btn-xs rounded-full font-normal"
        :class="selectedSeasonKey === group.key ? 'btn-primary' : 'btn-ghost bg-base-200/50'"
        @click="selectedSeasonKey = group.key"
      >
        {{ group.label }} ({{ group.items.length }})
      </button>
    </div>

    <div class="flex flex-col gap-2">
      <div
        v-for="row in visibleRows"
        :key="row.file.fid"
        class="border-base-content/8 flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 transition-colors"
        :class="dedupeMode
          ? (deleteFileFids.has(row.file.fid) ? 'bg-error/10 border-error/30' : 'bg-success/8 border-success/30')
          : (row.file.fid === activeFile?.fid
            ? 'bg-primary/8 border-primary/35'
            : 'bg-base-200/40 hover:bg-base-200/70')"
        @click="dedupeMode ? toggleDeleteDetailFile(row.file.fid) : emit('selectFile', row.file)"
      >
        <div class="flex min-w-0 flex-1 items-center gap-3">
          <label
            v-if="dedupeMode"
            class="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs"
            @click.stop
          >
            <input
              type="checkbox"
              class="checkbox checkbox-xs checkbox-error"
              :checked="deleteFileFids.has(row.file.fid)"
              @change="toggleDeleteDetailFile(row.file.fid)"
            >
            <span :class="deleteFileFids.has(row.file.fid) ? 'text-error font-medium' : 'text-success'">
              {{ deleteFileFids.has(row.file.fid) ? '删除' : '保留' }}
            </span>
          </label>

          <div class="flex min-w-0 flex-1 flex-col gap-1">
            <div class="flex flex-wrap items-center gap-2">
              <span
                v-if="displayedFiles.length > 1"
                class="badge badge-xs rounded-full font-mono"
                :class="row.file.fid === activeFile?.fid ? 'badge-primary' : 'badge-ghost'"
              >
                {{ row.label }}
              </span>
              <span
                v-if="getFileUncensoredBadge(row.file.name)"
                :title="getFileUncensoredBadge(row.file.name)!.title"
                class="inline-flex items-center rounded-full px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider"
                :class="getFileUncensoredBadge(row.file.name)!.badgeClass"
              >
                {{ getFileUncensoredBadge(row.file.name)!.shortLabel }}
              </span>
              <span
                v-if="unconfirmedMultiPartFidSet.has(row.file.fid)"
                class="badge badge-warning badge-soft badge-xs rounded-full"
              >
                新增 · 未归入多集
              </span>
              <span
                v-if="dedupeMode && dedupeScoreByFid.get(row.file.fid)?.recommendedKeep"
                class="badge badge-success badge-soft badge-xs rounded-full"
              >
                推荐保留
              </span>
              <span
                v-for="reason in (dedupeMode ? (dedupeScoreByFid.get(row.file.fid)?.keepReasons.slice(0, 2) ?? []) : [])"
                :key="reason"
                class="badge badge-ghost badge-xs rounded-full"
              >
                {{ reason }}
              </span>
              <span class="truncate text-sm font-medium">{{ row.file.name }}</span>
            </div>
            <div class="text-base-content/55 flex flex-wrap items-center gap-3 text-xs">
              <span>{{ format.fileSize(row.file.size) }}</span>
              <span v-if="row.file.duration > 0">{{ formatTime(row.file.duration) }}</span>
              <span v-if="row.file.mtime > 0">{{ format.dateTime(row.file.mtime) }}</span>
              <span
                v-if="getFileMarkerCount(row.file.pickCode) > 0"
                class="text-secondary inline-flex items-center gap-1"
              >
                <Icon :name="I.MARKER" class="text-xs" />
                <span>{{ getFileMarkerCount(row.file.pickCode) }} 个打点</span>
              </span>
            </div>
          </div>
        </div>
        <div class="flex shrink-0 items-center gap-1.5">
          <Button
            v-if="unconfirmedMultiPartFidSet.has(row.file.fid)"
            color="info"
            variant="soft"
            size="sm"
            class="rounded-full px-3 text-xs"
            title="将该新增文件加入已锁定的多集视频列表"
            @click.stop="handleAppendToMultiPart(row.file)"
          >
            加入多集
          </Button>
          <Button
            variant="ghost"
            size="sm"
            class="max-w-52 gap-1 rounded-full px-2.5 text-xs sm:max-w-64"
            :title="folderPaths.getTooltip(row.file.cid)"
            @click.stop="fileActions.openNativeFolder(row.file.cid)"
          >
            <Icon :name="I.FOLDER_OPEN" class="shrink-0 text-sm" />
            <span class="min-w-0 truncate">{{ folderPaths.getLabel(row.file.cid) }}</span>
          </Button>
          <Button
            color="primary"
            variant="soft"
            size="sm"
            class="gap-1 rounded-full px-3 text-xs"
            @click.stop="emit('playAt', row.file.pickCode)"
          >
            <Icon :name="I.PLAY" class="text-sm" />
            <span>播放</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            shape="circle"
            title="文件操作"
            aria-label="文件操作"
            @click.stop="openFileMenu($event, row.file)"
          >
            <Icon :name="I.MORE" class="text-base" />
          </Button>
        </div>
      </div>
    </div>

    <!-- 详情页内嵌去重操作栏 -->
    <div
      v-if="dedupeMode && entry.files.length > 1"
      class="bg-base-200/55 border-base-content/8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs"
    >
      <div class="flex flex-wrap items-center gap-4">
        <label class="text-base-content/80 flex cursor-pointer items-center gap-2">
          <input
            v-model="dedupeDeleteEmptyParent"
            type="checkbox"
            class="checkbox checkbox-xs"
          >
          <span>同时安全删除空/独立父目录（仅在目录无其他作品与子目录时生效）</span>
        </label>
        <label
          class="text-base-content/80 flex cursor-pointer items-center gap-2"
          title="开启后智能推荐优先保留最新入库版本（高于 LTX / 清晰度 / 体积，仅次于星标与打点）"
        >
          <input
            v-model="store.dedupePreferNewest"
            type="checkbox"
            class="checkbox checkbox-xs"
          >
          <span>优先保留最新</span>
        </label>
      </div>

      <div class="flex items-center gap-2">
        <span class="text-base-content/60 tabular-nums">
          已选删除 {{ detailFilesToDelete.length }} 个 · 保留 {{ detailKeepCount }} 个
        </span>
        <Button
          size="sm"
          color="error"
          class="rounded-full"
          :disabled="detailFilesToDelete.length === 0 || dedupeDeleting"
          @click="executeDetailDedupe"
        >
          {{ dedupeDeleting ? '清理中...' : `删除已选的 ${detailFilesToDelete.length} 个版本` }}
        </Button>
      </div>
    </div>

    <ActionMenu
      aria-label="文件操作"
      :groups="fileMenuGroups"
      :open="fileMenuOpen"
      :position="fileMenuPosition"
      @update:open="fileMenuOpen = $event"
    />
  </section>
</template>

<script setup lang="ts">
import type { LibraryEntry, LibraryFileItem } from '@/utils/mediaIndex'
import { ActionMenu, Button } from '@115master/ui'
import { format } from '@115master/utils'
import { computed, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAppDialog } from '@/app/dialog'
import { useToast } from '@/components'
import { formatTime } from '@/components/XPlayer/utils/time'
import { I, Icon } from '@/icons'
import { useLibraryFileActions } from '@/pages/library/useLibraryFileActions'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { actionIcon } from '@/utils/action'
import { enqueueBackgroundDriveTask } from '@/utils/driveBackgroundQueue'
import { useFolderPathLabels } from '@/utils/driveFolderPath'
import { syncMarkersAcrossFiles } from '@/utils/markers'
import {
  detectFileUncensoredKind,
  getUncensoredBadgeMeta,
  hasUniformSha1,
  isSameFolderEpisodeGroup,
  isSuspectedMultiPartGroup,
  safeDeleteFiles,
  scoreEntryFilesForDedupe,
  splitMultiPartFiles,
} from '@/utils/mediaIndex'
import { sortAndGroupEpisodeFiles } from './episodeGrouping'

const props = defineProps<{
  entry: LibraryEntry
  displayedFiles: LibraryFileItem[]
  activeFile?: LibraryFileItem
  isCollection: boolean
  canRemoveFromCollection?: boolean
}>()

const emit = defineEmits<{
  selectFile: [file: LibraryFileItem]
  playAt: [pickCode: string]
  resetActiveFile: []
  removeFromCollection: [file: LibraryFileItem]
}>()

const collectionSortByModel = defineModel<'name' | 'mtime' | 'size' | 'duration'>('collectionSortBy', {
  required: true,
})

const router = useRouter()
const store = useMediaLibraryStore()
const dialog = useAppDialog()
const toast = useToast()
const fileActions = useLibraryFileActions()
const folderPaths = useFolderPathLabels()

const dedupeMode = shallowRef(false)
const deleteFileFids = ref(new Set<string>())
const dedupeDeleteEmptyParent = shallowRef(false)
const dedupeDeleting = shallowRef(false)
const syncingMarkers = shallowRef(false)

function getFileMarkerCount(pickCode: string): number {
  const doc = store.markerDocs[pickCode]
  return doc?.markers?.filter(m => !m.deleted).length ?? 0
}

const hasAnyMarkers = computed(() =>
  props.entry.markerCount > 0
  || props.entry.files.some(file => getFileMarkerCount(file.pickCode) > 0),
)

const dedupeScoredFiles = computed(() => {
  const files = props.entry.files
  if (files.length <= 1)
    return []
  const markerMap = new Map<string, number>()
  for (const f of files) {
    const doc = store.markerDocs[f.pickCode]
    const count = doc?.markers?.filter(m => !m.deleted).length ?? 0
    if (count > 0)
      markerMap.set(f.pickCode, count)
  }
  return scoreEntryFilesForDedupe(files, markerMap, {
    preferNewest: store.dedupePreferNewest,
    protectedFids: store.dedupeProtectedFids,
    folderDedupePolicyByCid: store.dedupeFolderPolicyByCid,
  })
})

const dedupeScoreByFid = computed(() => {
  const map = new Map<string, (typeof dedupeScoredFiles.value)[number]>()
  for (const item of dedupeScoredFiles.value)
    map.set(item.file.fid, item)
  return map
})

const hasExactSha1Duplicate = computed(() => {
  const seen = new Set<string>()
  for (const file of props.entry.files) {
    const sha1 = file.sha1?.trim().toUpperCase()
    if (!sha1)
      continue
    if (seen.has(sha1))
      return true
    seen.add(sha1)
  }
  return false
})

const isAutoEpisodeEntry = computed(() =>
  props.entry.kind === 'tv' || isSameFolderEpisodeGroup(props.entry.files),
)

const isManualNotMultiPart = computed(() =>
  !props.isCollection && store.manualNotMultiPartKeys.includes(props.entry.mediaKey),
)

const isEpisodeEntry = computed(() =>
  isAutoEpisodeEntry.value && !isManualNotMultiPart.value,
)

const confirmedMultiPartFids = computed(() =>
  props.isCollection ? null : (store.manualMultiPartMap[props.entry.mediaKey] ?? null),
)

const multiPartSplit = computed(() =>
  splitMultiPartFiles(props.displayedFiles, confirmedMultiPartFids.value),
)

const isManualMultiPartActive = computed(() =>
  !props.isCollection && !isEpisodeEntry.value && multiPartSplit.value.confirmed.length >= 2,
)

const unconfirmedMultiPartFidSet = computed(() =>
  new Set(isManualMultiPartActive.value ? multiPartSplit.value.unconfirmed.map(f => f.fid) : []),
)

const isFullyConfirmedMultiPart = computed(() =>
  isManualMultiPartActive.value
  && unconfirmedMultiPartFidSet.value.size === 0
  && !hasExactSha1Duplicate.value,
)

function handleMarkAsMultiPart() {
  const fids = props.entry.files.map(file => file.fid)
  if (fids.length < 2)
    return
  store.setManualMultiPart(props.entry.mediaKey, fids)
  dedupeMode.value = false
  deleteFileFids.value = new Set()
  toast.success(`已将当前 ${fids.length} 个视频指定为多集，后续新增文件不会自动混入`)
}

function handleMarkAsSuspectedDuplicate() {
  store.markAsSuspectedDuplicate(props.entry.mediaKey, {
    forceOverrideAuto: isAutoEpisodeEntry.value,
  })
  toast.info('已改为疑似重复，可在「去重管理」或「清理中心 → 重复影片」中处理')
}

function handleAppendToMultiPart(file: LibraryFileItem) {
  store.addFidsToManualMultiPart(props.entry.mediaKey, [file.fid])
  toast.success(`已将「${file.name}」加入多集列表`)
}

const selectedSeasonKey = shallowRef<string>('all')

watch(() => props.entry.mediaKey, () => {
  selectedSeasonKey.value = 'all'
})

const episodeGrouping = computed(() =>
  isEpisodeEntry.value ? sortAndGroupEpisodeFiles(props.displayedFiles) : null,
)

const seasonSummaryLabel = computed(() => {
  const grouping = episodeGrouping.value
  if (!grouping)
    return '剧集分集'
  const seasonCount = grouping.groups.filter(g => g.season !== null).length
  if (seasonCount > 1)
    return `共 ${seasonCount} 季 · ${props.displayedFiles.length} 集`
  return `共 ${props.displayedFiles.length} 集`
})

const visibleRows = computed(() => {
  if (isEpisodeEntry.value && episodeGrouping.value) {
    const grouping = episodeGrouping.value
    if (selectedSeasonKey.value !== 'all') {
      const targetGroup = grouping.groups.find(g => g.key === selectedSeasonKey.value)
      if (targetGroup)
        return targetGroup.items.map(item => ({ file: item.file, label: item.label }))
    }
    return grouping.groups.flatMap(g => g.items.map(item => ({ file: item.file, label: item.label })))
  }
  if (isManualMultiPartActive.value) {
    return [
      ...multiPartSplit.value.confirmed.map((file, index) => ({
        file,
        label: `第 ${index + 1} 集`,
      })),
      ...multiPartSplit.value.unconfirmed.map(file => ({
        file,
        label: '待确认',
      })),
    ]
  }
  return props.displayedFiles.map((file, index) => ({
    file,
    label: props.isCollection ? `#${index + 1}` : `版本 ${index + 1}`,
  }))
})

const isDetailMultiPart = computed(() => {
  const files = props.entry.files
  return files.length > 1
    && !hasUniformSha1(files)
    && isSuspectedMultiPartGroup(files.map(f => f.name))
})

watch(() => store.dedupePreferNewest, () => {
  if (!dedupeMode.value || isDetailMultiPart.value || isEpisodeEntry.value)
    return
  const recommended = dedupeScoredFiles.value.find(item => item.recommendedKeep)?.file ?? props.entry.files[0]
  deleteFileFids.value = new Set(
    props.entry.files.filter(f => f.fid !== recommended?.fid).map(f => f.fid),
  )
})

const detailFilesToDelete = computed(() =>
  props.entry.files.filter(file => deleteFileFids.value.has(file.fid)),
)
const detailKeepCount = computed(() =>
  props.entry.files.length - detailFilesToDelete.value.length,
)

async function handleSyncMarkersAcrossFiles() {
  if (syncingMarkers.value || props.entry.files.length < 2)
    return

  if (isDetailMultiPart.value) {
    const confirmed = await dialog.confirm({
      title: '疑似分段文件确认',
      content: '检测到文件可能为 CD1/CD2 分段视频，合并同步后所有分段将写入相同的打点时间点，确定继续吗？',
      confirmText: '继续同步',
      cancelText: '取消',
    })
    if (!confirmed)
      return
  }

  syncingMarkers.value = true
  try {
    const res = await syncMarkersAcrossFiles(props.entry.files)
    for (const [pickCode, doc] of Object.entries(res.docs))
      store.applyMarkerDoc(pickCode, doc)

    if (res.mergedCount === 0) {
      toast.info('所有版本均暂无可同步的打点')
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
    syncingMarkers.value = false
  }
}

function getFileUncensoredBadge(fileName: string) {
  const allowNativeCode = props.entry.kind !== 'movie' && props.entry.kind !== 'tv'
  const kind = detectFileUncensoredKind(fileName, {
    externalId: props.entry.externalId,
    allowNativeCode,
  })
  return getUncensoredBadgeMeta(kind)
}

function toggleDetailDedupeMode() {
  dedupeMode.value = !dedupeMode.value
  if (!dedupeMode.value)
    return
  const files = props.entry.files
  if (isDetailMultiPart.value || isEpisodeEntry.value) {
    deleteFileFids.value = new Set()
    return
  }
  const recommended = dedupeScoredFiles.value.find(item => item.recommendedKeep)?.file ?? files[0]
  deleteFileFids.value = new Set(
    files.filter(f => f.fid !== recommended?.fid).map(f => f.fid),
  )
}

function toggleDeleteDetailFile(fid: string) {
  const next = new Set(deleteFileFids.value)
  if (next.has(fid))
    next.delete(fid)
  else
    next.add(fid)
  deleteFileFids.value = next
}

async function executeDetailDedupe() {
  const targets = detailFilesToDelete.value
  if (targets.length === 0 || dedupeDeleting.value)
    return

  if (detailKeepCount.value === 0) {
    const warnConfirmed = await dialog.confirm({
      title: '危险操作确认',
      content: '您当前勾选了全部版本，继续操作将删除该作品的全部网盘文件！确定继续吗？',
      confirmText: '仍然删除全部',
      cancelText: '返回调整',
    })
    if (!warnConfirmed)
      return
  }
  else {
    const confirmed = await dialog.confirm({
      title: '确认清理冗余版本',
      content: dedupeDeleteEmptyParent.value
        ? `将移入回收站 ${targets.length} 个已勾选版本，并尝试安全清理空/独立父目录，确定继续吗？`
        : `确定将 ${targets.length} 个已勾选版本移入 115 回收站吗？`,
      confirmText: '移入回收站',
      cancelText: '取消',
    })
    if (!confirmed)
      return
  }

  const snapshotTargets = [...targets]
  const shouldDeleteEmptyParent = dedupeDeleteEmptyParent.value
  const targetMediaKey = props.entry.mediaKey
  dedupeMode.value = false
  toast.info(`正在后台清理 ${snapshotTargets.length} 个冗余版本...`)

  void enqueueBackgroundDriveTask(`详情页去重清理 ${snapshotTargets.length} 个版本`, async () => {
    const res = await safeDeleteFiles(snapshotTargets, {
      deleteEmptyParent: shouldDeleteEmptyParent,
      allIndexedVideos: store.videos,
    })
    if (res.deletedFileIds.length > 0) {
      await store.applyFilesDelete(res.deletedFileIds)
      emit('resetActiveFile')
      if (!store.getEntry(targetMediaKey)) {
        toast.success('已清理全部选中版本，返回影视库')
        void router.push({ name: 'library' })
        return
      }
    }

    const parts = [`已将 ${res.deletedFileIds.length} 个版本移入回收站`]
    if (res.deletedFolders.length > 0)
      parts.push(`安全清理 ${res.deletedFolders.length} 个父目录`)
    if (res.skippedFolders.length > 0)
      parts.push(`保留 ${res.skippedFolders.length} 个非空或受保护父目录`)
    if (res.deletedFileIds.length > 0)
      toast.success(parts.join('，'))
    else
      toast.error('清理失败，未成功删除文件')
  })
}

const fileMenuTarget = shallowRef<LibraryFileItem | undefined>(undefined)
const fileMenuOpen = shallowRef(false)
const fileMenuPosition = shallowRef({ x: 0, y: 0 })

const baseFileMenuGroups = fileActions.buildFileMenuGroups(
  () => fileMenuTarget.value,
  {
    hooks: {
      onDeleted: () => {
        if (!store.getEntry(props.entry.mediaKey))
          void router.push({ name: 'library' })
      },
    },
  },
)

const fileMenuGroups = computed(() => {
  const target = fileMenuTarget.value
  const nonJunkItems = target
    ? [
        {
          id: 'toggle-non-junk-file',
          label: store.isNonJunkFile(target.fid) ? '取消非垃圾视频标记' : '标记为非垃圾视频',
          leading: actionIcon(I.TOAST_SUCCESS),
          onSelect: () => {
            if (store.isNonJunkFile(target.fid)) {
              store.unmarkFilesAsNonJunk([target.fid])
              toast.success('已取消非垃圾视频标记')
            }
            else {
              store.markFilesAsNonJunk([{ fid: target.fid, cid: target.cid, name: target.name }])
              toast.success('已标记为非垃圾视频，后续筛选将不再列为垃圾')
            }
          },
        },
        ...(target.cid && target.cid !== '0'
          ? [{
              id: 'toggle-non-junk-folder',
              label: store.isDirectNonJunkFolder(target.cid) ? '取消所在目录非垃圾标记' : '将所在目录标为非垃圾',
              leading: actionIcon(I.FOLDER_OPEN),
              onSelect: () => {
                if (store.isDirectNonJunkFolder(target.cid)) {
                  store.unmarkFoldersAsNonJunk([target.cid])
                  toast.success('已取消所在目录的非垃圾标记')
                }
                else {
                  const info = folderPaths.getInfo(target.cid)
                  store.markFoldersAsNonJunk([{
                    cid: target.cid,
                    name: info?.name,
                    path: info?.fullPath,
                  }])
                  toast.success('已将所在目录标为非垃圾，目录下所有视频后续不再列为垃圾')
                }
              },
            }]
          : []),
      ]
    : []

  const [first, ...rest] = baseFileMenuGroups
  const extraItems = [
    ...(props.canRemoveFromCollection
      ? [{
          id: 'remove-from-collection',
          label: '移出此合集',
          leading: actionIcon(I.CLOSE),
          onSelect: () => {
            if (target)
              emit('removeFromCollection', target)
          },
        }]
      : []),
    ...nonJunkItems,
  ]

  if (extraItems.length === 0)
    return baseFileMenuGroups
  return first ? [[...first, ...extraItems], ...rest] : [extraItems, ...rest]
})

function openFileMenu(event: MouseEvent, file: LibraryFileItem) {
  fileMenuTarget.value = file
  const rect = (event.currentTarget as HTMLElement | null)?.getBoundingClientRect()
  fileMenuPosition.value = rect
    ? { x: rect.left, y: rect.bottom + 4 }
    : { x: event.clientX, y: event.clientY }
  fileMenuOpen.value = true
}

defineExpose({
  openFileMenu,
})
</script>
