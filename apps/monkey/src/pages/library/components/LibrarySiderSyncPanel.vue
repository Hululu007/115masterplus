<template>
  <!-- 底部网盘索引与元数据刮削控制 -->
  <div class="mb-2.5 flex shrink-0 flex-col gap-2.5">
    <!-- 网盘索引分组（增量同步 + 全量同步） -->
    <div class="flex flex-col gap-1">
      <div class="text-base-content/55 flex items-center justify-between px-1 text-[11px]">
        <span>{{ t('sider.driveIndex') }}</span>
        <span v-if="store.indexing" class="text-primary tabular-nums">
          {{ t('sider.syncing', { fetched: store.indexProgress.fetched, total: store.indexProgress.total || '...' }) }}
        </span>
        <span v-else class="inline-flex items-center gap-1 tabular-nums">
          <span
            :title="store.hideAdVideos && store.adEntryCount > 0 ? `共索引 ${store.entries.length} 部，已隐藏 ${store.adEntryCount} 部疑似广告` : undefined"
          >
            {{ t('common.worksCount', { n: store.totalVisibleEntryCount }) }}
          </span>
          <Tooltip placement="right">
            <template #content>
              <div v-if="libraryDurationStats" class="flex w-72 flex-col gap-2 p-1 text-left text-xs leading-relaxed">
                <div class="flex items-center justify-between gap-4 border-b border-white/10 pb-1.5 text-[13px] font-medium">
                  <span>{{ t('sider.durationTitle') }}</span>
                  <span class="tabular-nums">{{ libraryDurationStats.totalLabel }}</span>
                </div>
                <div
                  v-for="item in libraryDurationStats.categories"
                  :key="item.key"
                  class="flex items-center justify-between gap-4 text-xs opacity-85"
                >
                  <span>{{ item.label }} ({{ item.count }})</span>
                  <span class="tabular-nums">{{ item.durationLabel }}</span>
                </div>
                <div class="flex flex-col items-start gap-1 border-t border-white/10 pt-2 text-left">
                  <div class="flex items-baseline gap-2">
                    <span class="text-[11px] opacity-65">{{ t('sider.personaLabel') }}</span>
                    <span class="text-warning text-sm font-semibold tracking-wide">
                      {{ libraryDurationStats.persona.title }}
                    </span>
                  </div>
                  <p class="text-left text-xs leading-relaxed opacity-90">
                    {{ libraryDurationStats.persona.tagline }}
                  </p>
                </div>
                <p v-if="libraryDurationStats.missingCount > 0" class="border-t border-white/10 pt-1.5 text-left text-[11px] opacity-60">
                  {{ t('sider.durationMissing', { n: libraryDurationStats.missingCount }) }}
                </p>
              </div>
              <div v-else class="p-1 text-xs">
                {{ t('sider.durationTitle') }}
              </div>
            </template>
            <button
              type="button"
              class="text-base-content/45 hover:text-base-content inline-flex items-center justify-center rounded-full transition-colors"
              :aria-label="t('sider.durationAria')"
              @mouseenter="durationTooltipOpened = true"
              @focus="durationTooltipOpened = true"
            >
              <Icon :name="I.ABOUT_LIGHT" size="custom" class="size-3" />
            </button>
          </Tooltip>
        </span>
      </div>

      <div class="grid grid-cols-2 gap-1">
        <Tooltip placement="right">
          <template #content>
            <span class="block max-w-56 text-left leading-relaxed">
              {{ t('sider.syncIncrementalTip') }}
            </span>
          </template>
          <Button
            variant="ghost"
            size="xs"
            class="bg-base-content/4 hover:bg-base-content/8 h-8 w-full justify-center gap-1.5 rounded-xl px-2 text-xs font-normal"
            :disabled="store.indexing"
            @click="store.syncIndex('incremental')"
          >
            <Icon
              :name="I.RESTART_LIGHT"
              size="xs"
              class="shrink-0"
              :class="store.indexing && store.indexProgress.mode === 'incremental' && 'animate-spin'"
            />
            <span>{{ t('sider.syncIncremental') }}</span>
          </Button>
        </Tooltip>

        <Tooltip placement="right">
          <template #content>
            <span class="block max-w-56 text-left leading-relaxed">
              {{ t('sider.syncFullTip') }}
            </span>
          </template>
          <Button
            variant="ghost"
            size="xs"
            class="bg-base-content/4 hover:bg-base-content/8 h-8 w-full justify-center gap-1.5 rounded-xl px-2 text-xs font-normal"
            :disabled="store.indexing"
            @click="store.syncIndex('full')"
          >
            <Icon
              :name="I.RESET_ALL_LIGHT"
              size="xs"
              class="shrink-0"
              :class="store.indexing && store.indexProgress.mode === 'full' && 'animate-spin'"
            />
            <span>{{ t('sider.syncFull') }}</span>
          </Button>
        </Tooltip>
      </div>

      <Button
        variant="ghost"
        size="xs"
        class="h-7 w-full justify-between rounded-xl px-2.5 text-[11px] font-normal transition-colors"
        :class="isCleanupActive
          ? 'bg-[#18181B] font-semibold text-[#F4F4F5] hover:bg-[#18181B]'
          : 'bg-base-content/4 hover:bg-base-content/8 text-base-content/75'"
        :title="t('nav.cleanupTitle')"
        @click="openCleanupPage"
      >
        <span class="flex items-center gap-1.5">
          <Icon
            :name="I.DELETE_LIGHT"
            size="xs"
            :filled="isCleanupActive"
            class="shrink-0"
            :class="isCleanupActive ? 'text-[#B6F508]' : ''"
          />
          <span>{{ t('nav.cleanup') }}</span>
        </span>
        <span
          v-if="duplicateGroupCount > 0"
          class="font-medium tabular-nums"
          :class="isCleanupActive ? 'text-[#B6F508]' : 'text-base-content/65'"
        >
          {{ duplicateGroupCount }}
        </span>
      </Button>

      <Tooltip placement="right">
        <template #content>
          <span class="block max-w-56 text-left leading-relaxed">
            {{ t('sider.importReplacedTip') }}
          </span>
        </template>
        <Button
          variant="ghost"
          size="xs"
          class="bg-base-content/4 hover:bg-base-content/8 text-base-content/75 h-7 w-full justify-start gap-1.5 rounded-xl px-2.5 text-[11px] font-normal"
          :disabled="store.indexing || importingLedger"
          @click="triggerImportLedger"
        >
          <Icon :name="I.FOLDER_OPEN_LIGHT" size="xs" class="shrink-0" />
          <span class="truncate">{{ t('sider.importReplaced') }}</span>
        </Button>
      </Tooltip>
      <input
        ref="ledgerInputRef"
        type="file"
        accept=".json,application/json"
        class="hidden"
        @change="handleImportLedgerFile"
      >

      <Button
        variant="ghost"
        size="xs"
        class="bg-base-content/4 hover:bg-error/15 text-base-content/70 hover:text-error h-7 w-full justify-between rounded-xl px-2.5 text-[11px] font-normal transition-colors"
        :disabled="emptyingRecycleBin"
        title="清空 115 网盘回收站（彻底删除，按账号设置校验安全密码）"
        @click="emptyRecycleBin"
      >
        <span class="flex items-center gap-1.5">
          <Icon
            :name="emptyingRecycleBin ? I.LOADING : I.DELETE_LIGHT"
            size="xs"
            class="shrink-0"
            :class="emptyingRecycleBin ? 'animate-spin' : ''"
          />
          <span>{{ emptyingRecycleBin ? '正在清空回收站...' : '清空回收站' }}</span>
        </span>
      </Button>
    </div>

    <!-- 元数据刮削分组（后台刮削 + 重试未命中） -->
    <div class="flex flex-col gap-1">
      <div
        class="text-base-content/60 flex items-center justify-between px-1 text-[11px]"
        :title="t('sider.scrapedTitle', { scraped: store.scrapedCount, total: store.totalVisibleEntryCount, pending: store.bgScrapePendingCount, missed: store.missedScrapeCount })"
      >
        <span class="tabular-nums">{{ t('sider.scrapedSummary', { scraped: store.scrapedCount, total: store.totalVisibleEntryCount }) }}</span>
        <span v-if="store.bgScrapeState === 'circuit_open'" class="text-warning">
          {{ t('sider.circuitOpen') }}
        </span>
        <span v-else-if="store.scrapingCount > 0" class="text-primary tabular-nums">
          {{ t('sider.scraping', { n: store.scrapingCount }) }}
        </span>
        <span v-else-if="scrapedPercentText" class="tabular-nums">
          {{ scrapedPercentText }}
        </span>
      </div>

      <div
        v-if="store.bgScrapePendingCount > 0 || store.bgScrapeState === 'running' || store.bgScrapeState === 'circuit_open' || store.missedScrapeCount > 0"
        class="flex items-center gap-1"
      >
        <template v-if="store.bgScrapePendingCount > 0 || store.bgScrapeState === 'running' || store.bgScrapeState === 'circuit_open'">
          <Tooltip v-if="store.bgScrapeState === 'running'" placement="right">
            <template #content>
              <span class="block max-w-56 text-left leading-relaxed">
                {{ t('sider.pauseScrapeTip') }}
              </span>
            </template>
            <Button
              variant="ghost"
              size="sm"
              class="bg-base-content/4 hover:bg-base-content/8 text-primary h-8 min-w-0 flex-1 justify-start gap-2 rounded-xl px-2.5 text-xs font-normal"
              @click="store.pauseBackgroundScrape()"
            >
              <Icon :name="I.PAUSE_LIGHT" size="xs" class="shrink-0" />
              <span class="truncate tabular-nums">{{ t('sider.pauseScrape', { n: store.bgScrapePendingCount }) }}</span>
            </Button>
          </Tooltip>

          <Tooltip v-else placement="right">
            <template #content>
              <span class="block max-w-56 text-left leading-relaxed">
                {{
                  store.bgScrapeReason
                    ? `${store.bgScrapeReason}`
                    : t('sider.bgScrapeTip')
                }}
              </span>
            </template>
            <Button
              variant="ghost"
              size="sm"
              class="bg-base-content/4 hover:bg-base-content/8 h-8 min-w-0 flex-1 justify-start gap-2 rounded-xl px-2.5 text-xs font-normal"
              :class="store.bgScrapeState === 'circuit_open' ? 'text-warning' : ''"
              @click="store.startBackgroundScrape()"
            >
              <Icon :name="I.PLAY_LIGHT" size="xs" class="shrink-0" />
              <span class="truncate tabular-nums">
                {{ store.bgScrapeState === 'paused' || store.bgScrapeState === 'circuit_open' ? t('sider.resumeScrape', { n: store.bgScrapePendingCount }) : t('sider.bgScrape', { n: store.bgScrapePendingCount }) }}
              </span>
            </Button>
          </Tooltip>

          <Tooltip v-if="store.missedScrapeCount > 0" placement="right">
            <template #content>
              <span class="block max-w-56 text-left leading-relaxed">
                {{ t('sider.retryTip', { n: store.missedScrapeCount }) }}
              </span>
            </template>
            <Button
              variant="ghost"
              size="xs"
              class="bg-base-content/4 hover:bg-base-content/8 text-base-content/70 hover:text-base-content h-8 shrink-0 rounded-xl px-2 text-xs font-normal tabular-nums"
              :disabled="store.bgScrapeState === 'running'"
              @click="store.retryMissedScrapes()"
            >
              {{ t('sider.retryShort', { n: store.missedScrapeCount }) }}
            </Button>
          </Tooltip>
        </template>

        <Tooltip v-else placement="right">
          <template #content>
            <span class="block max-w-56 text-left leading-relaxed">
              {{ t('sider.retryTip', { n: store.missedScrapeCount }) }}
            </span>
          </template>
          <Button
            variant="ghost"
            size="sm"
            class="bg-base-content/4 hover:bg-base-content/8 h-8 min-w-0 flex-1 justify-start gap-2 rounded-xl px-2.5 text-xs font-normal"
            @click="store.retryMissedScrapes()"
          >
            <Icon :name="I.RESTART_LIGHT" size="xs" class="shrink-0" />
            <span class="truncate tabular-nums">{{ t('sider.retryFull', { n: store.missedScrapeCount }) }}</span>
          </Button>
        </Tooltip>
      </div>

      <p
        v-if="store.bgScrapeState === 'circuit_open' && store.bgScrapeReason"
        class="text-warning/85 line-clamp-2 px-1 text-[10px] leading-snug"
        :title="store.bgScrapeReason"
      >
        {{ store.bgScrapeReason }}
      </p>
    </div>
  </div>

  <!-- 网盘容量空间条 -->
  <div
    v-show="spaceInfo.state?.state === true"
    class="mb-2 flex shrink-0 flex-col gap-1 px-1"
  >
    <div class="text-base-content/55 flex items-baseline justify-between text-[11px] tabular-nums">
      <span class="text-base-content/80 font-medium">
        {{ format.fileSize(spaceInfo?.state?.data?.space_info?.all_use?.size ?? 0) }}
      </span>
      <span>{{ format.fileSize(spaceInfo?.state?.data?.space_info?.all_total?.size ?? 0) }}</span>
    </div>
    <progress
      class="progress progress-xs progress-primary w-full"
      :max="100"
      :value="spacePercent"
    />
  </div>
