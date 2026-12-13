<template>
  <div
    ref="controlHeaderRef"
    :aria-hidden="!show"
    :class="[
      styles.root,
      show ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0',
    ]"
  >
    <div :class="styles.bg" />
    <div
      :class="[
        styles.content.root,
      ]"
    >
      <slot name="left" />
      <slot name="right" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { useControlsMouseDetection } from '@/components/XPlayer/hooks/useControlsMouseDetection'
import { usePlayerContext } from '@/components/XPlayer/hooks/usePlayerProvide'
import { clsx } from '@/utils/clsx'

/** 插槽 */
defineSlots<{
  /** 头部左侧插槽 */
  left: () => void
  /** 头部右侧插槽 */
  right: () => void
}>()

const { controls } = usePlayerContext()

const styles = clsx({
  root: [
    'absolute inset-x-0 top-0 z-10',
    'transform-gpu transition-opacity duration-300 ease-[var(--ui-ease-standard)]',
  ],
  content: {
    root: 'relative flex items-start justify-between gap-4 px-5 pt-4 pb-5',
  },
  bg: [
    'absolute inset-0 bottom-[-140%]',
    'bg-[linear-gradient(to_bottom,rgba(0,0,0,0.78)_0%,rgba(0,0,0,0.42)_48%,rgba(0,0,0,0.14)_78%,rgba(0,0,0,0)_100%)]',
    'pointer-events-none',
  ],
})

const controlHeaderRef = shallowRef<HTMLDivElement | null>(null)

useControlsMouseDetection(controlHeaderRef)

/** 显示/隐藏控制栏 */
const show = computed(() => {
  return controls.visible.value
})
</script>
