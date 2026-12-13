<template>
  <div
    ref="rootRef"
    class="relative aspect-video w-full overflow-hidden bg-black/80"
  >
    <canvas
      v-show="loaded"
      ref="canvasRef"
      class="block size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
    />
    <div
      v-if="!loaded"
      class="text-base-content/35 flex size-full items-center justify-center"
    >
      <Icon :name="I.MARKER" class="size-5" />
    </div>
    <slot />
  </div>
</template>

<script setup lang="ts">
import type { ThumbnailRequest } from '@/components/XPlayer/types'
import { useIntersectionObserver } from '@vueuse/core'
import { onUnmounted, ref, shallowRef, watch } from 'vue'
import { I, Icon } from '@/icons'

const props = defineProps<{
  markerId: string
  time: number
  thumbnailsReady?: boolean
  onThumbnailRequest?: ThumbnailRequest
}>()

const rootRef = ref<HTMLElement>()
const canvasRef = ref<HTMLCanvasElement>()
const hasEntered = shallowRef(typeof IntersectionObserver === 'undefined')
const loaded = shallowRef(false)
let requestSeq = 0
let unmounted = false

useIntersectionObserver(
  rootRef,
  ([entry]) => {
    if (entry?.isIntersecting)
      hasEntered.value = true
  },
  { rootMargin: '120px 0px' },
)

onUnmounted(() => {
  unmounted = true
  requestSeq += 1
})

watch(
  [hasEntered, () => props.thumbnailsReady, () => props.time, () => props.onThumbnailRequest],
  async ([visible, ready, time, requestThumb]) => {
    if (!visible || !ready || !requestThumb)
      return

    const seq = ++requestSeq
    loaded.value = false
    try {
      const frame = await requestThumb({
        type: 'Must',
        time,
        isLast: true,
      })
      if (unmounted || seq !== requestSeq || !frame?.img)
        return
      const canvas = canvasRef.value
      if (!canvas)
        return
      const ctx = canvas.getContext('2d')
      if (!ctx)
        return
      canvas.width = frame.img.width
      canvas.height = frame.img.height
      ctx.drawImage(frame.img, 0, 0)
      loaded.value = true
    }
    catch {
      if (seq === requestSeq)
        loaded.value = false
    }
  },
  { immediate: true },
)
</script>
