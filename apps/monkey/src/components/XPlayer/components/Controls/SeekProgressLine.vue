<template>
  <div
    aria-hidden="true"
    data-seek-progress-line
    :class="[
      styles.root,
      visible ? 'opacity-100' : 'opacity-0',
    ]"
  >
    <div
      :class="styles.fill"
      :style="{ transform: `scaleX(${progressRatio})` }"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { usePlayerContext } from '@/components/XPlayer/hooks/usePlayerProvide'
import { clsx } from '@/utils/clsx'

const styles = clsx({
  root: [
    'pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[3px] overflow-hidden bg-white/20',
    'transition-opacity duration-200 ease-[var(--ui-ease-standard)]',
  ],
  fill: 'bg-primary h-full w-full origin-left transition-transform duration-100 ease-[var(--ui-ease-settle)]',
})

const { controls, hud, playerCore } = usePlayerContext()

const duration = computed(() => playerCore.value?.duration || 0)
const currentTime = computed(() => playerCore.value?.currentTime || 0)
const progressRatio = computed(() =>
  duration.value > 0
    ? Math.min(1, Math.max(0, currentTime.value / duration.value))
    : 0,
)
const visible = computed(() =>
  !controls.visible.value && Boolean(hud?.seekIndicatorVisible.value) && duration.value > 0,
)
</script>
