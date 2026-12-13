import type { PlayerContext } from './usePlayerProvide'
import { useEventListener, useThrottleFn } from '@vueuse/core'
import { computed, onUnmounted, shallowRef, watch } from 'vue'
import { EVENTS } from '@/components/XPlayer/events'

/** 延迟显示控制栏时间 */
const DELAY_SHOW_CONTROLS_TIME = 150
/** 延迟隐藏控制栏时间 */
const DELAY_HIDE_CONTROLS_TIME = 1000
/** 控制栏鼠标移动节流时间 */
const ROOT_MOUSE_MOVE_THROTTLE_TIME = 200
/** 控制栏鼠标离开防抖时间 */
const ROOT_MOUSE_LEAVE_DEBOUNCE_TIME = 30
/** 控制栏锁定时间 */
const LOCK_CONTROLS_TIMEOUT = 1000

/** 控制栏 */
export function useControls(ctx: PlayerContext) {
  const mainRef = shallowRef<HTMLDivElement | null>(null)

  /** 控制栏是否显示 */
  const visible = shallowRef(true)

  /** 是否正在拖拽进度条 */
  const isDragging = shallowRef(false)

  /** 是否有弹窗打开 */
  const hasOpenPopup = shallowRef(false)

  /** 是否禁止鼠标离开控制栏 */
  const disabledHideOnMouseLeave = shallowRef(false)

  /** 控制栏区域 hover 状态（按组件实例隔离，避免多处检测互相覆盖） */
  const hoverSources = shallowRef<Set<symbol>>(new Set())
  const manualHovering = shallowRef(false)
  const isHovering = computed(() => manualHovering.value || hoverSources.value.size > 0)

  /** 是否处于暂停状态 */
  const isPaused = computed(() => Boolean(ctx.playerCore?.value?.paused))

  /** 是否禁止自动隐藏控制栏（暂停、hover 优先，其次是拖拽和弹窗） */
  const disabledAutoHide = computed(
    () => isPaused.value
      || isHovering.value
      || isDragging.value
      || hasOpenPopup.value
      || ctx.rootPropsVm.showPlaylist.value,
  )

  /** 延迟显示控制栏计时器 */
  let showControlsTimer: number | null = null

  /** 隐藏控制栏计时器 */
  let hideControlsTimer: number | null = null

  /** 鼠标离开延迟隐藏计时器 */
  let leaveHideTimer: number | null = null

  /** 控制栏离开隐藏锁定计时器 */
  let hideControlsLeaveLockTimer: number | null = null

  /** 控制栏高度 */
  const controlsMainHeight = computed(() => {
    return mainRef.value?.offsetHeight
  })

  /** 是否显示遮罩层 */
  const isMaskVisible = computed(
    () => [
      isHovering.value,
      hasOpenPopup.value,
    ].some(Boolean),
  )

  /** 清除延迟显示控制栏计时器 */
  const stopShowControlsTimer = () => {
    if (showControlsTimer) {
      clearTimeout(showControlsTimer)
      showControlsTimer = null
    }
  }

  /** 显示控制栏 */
  const show = () => {
    stopShowControlsTimer()
    visible.value = true
  }

  /** 隐藏控制栏 */
  const hide = () => {
    stopShowControlsTimer()
    visible.value = false
  }

  /** 清除隐藏控制栏计时器 */
  const stopAutoHideTimer = () => {
    if (hideControlsTimer) {
      clearTimeout(hideControlsTimer)
      hideControlsTimer = null
    }
  }

  /** 清除鼠标离开隐藏计时器 */
  const stopLeaveHideTimer = () => {
    if (leaveHideTimer) {
      clearTimeout(leaveHideTimer)
      leaveHideTimer = null
    }
  }

  /** 处理自动隐藏控制栏 */
  const handleAutoHide = () => {
    if (disabledAutoHide.value) {
      return
    }
    hide()
  }

  /** 延迟隐藏控制栏 */
  const startAutoHideTimer = () => {
    if (disabledAutoHide.value) {
      return
    }
    stopAutoHideTimer()
    hideControlsTimer = window.setTimeout(
      handleAutoHide,
      DELAY_HIDE_CONTROLS_TIME,
    )
  }

  watch(ctx.rootPropsVm.showPlaylist, (open) => {
    if (open) {
      show()
      stopAutoHideTimer()
      return
    }
    startAutoHideTimer()
  })

  /** 设置是否禁止鼠标离开控制栏 */
  const setDisabledHideOnMouseLeave = (value: boolean) => {
    disabledHideOnMouseLeave.value = value
  }

  /**
   * 锁定控制栏，在指定时间后自动解锁
   * @description
   * 1. 锁定期间，控制栏不会自动隐藏
   * 2. 锁定期间，鼠标离开控制栏不会触发隐藏
   * 3. 超时解锁后，恢复上锁前的状态
   * @param timeout 锁定时间，单位：毫秒
   */
  const lockControlsWithTimeoutUnlock = (timeout = LOCK_CONTROLS_TIMEOUT) => {
    if (hideControlsLeaveLockTimer) {
      clearTimeout(hideControlsLeaveLockTimer)
    }

    disabledHideOnMouseLeave.value = true
    stopAutoHideTimer()
    hideControlsLeaveLockTimer = window.setTimeout(() => {
      disabledHideOnMouseLeave.value = false
      startAutoHideTimer()
    }, timeout)
  }

  /** 显示控制栏并刷新自动隐藏计时器 */
  const revealOnActivity = () => {
    stopLeaveHideTimer()
    show()
    startAutoHideTimer()
  }

  /** 延迟显示控制栏（连续移动不重置计时，避免滑过播放器时永远不出现） */
  const scheduleRevealOnActivity = () => {
    stopLeaveHideTimer()
    if (showControlsTimer !== null)
      return
    showControlsTimer = window.setTimeout(() => {
      showControlsTimer = null
      revealOnActivity()
    }, DELAY_SHOW_CONTROLS_TIME)
  }

  /** 鼠标移动节流刷新 */
  const throttledRevealOnActivity = useThrottleFn(
    revealOnActivity,
    ROOT_MOUSE_MOVE_THROTTLE_TIME,
  )

  /** 鼠标进入或移动：控制栏隐藏时延迟显示，避免瞬时划过闪烁 */
  const handleRootPointerActive = () => {
    if (!visible.value) {
      scheduleRevealOnActivity()
      return
    }
    stopLeaveHideTimer()
    throttledRevealOnActivity()
  }

  /** 鼠标离开 */
  const handleRootMouseLeave = () => {
    stopShowControlsTimer()
    if (disabledHideOnMouseLeave.value || disabledAutoHide.value) {
      return
    }

    stopLeaveHideTimer()
    leaveHideTimer = window.setTimeout(() => {
      leaveHideTimer = null
      if (disabledHideOnMouseLeave.value || disabledAutoHide.value) {
        return
      }
      stopAutoHideTimer()
      hide()
    }, ROOT_MOUSE_LEAVE_DEBOUNCE_TIME)
  }

  /** 开始播放时立即隐藏控制栏（拖拽、弹窗或播放列表展开时除外） */
  const handlePlayStart = () => {
    if (isDragging.value || hasOpenPopup.value || ctx.rootPropsVm.showPlaylist.value)
      return
    stopShowControlsTimer()
    stopLeaveHideTimer()
    stopAutoHideTimer()
    hide()
  }

  /** 暂停或播放结束时立即显示并保持常显 */
  const handlePlayPause = () => {
    stopShowControlsTimer()
    stopLeaveHideTimer()
    stopAutoHideTimer()
    show()
  }

  // 监听控制栏高度
  watch([visible, controlsMainHeight], () => {
    if (!ctx.cssVar) {
      return
    }

    if (visible.value) {
      ctx.cssVar.safeAreaBottom.value = `${controlsMainHeight.value}px`
    }
    else {
      ctx.cssVar.safeAreaBottom.value = '0px'
    }
  })

  // 监听鼠标进入与移动事件
  useEventListener(ctx.refs.rootRef, 'mouseenter', handleRootPointerActive)
  useEventListener(ctx.refs.rootRef, 'pointerenter', handleRootPointerActive)
  useEventListener(ctx.refs.rootRef, 'mousemove', handleRootPointerActive)
  useEventListener(ctx.refs.rootRef, 'pointermove', handleRootPointerActive)
  useEventListener(ctx.refs.rootRef, 'mouseleave', handleRootMouseLeave)

  // 监听播放状态变化：开始播放立即隐藏，暂停/结束立即显示
  ctx.eventMitt?.on(EVENTS.PLAY, handlePlayStart)
  ctx.eventMitt?.on(EVENTS.PLAYING, handlePlayStart)
  ctx.eventMitt?.on(EVENTS.PAUSED, handlePlayPause)
  ctx.eventMitt?.on(EVENTS.ENDED, handlePlayPause)

  onUnmounted(() => {
    stopShowControlsTimer()
    stopAutoHideTimer()
    stopLeaveHideTimer()
    if (hideControlsLeaveLockTimer) {
      clearTimeout(hideControlsLeaveLockTimer)
      hideControlsLeaveLockTimer = null
    }
    ctx.eventMitt?.off(EVENTS.PLAY, handlePlayStart)
    ctx.eventMitt?.off(EVENTS.PLAYING, handlePlayStart)
    ctx.eventMitt?.off(EVENTS.PAUSED, handlePlayPause)
    ctx.eventMitt?.off(EVENTS.ENDED, handlePlayPause)
  })

  /** 标记指定区域进入 hover */
  const enterHover = (token: symbol) => {
    if (hoverSources.value.has(token))
      return
    const next = new Set(hoverSources.value)
    next.add(token)
    hoverSources.value = next
    stopLeaveHideTimer()
  }

  /** 标记指定区域离开 hover */
  const leaveHover = (token: symbol) => {
    if (!hoverSources.value.has(token))
      return
    const next = new Set(hoverSources.value)
    next.delete(token)
    hoverSources.value = next
    if (visible.value && !disabledAutoHide.value)
      startAutoHideTimer()
  }

  /** 设置 hover 状态 */
  const setHovering = (hovering: boolean) => {
    manualHovering.value = hovering
  }

  /** 设置拖拽状态 */
  const setDragging = (dragging: boolean) => {
    isDragging.value = dragging
  }

  /** 设置弹窗状态 */
  const setHasOpenPopup = (hasPopup: boolean) => {
    hasOpenPopup.value = hasPopup
  }

  return {
    visible,
    mainRef,
    disabledHideOnMouseLeave,
    disabledAutoHide,
    isHovering,
    isDragging,
    isMaskVisible,
    hasOpenPopup,
    show,
    hide,
    enterHover,
    leaveHover,
    setHovering,
    setDragging,
    setHasOpenPopup,
    setDisabledHideOnMouseLeave,
    lockControlsWithTimeoutUnlock,
    startAutoHideTimer,
    stopAutoHideTimer,
  }
}
