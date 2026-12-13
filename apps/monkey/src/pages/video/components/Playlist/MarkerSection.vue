<template>
  <section
    v-if="markers.length > 0"
    data-playlist-marker-section
    class="flex w-full flex-col gap-3"
  >
    <!-- 紧凑标题栏：折叠标题 + 快捷打点/出点 + 只播开关 -->
    <div class="flex flex-wrap items-center justify-between gap-2">
      <button
        type="button"
        data-playlist-marker-toggle
        class="text-base-content/90 hover:text-base-content flex min-w-0 cursor-pointer items-center gap-1.5 text-left text-xs font-semibold"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <Icon :name="I.MARKER" :filled="markers.length > 0" class="text-warning size-3.5 shrink-0" />
        <span>打点</span>
        <span class="text-base-content/55 font-normal tabular-nums">({{ markers.length }})</span>
        <Icon
          :name="I.RIGHT"
          class="text-base-content/55 size-3 shrink-0 transition-transform duration-150"
          :class="expanded ? 'rotate-90' : ''"
        />
      </button>

      <div class="flex shrink-0 items-center gap-1.5">
        <Button
          variant="soft"
          color="primary"
          size="xs"
          data-playlist-marker-in
          class="h-6 min-h-6 gap-0.5 rounded-full px-2 text-[11px]"
          title="在当前位置打点/设入点（可只打入点，出点非必填）"
          @click="emit('markIn')"
        >
          <Icon :name="I.PLUS" class="size-3" />
          <span>打点</span>
        </Button>
        <button
          type="button"
          data-playlist-marker-out
          class="bg-base-content/8 text-base-content/85 hover:bg-base-content/15 h-6 cursor-pointer rounded-full px-2 text-[11px] transition-colors"
          title="将当前时间标记为出点，闭合最近入点形成区间"
          @click="emit('markOut')"
        >
          出点
        </button>
        <label
          data-playlist-marker-segment-toggle
          class="ml-0.5 flex items-center gap-1 text-[11px]"
          :class="markers.length === 0 ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'"
          title="只播放打点片段：单点播 5 分钟 · 出入点完整播"
        >
          <span :class="segmentOnlyMode ? 'text-warning font-medium' : 'text-base-content/60'">只播</span>
          <input
            type="checkbox"
            role="switch"
            class="toggle toggle-xs toggle-warning"
            :checked="Boolean(segmentOnlyMode)"
            :disabled="markers.length === 0"
            aria-label="只播放打点片段"
            @change="emit('toggleSegmentOnly')"
          >
        </label>
      </div>
    </div>

    <template v-if="expanded">
      <ul class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        <li
          v-for="item in markers"
          :key="item.id"
          data-playlist-marker-item
          class="group relative cursor-pointer overflow-hidden rounded-xl border border-white/10 bg-black/80 shadow-sm transition-all duration-150 hover:border-amber-400/50 hover:shadow-lg"
          @click="handleSeek(item)"
        >
          <MarkerThumb
            :marker-id="item.id"
            :time="item.time"
            :thumbnails-ready="thumbnailsReady"
            :on-thumbnail-request="onThumbnailRequest"
          >
            <!-- 左上角时间/区间角标 -->
            <span
              class="app-font-time pointer-events-none absolute top-2 left-2 z-10 rounded-md px-1.5 py-0.5 font-mono text-[11px] leading-none font-medium tabular-nums backdrop-blur-sm"
              :class="hasMarkerRange(item)
                ? 'border border-amber-400/45 bg-black/75 text-amber-300'
                : 'bg-black/65 text-white/95'"
            >
              {{ formatMarkerRange(item.time, item.endTime) }}<span v-if="segmentOnlyMode && !hasMarkerRange(item)" class="ml-0.5 opacity-75">+5m</span>
            </span>

            <!-- 右上角三点操作按钮 -->
            <Button
              v-if="editingId !== item.id"
              variant="ghost"
              size="xs"
              shape="circle"
              class="absolute top-1.5 right-1.5 z-10 bg-black/55 text-white/85 opacity-80 backdrop-blur-sm transition-opacity group-hover:opacity-100 hover:bg-black/80 hover:text-white"
              title="打点操作"
              aria-label="打点操作"
              data-playlist-marker-more
              @click.stop="openMenu($event, item)"
            >
              <Icon :name="I.MORE" class="size-4" />
            </Button>

            <!-- 底部渐变遮罩：标题与行内编辑 -->
            <div class="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-2.5 pt-7 pb-2">
              <div v-if="editingId === item.id" class="flex min-w-0 items-center gap-1" @click.stop>
                <input
                  :ref="(el) => { if (el) editInputRef = el as HTMLInputElement }"
                  v-model="editingLabel"
                  type="text"
                  class="input input-xs focus:border-primary h-6 min-w-0 flex-1 border-white/25 bg-black/60 text-xs text-white placeholder:text-white/50"
                  placeholder="输入备注..."
                  @keydown.stop
                  @keydown.enter.stop="saveEdit(item.id)"
                  @keydown.esc.stop="saveEdit(item.id)"
                  @blur="saveEdit(item.id)"
                >
                <Button
                  variant="ghost"
                  size="xs"
                  shape="circle"
                  class="shrink-0 bg-black/50 hover:bg-black/75"
                  title="保存"
                  @mousedown.prevent
                  @click.stop="saveEdit(item.id)"
                >
                  <Icon :name="I.TOAST_SUCCESS" class="text-success size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  shape="circle"
                  class="shrink-0 bg-black/50 text-white/80 hover:bg-black/75 hover:text-white"
                  title="取消"
                  @mousedown.prevent
                  @click.stop="cancelEdit"
                >
                  <Icon :name="I.CLOSE" class="size-3.5" />
                </Button>
              </div>
              <div
                v-else
                class="line-clamp-2 text-xs leading-snug font-medium text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
                :title="item.label || '未命名打点'"
              >
                {{ item.label || '未命名打点' }}
              </div>
            </div>
          </MarkerThumb>
        </li>
      </ul>
    </template>

    <ActionMenu
      aria-label="打点操作"
      :groups="menuGroups"
      :open="menuOpen"
      :position="menuPosition"
      @update:open="menuOpen = $event"
    />
  </section>
