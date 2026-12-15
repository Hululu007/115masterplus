<template>
  <section class="flex flex-col gap-4">
    <div class="flex flex-col gap-3 rounded-xl border border-white/[0.06] bg-[#18181B] p-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-3">
          <label class="flex cursor-pointer items-center gap-1.5 text-xs text-[#A1A1AA]">
            <input v-model="scanCategories.web" type="checkbox" class="checkbox checkbox-xs">
            <span>网页 / 快捷方式（{{ JUNK_EXTENSION_GROUPS.web.join(', ') }}）</span>
          </label>
          <label class="flex cursor-pointer items-center gap-1.5 text-xs text-[#A1A1AA]">
            <input v-model="scanCategories.adImage" type="checkbox" class="checkbox checkbox-xs">
            <span>广告图片（{{ JUNK_EXTENSION_GROUPS.adImage.join(', ') }} · 仅匹配广告特征）</span>
          </label>
          <label class="flex cursor-pointer items-center gap-1.5 text-xs text-[#A1A1AA]">
            <input v-model="scanCategories.textMagnet" type="checkbox" class="checkbox checkbox-xs">
            <span>文本 / 磁力 / 种子（{{ JUNK_EXTENSION_GROUPS.textMagnet.join(', ') }}）</span>
          </label>
          <label class="flex cursor-pointer items-center gap-1.5 text-xs text-[#A1A1AA]">
            <input v-model="scanCategories.executable" type="checkbox" class="checkbox checkbox-xs">
            <span>安装包 / 脚本（{{ JUNK_EXTENSION_GROUPS.executable.join(', ') }}）</span>
          </label>
          <label class="flex cursor-pointer items-center gap-1.5 text-xs text-[#A1A1AA]">
            <input v-model="scanCategories.adVideo" type="checkbox" class="checkbox checkbox-xs">
            <span>疑似广告短视频（本地索引）</span>
          </label>
          <label class="flex cursor-pointer items-center gap-1.5 text-xs text-[#A1A1AA]">
            <input v-model="scanCategories.emptyFolder" type="checkbox" class="checkbox checkbox-xs">
            <span>空文件夹（不含系统保护目录）</span>
          </label>
          <label class="flex cursor-pointer items-center gap-1.5 text-xs text-[#A1A1AA]">
            <input v-model="scanCategories.junkFolder" type="checkbox" class="checkbox checkbox-xs">
            <span>垃圾文件夹（无视频内容 · 含压缩包会标记提醒）</span>
          </label>
        </div>

        <div class="flex items-center gap-2">
          <Button
            v-if="scanningJunk"
            size="sm"
            variant="soft"
            color="error"
            class="rounded-full"
            @click="abortJunkScan"
          >
            停止扫描
          </Button>
          <Button
            v-else
            size="sm"
            color="primary"
            class="gap-1.5 rounded-full"
            @click="startJunkScan"
          >
            <Icon :name="I.SEARCH" class="text-sm" />
            <span>扫描网盘垃圾文件</span>
          </Button>
        </div>
      </div>

      <!-- 广告短视频阈值调节 -->
      <div
        v-if="scanCategories.adVideo"
        class="text-base-content/70 flex flex-wrap items-center gap-4 border-t border-white/5 pt-2.5 text-xs"
      >
        <label class="flex items-center gap-1.5">
          <span>时长上限 (秒)</span>
          <input
            v-model.number="adDurationDraft"
            type="number"
            :min="AD_DURATION_MIN_SEC"
            :max="AD_DURATION_MAX_SEC"
            class="input input-xs input-bordered bg-base-100/70 w-20 rounded-full text-center tabular-nums"
            @change="commitDurationDraft"
            @blur="commitDurationDraft"
          >
        </label>
        <div class="flex items-center gap-1.5">
          <span>匹配方式</span>
          <div
            class="bg-base-100/70 border-base-content/10 inline-flex items-center rounded-full border p-0.5"
            role="group"
            aria-label="广告匹配方式"
          >
            <button
              type="button"
              class="cursor-pointer rounded-full px-2.5 py-0.5 text-xs leading-none transition-colors"
              :class="store.adFilterOptions.matchMode === 'and'
                ? 'bg-primary text-primary-content font-medium'
                : 'text-base-content/65 hover:text-base-content'"
              aria-label="匹配方式：且 (AND)"
              :aria-pressed="store.adFilterOptions.matchMode === 'and'"
              title="且 (AND)：同时满足时长和体积上限"
              @click="store.commitAdThresholds({ matchMode: 'and' })"
            >
              且 (AND)
            </button>
            <button
              type="button"
              class="cursor-pointer rounded-full px-2.5 py-0.5 text-xs leading-none transition-colors"
              :class="store.adFilterOptions.matchMode === 'or'
                ? 'bg-primary text-primary-content font-medium'
                : 'text-base-content/65 hover:text-base-content'"
              aria-label="匹配方式：或 (OR)"
              :aria-pressed="store.adFilterOptions.matchMode === 'or'"
              title="或 (OR)：满足时长或体积任一上限（默认排除 .iso 与 >500MB 大文件）"
              @click="store.commitAdThresholds({ matchMode: 'or' })"
            >
              或 (OR)
            </button>
          </div>
        </div>
        <label
          class="flex items-center gap-1.5"
          title="同时约束短视频判定与推广/广告关键词匹配（超过此体积上限的视频即使命中关键词也不会列为疑似广告）"
        >
          <span>体积上限 (MB)</span>
          <input
            v-model.number="adSizeDraft"
            type="number"
            :min="AD_SIZE_MIN_MB"
            :max="AD_SIZE_MAX_MB"
            class="input input-xs input-bordered bg-base-100/70 w-20 rounded-full text-center tabular-nums"
            @change="commitSizeDraft"
            @blur="commitSizeDraft"
          >
        </label>
        <label class="flex cursor-pointer items-center gap-1.5">
          <input
            v-model="store.hideAdVideos"
            type="checkbox"
            class="checkbox checkbox-xs"
          >
          <span>在影视库展示墙隐藏</span>
        </label>
        <span class="text-base-content/50">
          {{ adScanning ? '正在分析广告短视频...' : `本地索引检出 ${adVideoItems.length} 个疑似广告短视频（已排除星标、.iso 及 >500MB 大文件 · 与展示墙共用阈值）` }}
        </span>
      </div>

      <!-- 非垃圾白名单快捷入口 -->
      <div class="text-base-content/70 flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2.5 text-xs">
        <span>
          非垃圾白名单：已保护
          <strong class="text-base-content tabular-nums">{{ store.nonJunkFolders.length }}</strong> 个目录（含子目录）与
          <strong class="text-base-content tabular-nums">{{ store.nonJunkFiles.length }}</strong> 个视频，筛选时自动排除
        </span>
        <div class="flex flex-wrap items-center gap-2">
          <Button
            size="xs"
            variant="soft"
            color="primary"
            class="gap-1 rounded-full"
            @click="handlePickNonJunkFolders"
          >
            <Icon :name="I.FOLDER_OPEN" class="text-xs" />
            <span>添加非垃圾目录…</span>
          </Button>
          <Button
            size="xs"
            variant="ghost"
            class="rounded-full"
            @click="store.openNonJunkWhitelistDialog()"
          >
            管理非垃圾白名单 ({{ store.nonJunkFiles.length + store.nonJunkFolders.length }})
          </Button>
        </div>
      </div>

      <!-- 扫描进度 -->
      <div v-if="scanningJunk" class="flex flex-col gap-1.5 pt-1">
        <Progress :active="true" />
        <div class="text-base-content/60 flex items-center justify-between text-xs tabular-nums">
          <span>正在扫描：{{ junkScanProgress.currentLabel || '...' }}</span>
          <span>{{ junkScanProgress.scannedSuffixes }} / {{ junkScanProgress.totalSuffixes }} 类 · 已发现 {{ junkScanProgress.found }} 个</span>
        </div>
      </div>
    </div>

    <!-- 分类过滤与全选工具栏 -->
    <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#18181B] px-4 py-2.5">
      <div class="flex flex-wrap items-center gap-1.5">
        <button
          v-for="cat in junkCategoryTabs"
          :key="cat.value"
          type="button"
          class="rounded-full px-3 py-1 text-xs transition-colors"
          :class="junkFilterCategory === cat.value
            ? 'bg-white/[0.12] font-medium text-[#F4F4F5]'
            : 'text-[#A1A1AA] hover:bg-white/[0.06] hover:text-[#F4F4F5]'"
          @click="junkFilterCategory = cat.value"
        >
          {{ cat.label }} ({{ cat.count }})
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <select
          v-model="junkSortBy"
          aria-label="垃圾文件排序方式"
          class="select select-xs select-bordered bg-base-100/70 w-auto rounded-full"
        >
          <option value="size_desc">
            大小 (大→小)
          </option>
          <option value="size_asc">
            大小 (小→大)
          </option>
          <option value="duration_desc">
            时长 (长→短)
          </option>
          <option value="duration_asc">
            时长 (短→长)
          </option>
          <option value="mtime_desc">
            时间 (新→旧)
          </option>
          <option value="mtime_asc">
            时间 (旧→新)
          </option>
          <option value="name_asc">
            名称 (A→Z)
          </option>
        </select>
        <input
          v-model="junkSearchKeyword"
          type="text"
          placeholder="过滤文件名..."
          class="input input-xs input-bordered bg-base-100/70 w-40 rounded-full px-3"
        >
        <Button
          size="xs"
          variant="soft"
          class="rounded-full"
          :disabled="renderedJunkItems.length === 0"
          title="仅全选当前页展示的文件，防止数量过多误删非垃圾文件"
          @click="selectAllVisibleJunk"
        >
          全选本页 ({{ renderedJunkItems.length }})
        </Button>
        <Button
          size="xs"
          variant="soft"
          color="error"
          class="rounded-full"
          :disabled="visibleJunkItems.length === 0"
          title="选中当前筛选条件下的全部文件（不限分页）"
          @click="selectAllFilteredJunk"
        >
          全选全部 ({{ visibleJunkItems.length }})
        </Button>
        <Button
          v-if="selectedJunkFids.size > 0"
          size="xs"
          variant="soft"
          color="primary"
          class="rounded-full"
          title="将勾选的视频或目录标记为非垃圾，后续筛选不再列出"
          @click="markSelectedAsNonJunk"
        >
          标为非垃圾 ({{ selectedJunkFids.size }})
        </Button>
        <Button
          v-if="selectedNonRootParentCids.length > 0"
          size="xs"
          variant="soft"
          class="rounded-full"
          title="将所选文件所在的父目录加入非垃圾目录白名单（含子目录）"
          @click="markSelectedFoldersAsNonJunk"
        >
          排除所选目录
        </Button>
        <Button
          v-if="selectedJunkFids.size > 0"
          size="xs"
          variant="ghost"
          class="rounded-full"
          @click="selectedJunkFids = new Set()"
        >
          清空勾选
        </Button>
      </div>
    </div>

    <!-- 垃圾文件列表 -->
    <div
      v-if="visibleJunkItems.length === 0"
      class="flex min-h-[35vh] flex-col items-center justify-center gap-2"
    >
      <Empty description="暂无匹配的待清理文件，可点击上方「扫描网盘垃圾文件」" size="lg" />
    </div>

    <div v-else ref="junkListRef" class="relative flex flex-col gap-1.5">
      <div
        v-for="item in renderedJunkItems"
        :key="item.fid"
        :data-drag-select-key="item.fid"
        class="group/row flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs transition-colors"
        :class="selectedJunkFids.has(item.fid)
          ? 'border-[#F43F5E]/35 bg-[#F43F5E]/[0.08]'
          : 'border-white/[0.06] bg-[#18181B] hover:bg-[#27272A]'"
      >
        <label class="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
          <input
            type="checkbox"
            class="checkbox checkbox-xs shrink-0"
            :checked="selectedJunkFids.has(item.fid)"
            @click="handleJunkCheckboxClick(item.fid, $event)"
          >
          <div class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-[#F4F4F5]" :title="item.isVideo ? (videoByFidMap.get(item.fid)?.name ?? item.name) : item.name">
              <Icon v-if="item.isFolder" :name="I.FOLDER_OPEN" class="text-warning shrink-0 text-sm" />
              <span class="truncate">{{ item.isVideo ? (videoByFidMap.get(item.fid)?.name ?? item.name) : item.name }}</span>
              <span
                v-if="item.hasArchive"
                class="shrink-0 rounded-md border border-amber-400/40 bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
                :title="`包含 ${item.archiveCount ?? 1} 个压缩包，请先打开检查`"
              >
                含压缩包 · 请检查
              </span>
            </span>
            <div class="flex flex-wrap items-center gap-3 text-[11px] text-[#71717A] tabular-nums">
              <span>{{ junkCategoryLabel(item.category) }} · {{ item.reason }}</span>
              <span v-if="!item.isFolder || (item.category === 'junkFolder' && item.size > 0)">{{ format.fileSize(item.size) }}</span>
              <span v-if="item.duration && item.duration > 0">{{ formatTime(item.duration) }}</span>
              <span v-if="item.mtime > 0">{{ format.dateTime(item.mtime) }}</span>
              <template v-if="item.isVideo && videoByFidMap.get(item.fid)?.labels?.length">
                <span
                  v-for="label in videoByFidMap.get(item.fid)?.labels"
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
              v-if="item.isFolder"
              size="xs"
              variant="ghost"
              class="rounded-full text-[#B6F508] hover:bg-[#B6F508]/10"
              title="将此目录加入非垃圾白名单（含子目录），后续筛选不再列出"
              @click="markItemFolderNonJunk(item)"
            >
              非垃圾目录
            </Button>
            <template v-else>
              <Button
                size="xs"
                variant="ghost"
                class="rounded-full text-[#B6F508] hover:bg-[#B6F508]/10"
                title="将此文件标记为非垃圾，后续筛选不再列出"
                @click="markItemFileNonJunk(item)"
              >
                非垃圾
              </Button>
              <Button
                v-if="item.cid && item.cid !== '0'"
                size="xs"
                variant="ghost"
                class="rounded-full text-[#A1A1AA] hover:text-[#F4F4F5]"
                title="将所在目录及子目录标记为非垃圾，目录下视频今后不再列出"
                @click="markItemParentFolderNonJunk(item)"
              >
                排除目录
              </Button>
            </template>
            <template v-if="item.isVideo">
              <Button
                v-if="item.pickCode"
                size="xs"
                variant="ghost"
                class="rounded-full"
                @click="emit('playVideo', item.pickCode)"
              >
                <Icon :name="I.PLAY" class="text-xs" />
                <span>播放</span>
              </Button>
              <Button
                size="xs"
                variant="ghost"
                class="rounded-full"
                title="编辑 115 标签"
                @click="emit('editTags', { fid: item.fid, cid: item.cid, pickCode: item.pickCode ?? '', name: videoByFidMap.get(item.fid)?.name ?? item.name, size: item.size, duration: item.duration, mtime: item.mtime })"
              >
                <Icon :name="I.TAG" class="text-xs" />
                <span>标签</span>
              </Button>
              <Button
                size="xs"
                variant="ghost"
                class="rounded-full"
                title="重命名视频"
                @click="emit('renameFile', { fid: item.fid, cid: item.cid, pickCode: item.pickCode ?? '', name: videoByFidMap.get(item.fid)?.name ?? item.name, size: item.size, duration: item.duration, mtime: item.mtime })"
              >
                <Icon :name="I.RENAME" class="text-xs" />
                <span>改名</span>
              </Button>
            </template>
          </div>
          <Button
            v-if="item.category === 'junkFolder'"
            size="xs"
            variant="ghost"
            class="rounded-full text-[#F4F4F5] hover:bg-white/10"
            title="打开该文件夹检查内部文件"
            @click="openNativeFolder(item.fid)"
          >
            打开检查
          </Button>
          <Button
            size="xs"
            variant="ghost"
            class="max-w-52 rounded-full sm:max-w-64"
            :title="folderPaths.getTooltip(item.cid)"
            @click="openNativeFolder(item.isFolder ? item.fid : item.cid)"
          >
            <Icon :name="I.FOLDER_OPEN" class="shrink-0 text-xs" />
            <span class="min-w-0 truncate">{{ folderPaths.getLabel(item.cid) }}</span>
          </Button>
          <Button
            size="xs"
            variant="ghost"
            class="rounded-full text-[#F43F5E] hover:bg-[#F43F5E]/10"
            :disabled="deletingFid === item.fid"
            title="直接移入 115 回收站"
            @click="emit('deleteItem', { fid: item.fid, cid: item.cid, name: item.isVideo ? (videoByFidMap.get(item.fid)?.name ?? item.name) : item.name, size: item.size, isFolder: item.isFolder, hasArchive: item.hasArchive })"
          >
            <Icon :name="I.DELETE" class="text-xs" />
            <span>{{ deletingFid === item.fid ? '删除中...' : '删除' }}</span>
          </Button>
        </div>
      </div>

      <div class="ui-glass-panel sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-xs shadow-lg">
        <div class="flex flex-wrap items-center gap-3">
          <span class="text-base-content/60 tabular-nums">
            共 {{ visibleJunkItems.length }} 项 · 当前第 {{ junkPageStart + 1 }}–{{ Math.min(junkPageStart + junkPageSize, visibleJunkItems.length) }} 项
          </span>
          <label class="flex shrink-0 items-center gap-1.5">
            <span class="text-base-content/55 shrink-0 whitespace-nowrap">每页</span>
            <select
              v-model.number="junkPageSize"
              aria-label="垃圾文件每页显示数量"
              class="select select-xs select-bordered bg-base-100/70 w-auto min-w-16 rounded-full tabular-nums"
            >
              <option v-for="n in PAGE_SIZE_OPTIONS" :key="n" :value="n">
                {{ n }}
              </option>
            </select>
            <span class="text-base-content/55 shrink-0 whitespace-nowrap">项</span>
          </label>
          <Button
            size="xs"
            variant="soft"
            class="rounded-full"
            :disabled="renderedJunkItems.length === 0"
            title="仅全选当前页展示的文件，防止数量过多误删非垃圾文件"
            @click="selectAllVisibleJunk"
          >
            全选本页 ({{ renderedJunkItems.length }})
          </Button>
          <Button
            size="xs"
            variant="soft"
            color="error"
            class="rounded-full"
            :disabled="visibleJunkItems.length === 0"
            title="选中当前筛选条件下的全部文件（不限分页）"
            @click="selectAllFilteredJunk"
          >
            全选全部 ({{ visibleJunkItems.length }})
          </Button>
          <Button
            v-if="selectedJunkFids.size > 0"
            size="xs"
            variant="ghost"
            class="rounded-full"
            @click="selectedJunkFids = new Set()"
          >
            清空勾选
          </Button>
        </div>

        <nav
          v-if="junkTotalPages > 1"
          role="navigation"
          aria-label="分页导航"
          class="flex flex-wrap items-center gap-1"
        >
          <Button
            size="xs"
            variant="ghost"
            class="rounded-full"
            :disabled="junkPage <= 1"
            @click="junkPage = Math.max(1, junkPage - 1)"
          >
            上一页
          </Button>
          <template v-for="(item, idx) in junkPaginationItems" :key="`junk-p-${idx}-${item}`">
            <span v-if="item === 'ellipsis'" class="text-base-content/45 px-1">…</span>
            <button
              v-else
              type="button"
              class="cursor-pointer rounded-full px-2.5 py-1 text-xs tabular-nums transition-colors"
              :class="junkPage === item
                ? 'bg-primary text-primary-content font-medium'
                : 'text-base-content/70 hover:bg-base-content/5 hover:text-base-content'"
              :aria-current="junkPage === item ? 'page' : undefined"
              @click="junkPage = item"
            >
              {{ item }}
            </button>
          </template>
          <Button
            size="xs"
            variant="ghost"
            class="rounded-full"
            :disabled="junkPage >= junkTotalPages"
            @click="junkPage = Math.min(junkTotalPages, junkPage + 1)"
          >
            下一页
          </Button>
        </nav>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { JunkCategory, JunkFileItem } from '@/utils/mediaIndex'
import { Button, Empty, Progress } from '@115master/ui'
import { format } from '@115master/utils'
import { useStorage } from '@vueuse/core'
import { computed, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { useToast } from '@/components'
import { formatTime } from '@/components/XPlayer/utils/time'
import { useDragMultiSelect } from '@/hooks/useDragMultiSelect'
import { I, Icon } from '@/icons'
import { openNativeFolder } from '@/pages/library/useLibraryFileActions'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { useFolderPathLabels } from '@/utils/driveFolderPath'
import {
  AD_DURATION_MAX_SEC,
  AD_DURATION_MIN_SEC,
  AD_IMAGE_SEARCH_KEYWORDS,
  AD_SIZE_MAX_MB,
  AD_SIZE_MIN_MB,
  clampAdMaxDurationSec,
  clampAdMaxSizeMB,
  detectAdVideos,
  JUNK_EXTENSION_GROUPS,
  scanDriveJunkFiles,
} from '@/utils/mediaIndex'
import { getConfiguredIndexRootCids } from '@/utils/userSettings'
import {
  buildPaginationItems,
  DEFAULT_JUNK_PAGE_SIZE,
  normalizePageSize,
  PAGE_SIZE_OPTIONS,
} from './cleanupShared'

const props = defineProps<{
  active: boolean
  deletingFid?: string | null
}>()

const emit = defineEmits<{
  playVideo: [pickCode: string]
  editTags: [target: { fid: string, cid: string, pickCode: string, name: string, size: number, duration?: number, mtime?: number, sha1?: string }]
  renameFile: [target: { fid: string, cid: string, pickCode: string, name: string, size: number, duration?: number, mtime?: number, sha1?: string }]
  deleteItem: [target: { fid: string, cid: string, name: string, size: number, isFolder?: boolean, hasArchive?: boolean }]
}>()

const store = useMediaLibraryStore()
const toast = useToast()
const folderPaths = useFolderPathLabels()
const videoByFidMap = computed(() => new Map(store.videos.map(video => [video.fid, video])))

const scanCategories = reactive({
  web: true,
  textMagnet: true,
  executable: true,
  adImage: true,
  adVideo: true,
  emptyFolder: true,
  junkFolder: true,
})
const adDurationDraft = ref<number | string>(store.adFilterOptions.maxDurationSec)
const adSizeDraft = ref<number | string>(store.adFilterOptions.maxSizeMB)
const adVideoItems = shallowRef<JunkFileItem[]>([])
const adScanning = shallowRef(false)
const junkInitialized = shallowRef(false)
const scannedDriveJunk = shallowRef<JunkFileItem[]>([])
const scanningJunk = shallowRef(false)
const junkScanProgress = reactive({
  scannedSuffixes: 0,
  totalSuffixes: 0,
  currentLabel: '',
  found: 0,
})
const junkFilterCategory = ref<'all' | JunkCategory>('all')
const junkSortBy = ref<'size_desc' | 'size_asc' | 'duration_desc' | 'duration_asc' | 'mtime_desc' | 'mtime_asc' | 'name_asc'>('size_desc')
const junkSearchKeyword = ref('')
const junkPageSize = useStorage<number>('115Master_cleanup_junk_page_size', DEFAULT_JUNK_PAGE_SIZE)
const initialJunkPageSize = normalizePageSize(junkPageSize.value, DEFAULT_JUNK_PAGE_SIZE)
if (junkPageSize.value !== initialJunkPageSize)
  junkPageSize.value = initialJunkPageSize
const junkPage = ref(1)
const junkListRef = ref<HTMLElement>()
const selectedJunkFids = ref(new Set<string>())
let junkController: AbortController | null = null
let adScanTimer: ReturnType<typeof setTimeout> | null = null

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

function refreshAdVideosAsync() {
  if (adScanTimer)
    clearTimeout(adScanTimer)
  if (!scanCategories.adVideo) {
    adVideoItems.value = []
    adScanning.value = false
    return
  }
  adScanning.value = true
  adScanTimer = setTimeout(() => {
    adScanTimer = null
    adVideoItems.value = detectAdVideos(store.videos, store.adFilterOptions)
    adScanning.value = false
    junkInitialized.value = true
  }, 0)
}

watch(
  () => props.active,
  (active) => {
    if (active && !junkInitialized.value)
      refreshAdVideosAsync()
  },
  { immediate: true },
)

watch(
  [() => scanCategories.adVideo, () => store.adFilterOptions, () => store.videos],
  () => {
    if (props.active || junkInitialized.value)
      refreshAdVideosAsync()
  },
)

function isItemInNonJunkWhitelist(item: JunkFileItem): boolean {
  if (store.nonJunkFidSet.has(item.fid))
    return true
  if (item.cid && store.effectiveNonJunkCidSet.has(item.cid))
    return true
  if (item.isFolder && store.effectiveNonJunkCidSet.has(item.fid))
    return true
  return false
}

const allJunkItems = computed<JunkFileItem[]>(() => {
  const map = new Map<string, JunkFileItem>()
  for (const item of scannedDriveJunk.value) {
    if (!isItemInNonJunkWhitelist(item))
      map.set(item.fid, item)
  }
  for (const item of adVideoItems.value) {
    if (!map.has(item.fid) && !isItemInNonJunkWhitelist(item))
      map.set(item.fid, item)
  }
  return Array.from(map.values())
})

watch(allJunkItems, (items) => {
  if (selectedJunkFids.value.size === 0)
    return
  const validFids = new Set(items.map(item => item.fid))
  let changed = false
  const next = new Set<string>()
  for (const fid of selectedJunkFids.value) {
    if (validFids.has(fid))
      next.add(fid)
    else
      changed = true
  }
  if (changed)
    selectedJunkFids.value = next
})

const junkCategoryTabs = computed(() => [
  { value: 'all' as const, label: '全部', count: allJunkItems.value.length },
  { value: 'web' as const, label: '网页/快捷方式', count: allJunkItems.value.filter(i => i.category === 'web').length },
  { value: 'adImage' as const, label: '广告图片', count: allJunkItems.value.filter(i => i.category === 'adImage').length },
  { value: 'textMagnet' as const, label: '文本/磁力/种子', count: allJunkItems.value.filter(i => i.category === 'textMagnet').length },
  { value: 'executable' as const, label: '安装包/脚本', count: allJunkItems.value.filter(i => i.category === 'executable').length },
  { value: 'adVideo' as const, label: '疑似广告视频', count: allJunkItems.value.filter(i => i.category === 'adVideo').length },
  { value: 'emptyFolder' as const, label: '空文件夹', count: allJunkItems.value.filter(i => i.category === 'emptyFolder').length },
  { value: 'junkFolder' as const, label: '垃圾文件夹', count: allJunkItems.value.filter(i => i.category === 'junkFolder').length },
])

const visibleJunkItems = computed(() => {
  const kw = junkSearchKeyword.value.trim().toLowerCase()
  const filtered = allJunkItems.value.filter((item) => {
    if (junkFilterCategory.value !== 'all' && item.category !== junkFilterCategory.value)
      return false
    if (kw && !item.name.toLowerCase().includes(kw))
      return false
    return true
  })

  return [...filtered].sort((a, b) => {
    switch (junkSortBy.value) {
      case 'size_asc':
        return a.size - b.size || b.mtime - a.mtime || a.fid.localeCompare(b.fid)
      case 'duration_desc':
        return (b.duration ?? 0) - (a.duration ?? 0) || b.size - a.size || a.fid.localeCompare(b.fid)
      case 'duration_asc': {
        const da = a.duration && a.duration > 0 ? a.duration : Number.POSITIVE_INFINITY
        const db = b.duration && b.duration > 0 ? b.duration : Number.POSITIVE_INFINITY
        return da - db || a.size - b.size || a.fid.localeCompare(b.fid)
      }
      case 'mtime_desc':
        return b.mtime - a.mtime || b.size - a.size || a.fid.localeCompare(b.fid)
      case 'mtime_asc':
        return a.mtime - b.mtime || b.size - a.size || a.fid.localeCompare(b.fid)
      case 'name_asc':
        return a.name.localeCompare(b.name, 'zh-CN') || b.size - a.size
      case 'size_desc':
      default:
        return b.size - a.size || b.mtime - a.mtime || a.fid.localeCompare(b.fid)
    }
  })
})

const junkTotalPages = computed(() =>
  Math.max(1, Math.ceil(visibleJunkItems.value.length / junkPageSize.value)),
)

const junkPageStart = computed(() =>
  (junkPage.value - 1) * junkPageSize.value,
)

const junkPaginationItems = computed(() =>
  buildPaginationItems(junkPage.value, junkTotalPages.value),
)

const renderedJunkItems = computed(() =>
  visibleJunkItems.value.slice(junkPageStart.value, junkPageStart.value + junkPageSize.value),
)

watch([junkFilterCategory, junkSearchKeyword], () => {
  junkPage.value = 1
  selectedJunkFids.value = new Set()
})

watch([junkPageSize, junkSortBy], () => {
  junkPage.value = 1
})

watch(junkTotalPages, (total) => {
  if (junkPage.value > total)
    junkPage.value = total
})

watch(
  [() => props.active, renderedJunkItems],
  ([active, junkItems]) => {
    if (active)
      folderPaths.prefetch(junkItems.map(item => item.cid))
  },
  { immediate: true },
)

function junkCategoryLabel(cat: JunkCategory): string {
  if (cat === 'adImage')
    return '广告图片'
  if (cat === 'adVideo')
    return '广告短视频'
  if (cat === 'web')
    return '网页/快捷方式'
  if (cat === 'textMagnet')
    return '文本/磁力'
  if (cat === 'emptyFolder')
    return '空文件夹'
  if (cat === 'junkFolder')
    return '垃圾文件夹'
  return '安装包/脚本'
}

const junkDragSelect = useDragMultiSelect({
  container: () => junkListRef.value,
  enabled: () => props.active,
  orderedKeys: () => renderedJunkItems.value.map(item => item.fid),
  getSelectedKeys: () => selectedJunkFids.value,
  setSelectedKeys: (next) => {
    selectedJunkFids.value = new Set(next)
  },
})

function handleJunkCheckboxClick(fid: string, event: MouseEvent) {
  const checked = junkDragSelect.selectItemClick(fid, event)
  const input = event.currentTarget as HTMLInputElement | null
  if (input)
    input.checked = checked
}

const selectedNonRootParentCids = computed(() => {
  if (selectedJunkFids.value.size === 0)
    return []
  const cids = new Set<string>()
  for (const item of allJunkItems.value) {
    if (!selectedJunkFids.value.has(item.fid))
      continue
    if (!item.isFolder && item.cid && item.cid !== '0')
      cids.add(item.cid)
  }
  return Array.from(cids)
})

async function handlePickNonJunkFolders() {
  const updated = await store.pickNonJunkFolders()
  if (updated)
    toast.success(`已更新非垃圾目录白名单（共 ${store.nonJunkFolders.length} 个目录）`)
}

function markItemFileNonJunk(item: JunkFileItem) {
  store.markFilesAsNonJunk([{ fid: item.fid, cid: item.cid, name: item.name }])
  toast.success(`已将「${item.name}」标为非垃圾，后续筛选不再列出`)
}

function markItemFolderNonJunk(item: JunkFileItem) {
  store.markFoldersAsNonJunk([{ cid: item.fid, name: item.name, path: item.name }])
  toast.success(`已将目录「${item.name}」标为非垃圾目录`)
}

function markItemParentFolderNonJunk(item: JunkFileItem) {
  if (!item.cid || item.cid === '0')
    return
  const info = folderPaths.getInfo(item.cid)
  store.markFoldersAsNonJunk([{
    cid: item.cid,
    name: info?.name,
    path: info?.fullPath,
  }])
  toast.success(`已将目录「${info?.name || item.cid}」加入非垃圾白名单（含子目录）`)
}

function markSelectedAsNonJunk() {
  const selected = allJunkItems.value.filter(item => selectedJunkFids.value.has(item.fid))
  if (selected.length === 0)
    return
  const files = selected.filter(item => !item.isFolder).map(item => ({
    fid: item.fid,
    cid: item.cid,
    name: item.name,
  }))
  const folders = selected.filter(item => item.isFolder).map(item => ({
    cid: item.fid,
    name: item.name,
    path: item.name,
  }))
  if (files.length > 0)
    store.markFilesAsNonJunk(files)
  if (folders.length > 0)
    store.markFoldersAsNonJunk(folders)
  selectedJunkFids.value = new Set()
  toast.success(`已将 ${selected.length} 项标记为非垃圾，后续筛选不再列出`)
}

function markSelectedFoldersAsNonJunk() {
  const cids = selectedNonRootParentCids.value
  if (cids.length === 0)
    return
  store.markFoldersAsNonJunk(cids.map((cid) => {
    const info = folderPaths.getInfo(cid)
    return { cid, name: info?.name, path: info?.fullPath }
  }))
  selectedJunkFids.value = new Set()
  toast.success(`已将 ${cids.length} 个所在目录加入非垃圾白名单（含子目录）`)
}

function selectAllVisibleJunk() {
  selectedJunkFids.value = new Set(renderedJunkItems.value.map(item => item.fid))
}

function selectAllFilteredJunk() {
  selectedJunkFids.value = new Set(visibleJunkItems.value.map(item => item.fid))
}

async function startJunkScan() {
  refreshAdVideosAsync()

  const suffixes: string[] = []
  if (scanCategories.web)
    suffixes.push(...JUNK_EXTENSION_GROUPS.web)
  if (scanCategories.textMagnet)
    suffixes.push(...JUNK_EXTENSION_GROUPS.textMagnet)
  if (scanCategories.executable)
    suffixes.push(...JUNK_EXTENSION_GROUPS.executable)

  if (suffixes.length === 0 && !scanCategories.adImage && !scanCategories.emptyFolder && !scanCategories.junkFolder) {
    toast.info('已刷新本地疑似广告短视频列表（如需扫描网盘文件或文件夹请勾选对应类型）')
    return
  }

  junkController?.abort()
  const controller = new AbortController()
  junkController = controller
  scannedDriveJunk.value = []
  selectedJunkFids.value = new Set()
  scanningJunk.value = true
  junkScanProgress.scannedSuffixes = 0
  junkScanProgress.totalSuffixes = suffixes.length
    + (scanCategories.textMagnet ? 1 : 0)
    + (scanCategories.adImage ? AD_IMAGE_SEARCH_KEYWORDS.length : 0)
    + ((scanCategories.emptyFolder || scanCategories.junkFolder) ? 1 : 0)
  junkScanProgress.currentLabel = ''
  junkScanProgress.found = 0

  try {
    const emptyFolderRootCids = getConfiguredIndexRootCids(store.indexRootFolders)
    const items = await scanDriveJunkFiles({
      suffixes,
      includeMagnetSearch: scanCategories.textMagnet,
      includeAdImages: scanCategories.adImage,
      includeEmptyFolders: scanCategories.emptyFolder,
      includeJunkFolders: scanCategories.junkFolder,
      ...(emptyFolderRootCids.length > 0 ? { emptyFolderRootCids } : {}),
      excludedFids: store.nonJunkFidSet,
      excludedCids: store.effectiveNonJunkCidSet,
      signal: controller.signal,
      onBatch: (added) => {
        if (junkController !== controller || added.length === 0)
          return
        scannedDriveJunk.value = [...scannedDriveJunk.value, ...added]
        junkInitialized.value = true
      },
      onProgress: (p) => {
        junkScanProgress.scannedSuffixes = p.scannedSuffixes
        junkScanProgress.totalSuffixes = p.totalSuffixes
        junkScanProgress.currentLabel = p.currentLabel
        junkScanProgress.found = p.found
      },
    })
    scannedDriveJunk.value = items
    junkInitialized.value = true
    toast.success(`网盘扫描完成，共发现 ${items.length} 项待清理内容`)
  }
  catch (e) {
    if (!controller.signal.aborted)
      toast.error(`扫描失败：${e instanceof Error ? e.message : '未知错误'}`)
  }
  finally {
    if (junkController === controller) {
      scanningJunk.value = false
      junkController = null
    }
  }
}

function abortJunkScan() {
  junkController?.abort()
  scanningJunk.value = false
  if (scannedDriveJunk.value.length > 0) {
    junkInitialized.value = true
    toast.info(`已停止扫描，已保留已发现的 ${scannedDriveJunk.value.length} 个文件`)
    return
  }
  toast.info('已停止扫描')
}

onUnmounted(() => {
  if (adScanTimer)
    clearTimeout(adScanTimer)
  junkController?.abort()
})

const selectedFiles = computed(() =>
  visibleJunkItems.value
    .filter(item => selectedJunkFids.value.has(item.fid))
    .map(item => ({ fid: item.fid, cid: item.cid, name: item.name, size: item.size })),
)

const badgeCount = computed(() =>
  junkInitialized.value || scannedDriveJunk.value.length > 0 ? allJunkItems.value.length : null,
)

function pruneDeleted(deletedSet: ReadonlySet<string>) {
  scannedDriveJunk.value = scannedDriveJunk.value.filter(item => !deletedSet.has(item.fid))
  adVideoItems.value = adVideoItems.value.filter(item => !deletedSet.has(item.fid))
  selectedJunkFids.value = new Set(
    Array.from(selectedJunkFids.value).filter(fid => !deletedSet.has(fid)),
  )
}

defineExpose({
  selectedFiles,
  badgeCount,
  pruneDeleted,
})
</script>
