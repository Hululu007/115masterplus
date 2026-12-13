<template>
  <div :class="styles.container">
    <!-- 网速指示（如有）：AvPlayer / Hls 内核均提供 bandwidth 统计 -->
    <div
      v-if="(playerCore?.stats?.bandwidth ?? 0) > 0"
      :class="styles.speed"
    >
      {{ Math.round((playerCore?.stats?.bandwidth ?? 0) / 1024 / 1024 * 100) / 100 }} Mbps/s
    </div>

    <!-- 底部线性进度条：循环滚动，最小化对画面的遮挡 -->
    <div :class="styles.track">
      <div :class="styles.bar" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { usePlayerContext } from '@/components/XPlayer/hooks/usePlayerProvide'
import { clsx } from '@/utils/clsx'

/** 样式抽象 */
const styles = clsx({
  container:
    'pointer-events-none absolute inset-x-0 bottom-0 z-30 flex flex-col items-end gap-1',
  track:
    'h-[2px] w-full overflow-hidden bg-white/15',
  bar:
    'app-animate-loading-sweep h-full w-1/4 rounded-full bg-white/90 shadow-[0_0_4px_rgba(0,0,0,0.35)]',
  speed:
    'app-font-time rounded-full bg-black/55 px-2.5 py-0.5 text-xs font-medium text-white/85 shadow-sm backdrop-blur-sm',
})

const { playerCore } = usePlayerContext()
</script>