</template>

<script setup lang="ts">
import type { ActionMenuGroup } from '@115master/ui'
import type { MarkerItem, ThumbnailRequest } from '@/components/XPlayer/types'
import { ActionMenu, Button } from '@115master/ui'
import { computed, nextTick, ref, shallowRef } from 'vue'
import { I, Icon } from '@/icons'
import { actionIcon } from '@/utils/action'
import { formatMarkerRange } from '@/utils/markers'
import MarkerThumb from './MarkerThumb.vue'

defineProps<{
  markers: MarkerItem[]
  segmentOnlyMode?: boolean
  thumbnailsReady?: boolean
  onThumbnailRequest?: ThumbnailRequest
}>()

const emit = defineEmits<{
  seek: [marker: MarkerItem]
  markIn: []
  markOut: []
  setStart: [id: string]
  setEnd: [id: string]
  clearEnd: [id: string]
  update: [id: string, patch: { label?: string }]
  remove: [id: string]
  toggleSegmentOnly: []
}>()

const expanded = shallowRef(true)
const editingId = shallowRef<string | null>(null)
const editingLabel = ref('')
const editInputRef = ref<HTMLInputElement>()

const menuTarget = shallowRef<MarkerItem | undefined>(undefined)
const menuOpen = shallowRef(false)
const menuPosition = shallowRef({ x: 0, y: 0 })

function hasMarkerRange(item: MarkerItem): boolean {
  return typeof item.endTime === 'number' && Number.isFinite(item.endTime) && item.endTime > item.time
}

function handleSeek(item: MarkerItem) {
  if (editingId.value === item.id)
    return
  emit('seek', item)
}

function startEdit(item: MarkerItem) {
  editingId.value = item.id
  editingLabel.value = item.label
  void nextTick(() => {
    editInputRef.value?.focus()
  })
}

function saveEdit(id: string) {
  if (editingId.value !== id)
    return
  emit('update', id, { label: editingLabel.value.trim() })
  editingId.value = null
  editingLabel.value = ''
}

function cancelEdit() {
  editingId.value = null
  editingLabel.value = ''
}

function handleDelete(id: string) {
  if (editingId.value === id)
    cancelEdit()
  emit('remove', id)
}

function openMenu(event: MouseEvent, item: MarkerItem) {
  menuTarget.value = item
  const rect = (event.currentTarget as HTMLElement | null)?.getBoundingClientRect()
  menuPosition.value = rect
    ? { x: rect.left, y: rect.bottom + 4 }
    : { x: event.clientX, y: event.clientY }
  menuOpen.value = true
}

const menuGroups = computed<ActionMenuGroup[]>(() => {
  const target = menuTarget.value
  if (!target)
    return []

  return [
    [
      {
        id: 'set-in',
        label: '设为起点（入）',
        leading: actionIcon(I.TIMER),
        onSelect: () => emit('setStart', target.id),
      },
      {
        id: 'set-out',
        label: '设为出点（出）',
        leading: actionIcon(I.TIMER),
        onSelect: () => emit('setEnd', target.id),
      },
      ...(hasMarkerRange(target)
        ? [{
            id: 'clear-out',
            label: '清除出点',
            leading: actionIcon(I.RESET_ALL),
            onSelect: () => emit('clearEnd', target.id),
          }]
        : []),
      {
        id: 'rename',
        label: '修改备注',
        leading: actionIcon(I.RENAME),
        onSelect: () => startEdit(target),
      },
    ],
    [
      {
        id: 'delete',
        label: '删除打点',
        leading: actionIcon(I.DELETE),
        tone: 'destructive',
        onSelect: () => handleDelete(target.id),
      },
    ],
  ]
})
</script>