</template>

<script setup lang="ts">
import { Button, Tooltip } from '@115master/ui'
import { format } from '@115master/utils'
import { computed, shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useToast } from '@/components'
import { t } from '@/i18n'
import { I, Icon } from '@/icons'
import { useDriveSpaceInfoStore } from '@/store/driveSpaceInfo'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { useEmptyRecycleBin } from '../useEmptyRecycleBin'
import { buildLibraryDurationStats } from './durationStats'

const route = useRoute()
const router = useRouter()
const store = useMediaLibraryStore()
const spaceInfo = useDriveSpaceInfoStore()
const toast = useToast()
const { emptyingRecycleBin, emptyRecycleBin } = useEmptyRecycleBin()
const ledgerInputRef = shallowRef<HTMLInputElement | null>(null)
const importingLedger = shallowRef(false)

function triggerImportLedger() {
  ledgerInputRef.value?.click()
}

async function handleImportLedgerFile(event: Event) {
  const input = event.target as HTMLInputElement | null
  const file = input?.files?.[0]
  if (input)
    input.value = ''
  if (!file)
    return

  importingLedger.value = true
  try {
    const text = await file.text()
    const parsed = JSON.parse(text) as unknown
    const summary = await store.importReplacedMigrations(parsed)
    if (summary.migratedPairsCount === 0) {
      toast.info(t('sider.importReplacedEmpty'))
      return
    }
    toast.success(t('sider.importReplacedSuccess', {
      pairs: summary.migratedPairsCount,
      mtimes: summary.preservedMtimeCount,
      keys: summary.migratedLocalKeysCount + summary.migratedCoversCount,
    }))
  }
  catch {
    toast.error(t('sider.importReplacedError'))
  }
  finally {
    importingLedger.value = false
  }
}

const isCleanupActive = computed(() => route.name === 'library-cleanup')
const duplicateGroupCount = computed(() => store.duplicateGroups.length)

function openCleanupPage() {
  store.setTagRailOpen(false)
  if (route.name !== 'library-cleanup')
    void router.push({ name: 'library-cleanup' })
}

const scrapedPercentText = computed(() => {
  const total = store.totalVisibleEntryCount
  if (total <= 0)
    return ''
  const scraped = store.scrapedCount
  if (scraped <= 0)
    return '0%'
  if (scraped >= total)
    return '100%'
  const clamped = Math.min(99.9, Math.max(0.1, (scraped / total) * 100))
  return `${Number(clamped.toFixed(1))}%`
})

const spacePercent = computed(() => {
  const allUse = spaceInfo?.state?.data?.space_info?.all_use?.size ?? 0
  const allTotal = spaceInfo?.state?.data?.space_info?.all_total?.size ?? 1
  return Number((allUse / allTotal * 100).toFixed(2))
})

const durationTooltipOpened = shallowRef(false)
const libraryDurationStats = computed(() =>
  durationTooltipOpened.value
    ? buildLibraryDurationStats(store.entries, store.customSections)
    : null,
)
</script>
