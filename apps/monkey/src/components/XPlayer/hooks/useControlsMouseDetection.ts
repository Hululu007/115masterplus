import type { Ref } from 'vue'
import { useMouseInElement } from '@vueuse/core'
import { onUnmounted, watch } from 'vue'
import { usePlayerContext } from './usePlayerProvide'

/**
 * 控制栏鼠标检测 Hook
 */
export function useControlsMouseDetection(elementRef: Ref<HTMLElement | null>) {
  const { controls } = usePlayerContext()
  const token = Symbol('controls-hover')

  const { isOutside } = useMouseInElement(elementRef)

  const setHovered = (hovered: boolean) => {
    if (hovered) {
      if (controls.enterHover)
        controls.enterHover(token)
      else
        controls.setHovering(true)
      return
    }
    if (controls.leaveHover)
      controls.leaveHover(token)
    else
      controls.setHovering(false)
  }

  watch([isOutside, controls.visible], ([outside, visible], _, onCleanup) => {
    if (!outside && visible) {
      setHovered(true)

      onCleanup(() => {
        setHovered(false)
      })
    }
    else {
      setHovered(false)
    }
  })

  onUnmounted(() => {
    setHovered(false)
  })

  return {
    isOutside,
  }
}
