<template>
  <div
    ref="maskRef"
    :class="[styles.mask, controls.visible.value ? 'cursor-pointer' : 'cursor-none']"
    @click.self="handleClick"
    @dblclick.self="handleDoubleClick"
    @contextmenu.prevent="contextMenu.handleContextMenu"
  >
    <slot />
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, shallowRef } from 'vue'
import { usePlayerContext } from '@/components/XPlayer/hooks/usePlayerProvide'
import { clsx } from '@/utils/clsx'

const styles = clsx({
  mask: 'absolute inset-0 z-0',
})

const {
  controls,
  fullscreen,
  playerCore: player,
  popupManager,
  contextMenu,
} = usePlayerContext()

const maskRef = shallowRef<HTMLDivElement>()

/** 处理单击事件 */
function handleClick() {
  player.value?.togglePlay()
}

/** 处理双击事件 */
function handleDoubleClick() {
  fullscreen.toggleFullscreen()
}

onMounted(() => {
  popupManager?.addDisabledBubblingElement(maskRef.value!)
})

onUnmounted(() => {
  popupManager?.removeDisabledBubblingElement(maskRef.value!)
})
</script>
