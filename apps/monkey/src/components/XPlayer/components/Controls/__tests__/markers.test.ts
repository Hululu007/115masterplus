// @vitest-environment jsdom

import type { MarkerItem, MarkerStorageMode } from '@/components/XPlayer/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, ref } from 'vue'
import MarkersButton from '../MarkersButton.vue'
import ProgressBar from '../ProgressBar.vue'

const apps: ReturnType<typeof createApp>[] = []

const state = vi.hoisted(() => {
  const mockHandleBarWrapperMouseDown = vi.fn()
  const mockSeekTo = vi.fn()
  const mockAddAtCurrentTime = vi.fn()
  const mockMarkInAtCurrentTime = vi.fn()
  const mockMarkOutAtCurrentTime = vi.fn()
  const mockSetMarkerStartAtCurrentTime = vi.fn()
  const mockSetMarkerEndAtCurrentTime = vi.fn()
  const mockClearMarkerEnd = vi.fn()
  const mockToggleSegmentOnlyMode = vi.fn()
  const mockDismissQuickRename = vi.fn()
  const mockSeekPrev = vi.fn()
  const mockSeekNext = vi.fn()
  const mockUpdate = vi.fn()
  const mockRemove = vi.fn()

  return {
    mockHandleBarWrapperMouseDown,
    mockSeekTo,
    mockAddAtCurrentTime,
    mockMarkInAtCurrentTime,
    mockMarkOutAtCurrentTime,
    mockSetMarkerStartAtCurrentTime,
    mockSetMarkerEndAtCurrentTime,
    mockClearMarkerEnd,
    mockToggleSegmentOnlyMode,
    mockDismissQuickRename,
    mockSeekPrev,
    mockSeekNext,
    mockUpdate,
    mockRemove,
  }
})

const durationRef = ref(100)
const markersListRef = ref<MarkerItem[]>([])
const storageModeRef = ref<MarkerStorageMode>('local')
const segmentOnlyModeRef = ref(false)
const quickRenameMarkerRef = ref<MarkerItem | null>(null)
const previewTimeRef = ref(0)
const previewProgressRef = ref(0)
const isPreviewVisibleRef = ref(false)
const canplayRef = ref(true)
const progressBarWrapperRef = ref<HTMLDivElement | null>(null)

vi.mock('@/components/XPlayer/hooks/usePlayerProvide', () => ({
  usePlayerContext: () => ({
    rootProps: {
      onThumbnailRequest: undefined,
    },
    source: {
      list: ref([]),
    },
    progressBar: {
      duration: durationRef,
      progressBarWrapperRef,
      progressBarWidth: ref(1000),
      progressValue: ref(20),
      isDragging: ref(false),
      dragProgress: ref(0),
      previewTime: previewTimeRef,
      previewProgress: previewProgressRef,
      isPreviewVisible: isPreviewVisibleRef,
      isLongPressDragging: ref(false),
      handleBarWrapperMouseDown: state.mockHandleBarWrapperMouseDown,
      handleBarWrapperMouseEnter: vi.fn(),
      handleBarWrapperMouseMoveWithThrottle: vi.fn(),
      handleBarWrapperMouseLeave: vi.fn(),
      setThumbnailRef: vi.fn(),
    },
    playerCore: ref({
      canplay: canplayRef.value,
      currentTime: 20,
      duration: durationRef.value,
      seek: vi.fn(),
    }),
    markers: {
      list: markersListRef,
      storageMode: storageModeRef,
      segmentOnlyMode: segmentOnlyModeRef,
      quickRenameMarker: quickRenameMarkerRef,
      dismissQuickRename: () => {
        quickRenameMarkerRef.value = null
        state.mockDismissQuickRename()
      },
      segments: ref([]),
      addAtCurrentTime: state.mockAddAtCurrentTime,
      markInAtCurrentTime: state.mockMarkInAtCurrentTime,
      markOutAtCurrentTime: state.mockMarkOutAtCurrentTime,
      setMarkerStartAtCurrentTime: state.mockSetMarkerStartAtCurrentTime,
      setMarkerEndAtCurrentTime: state.mockSetMarkerEndAtCurrentTime,
      clearMarkerEnd: state.mockClearMarkerEnd,
      toggleSegmentOnlyMode: state.mockToggleSegmentOnlyMode,
      seekTo: state.mockSeekTo,
      seekPrev: state.mockSeekPrev,
      seekNext: state.mockSeekNext,
      update: state.mockUpdate,
      remove: state.mockRemove,
    },
    controls: {
      enterHover: vi.fn(),
      leaveHover: vi.fn(),
      setHovering: vi.fn(),
    },
    shortcuts: {
      getShortcutsTip: vi.fn((key: string) => `(${key})`),
      recordState: { isRecording: ref(false) },
    },
    popupManager: {
      registerPopup: vi.fn(),
      unregisterPopup: vi.fn(),
      setPopupVisible: vi.fn(),
    },
  }),
}))

vi.mock('@/components/XPlayer/hooks/usePortal', () => ({
  usePortal: () => ({
    container: ref(undefined),
  }),
}))

describe('progressBar 打点刻度', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    durationRef.value = 100
    markersListRef.value = []
    quickRenameMarkerRef.value = null
    previewTimeRef.value = 0
    previewProgressRef.value = 0
    isPreviewVisibleRef.value = false
    canplayRef.value = true
  })

  afterEach(() => {
    apps.splice(0).forEach(app => app.unmount())
    document.body.innerHTML = ''
  })

  it('有打点时渲染刻度及其位置，仅命名打点悬停显示名称 tips', async () => {
    durationRef.value = 200
    markersListRef.value = [
      { id: 'm1', time: 50, label: '第一幕' },
      { id: 'm2', time: 150, label: '   ' },
    ]

    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp(ProgressBar)
    app.mount(host)
    apps.push(app)
    await nextTick()

    const ticks = host.querySelectorAll<HTMLElement>('[data-marker-tick]')
    expect(ticks.length).toBe(2)

    // 50 / 200 = 25%，有命名时显示名称 title 与悬停 tips
    expect(ticks[0].style.left).toBe('25%')
    expect(ticks[0].getAttribute('title')).toBe('第一幕')

    // 150 / 200 = 75%，默认未命名时不显示任何 title / tips
    expect(ticks[1].style.left).toBe('75%')
    expect(ticks[1].getAttribute('title')).toBeNull()

    // 悬停已命名打点 → 自动展开预览浮层并显示 [data-marker-tip]
    ticks[0].dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
    await nextTick()
    expect(isPreviewVisibleRef.value).toBe(true)
    expect(previewTimeRef.value).toBe(50)
    expect(previewProgressRef.value).toBe(25)
    const tip = host.querySelector<HTMLElement>('[data-marker-tip]')
    expect(tip?.textContent?.trim()).toBe('第一幕')
    expect(tip?.parentElement?.parentElement?.style.display).not.toBe('none')

    // 移出后消失
    ticks[0].dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }))
    await nextTick()
    expect(host.querySelector('[data-marker-tip]')).toBeNull()

    // 悬停未命名打点 → 不显示 [data-marker-tip]
    ticks[1].dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
    await nextTick()
    expect(host.querySelector('[data-marker-tip]')).toBeNull()
  })

  it('duration 为 0 或未知时不渲染刻度', async () => {
    durationRef.value = 0
    markersListRef.value = [
      { id: 'm1', time: 50, label: '第一幕' },
    ]

    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp(ProgressBar)
    app.mount(host)
    apps.push(app)
    await nextTick()

    const ticks = host.querySelectorAll<HTMLElement>('[data-marker-tick]')
    expect(ticks.length).toBe(0)
  })

  it('带出点的打点在进度条上渲染高亮区间与出点端点刻度，单点不渲染出点刻度', async () => {
    durationRef.value = 200
    markersListRef.value = [
      { id: 'm1', time: 20, endTime: 80, label: '高光区间' },
      { id: 'm2', time: 140, label: '单点' },
    ]

    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp(ProgressBar)
    app.mount(host)
    apps.push(app)
    await nextTick()

    const ranges = host.querySelectorAll<HTMLElement>('[data-marker-range]')
    expect(ranges.length).toBe(1)
    expect(ranges[0].style.left).toBe('10%')
    expect(ranges[0].style.width).toBe('30%')

    const outTicks = host.querySelectorAll<HTMLElement>('[data-marker-out-tick]')
    expect(outTicks.length).toBe(1)
    expect(outTicks[0].style.left).toBe('40%')
    expect(outTicks[0].dataset.markerId).toBe('m1')

    // 悬停在出入点区间内（50s 位于 [20, 80]）时，预览浮层也显示打点自定义标题
    previewTimeRef.value = 50
    previewProgressRef.value = 25
    isPreviewVisibleRef.value = true
    await nextTick()
    expect(host.querySelector('[data-marker-tip]')?.textContent?.trim()).toBe('高光区间')
  })

  it('打点后在对应位置显示快速命名浮窗，无操作 4.5s 后自动消失', async () => {
    vi.useFakeTimers()
    try {
      durationRef.value = 200
      quickRenameMarkerRef.value = { id: 'm1', time: 100, label: '' }

      const host = document.createElement('div')
      document.body.appendChild(host)
      const app = createApp(ProgressBar)
      app.mount(host)
      apps.push(app)
      await nextTick()

      const popover = host.querySelector<HTMLElement>('[data-marker-quick-rename]')
      expect(popover).not.toBeNull()
      expect(popover!.style.left).toBe('50%')

      vi.advanceTimersByTime(4800)
      await nextTick()
      expect(state.mockDismissQuickRename).toHaveBeenCalledTimes(1)
      expect(quickRenameMarkerRef.value).toBeNull()
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('快速命名浮窗输入名称并按 Enter 保存且阻止快捷键冒泡', async () => {
    durationRef.value = 200
    quickRenameMarkerRef.value = { id: 'm1', time: 40, label: '' }

    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp(ProgressBar)
    app.mount(host)
    apps.push(app)
    await nextTick()

    const parentKeySpy = vi.fn()
    host.addEventListener('keydown', parentKeySpy)

    const input = host.querySelector<HTMLInputElement>('[data-marker-quick-rename-input]')!
    input.value = '精彩片段'
    input.dispatchEvent(new Event('input'))
    await nextTick()

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await nextTick()

    expect(parentKeySpy).not.toHaveBeenCalled()
    expect(state.mockUpdate).toHaveBeenCalledWith('m1', { label: '精彩片段' })
    expect(state.mockDismissQuickRename).toHaveBeenCalledTimes(1)
  })

  it('快速命名浮窗聚焦输入框时暂停自动关闭，按 Esc 或失焦自动保存，点击关闭按钮不保存', async () => {
    vi.useFakeTimers()
    try {
      durationRef.value = 200
      quickRenameMarkerRef.value = { id: 'm1', time: 40, label: '' }

      const host = document.createElement('div')
      document.body.appendChild(host)
      const app = createApp(ProgressBar)
      app.mount(host)
      apps.push(app)
      await nextTick()

      const popover = host.querySelector<HTMLElement>('[data-marker-quick-rename]')!
      const input = host.querySelector<HTMLInputElement>('[data-marker-quick-rename-input]')!

      popover.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      vi.advanceTimersByTime(6000)
      await nextTick()

      expect(state.mockDismissQuickRename).not.toHaveBeenCalled()
      expect(host.querySelector('[data-marker-quick-rename]')).not.toBeNull()

      input.value = 'Esc自动保存'
      input.dispatchEvent(new Event('input'))
      await nextTick()
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await nextTick()

      expect(state.mockUpdate).toHaveBeenCalledWith('m1', { label: 'Esc自动保存' })
      expect(state.mockDismissQuickRename).toHaveBeenCalledTimes(1)

      // 重新打开，测试点击关闭按钮不保存
      state.mockUpdate.mockClear()
      state.mockDismissQuickRename.mockClear()
      quickRenameMarkerRef.value = { id: 'm1', time: 40, label: '' }
      await nextTick()

      const input2 = host.querySelector<HTMLInputElement>('[data-marker-quick-rename-input]')!
      input2.value = '放弃的内容'
      input2.dispatchEvent(new Event('input'))
      await nextTick()
      host.querySelector<HTMLButtonElement>('[data-marker-quick-rename-close]')!.click()
      await nextTick()

      expect(state.mockUpdate).not.toHaveBeenCalled()
      expect(state.mockDismissQuickRename).toHaveBeenCalledTimes(1)
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('点击刻度触发 seekTo，且 mousedown 阻止冒泡不触发进度条拖拽', async () => {
    const targetMarker: MarkerItem = { id: 'm1', time: 30, label: '测试点' }
    durationRef.value = 100
    markersListRef.value = [targetMarker]

    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp(ProgressBar)
    app.mount(host)
    apps.push(app)
    await nextTick()

    const tick = host.querySelector<HTMLElement>('[data-marker-tick]')
    expect(tick).not.toBeNull()

    /** 触发 mousedown 并检查不会调用进度条 wrapper 的 mousedown */
    const mouseDownEvent = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    tick!.dispatchEvent(mouseDownEvent)
    expect(state.mockHandleBarWrapperMouseDown).not.toHaveBeenCalled()

    /** 触发 click 跳转 */
    const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true })
    tick!.dispatchEvent(clickEvent)
    expect(state.mockSeekTo).toHaveBeenCalledWith(targetMarker)
  })
})

describe('markersButton 控制栏按钮及弹层列表', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    markersListRef.value = []
    segmentOnlyModeRef.value = false
    canplayRef.value = true
  })

  afterEach(() => {
    apps.splice(0).forEach(app => app.unmount())
    document.body.innerHTML = ''
  })

  it('点击控制栏打点按钮可打开弹层，无打点时显示空状态', async () => {
    markersListRef.value = []

    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp(MarkersButton)
    app.mount(host)
    apps.push(app)
    await nextTick()

    const triggerBtn = host.querySelector('button')
    expect(triggerBtn).not.toBeNull()
    triggerBtn!.click()
    await nextTick()

    expect(document.body.textContent).toContain('打点（入点）')
    expect(document.body.textContent).toContain('暂无打点')
  })

  it('点击顶部打点按钮触发 markInAtCurrentTime', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp(MarkersButton)
    app.mount(host)
    apps.push(app)
    await nextTick()

    const triggerBtn = host.querySelector('button')
    triggerBtn!.click()
    await nextTick()

    const addBtn = document.body.querySelector<HTMLButtonElement>('[data-marker-mark-in]')
    expect(addBtn).not.toBeNull()
    addBtn!.click()
    expect(state.mockMarkInAtCurrentTime).toHaveBeenCalledTimes(1)
  })

  it('展示打点列表、点击行跳转、行内修改备注（回车/Esc/失焦自动保存）与删除打点', async () => {
    const m1: MarkerItem = { id: 'm1', time: 75, label: '精彩镜头' }
    markersListRef.value = [m1]

    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp(MarkersButton)
    app.mount(host)
    apps.push(app)
    await nextTick()

    // 打开菜单
    host.querySelector('button')!.click()
    await nextTick()

    const itemRow = document.body.querySelector<HTMLElement>('[data-marker-item]')
    expect(itemRow).not.toBeNull()
    expect(itemRow?.textContent).toContain('1:15')
    expect(itemRow?.textContent).toContain('精彩镜头')

    // 1. 点击行触发跳转
    itemRow!.click()
    expect(state.mockSeekTo).toHaveBeenCalledWith(m1)

    /** 2. 点击编辑按钮开启行内输入框，且输入框获得焦点 */
    const editBtn = itemRow!.querySelector<HTMLButtonElement>('[data-marker-edit]')
    expect(editBtn).not.toBeNull()
    editBtn!.click()
    await nextTick()

    const input = itemRow!.querySelector<HTMLInputElement>('input')
    expect(input).not.toBeNull()
    expect(input?.value).toBe('精彩镜头')
    expect(document.activeElement).toBe(input)

    // 模拟输入新备注并按回车保存
    input!.value = '修改后的镜头'
    input!.dispatchEvent(new Event('input'))
    input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await nextTick()

    expect(state.mockUpdate).toHaveBeenCalledWith('m1', { label: '修改后的镜头' })

    /** 3. 测试按 Esc 自动保存改名，且弹层不关闭 */
    const reEditBtn = itemRow!.querySelector<HTMLButtonElement>('[data-marker-edit]')
    expect(reEditBtn).not.toBeNull()
    reEditBtn!.click()
    await nextTick()
    const inputForEsc = itemRow!.querySelector<HTMLInputElement>('input')
    expect(inputForEsc).not.toBeNull()
    inputForEsc!.value = 'Esc自动保存文字'
    inputForEsc!.dispatchEvent(new Event('input'))
    inputForEsc!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(itemRow!.querySelector('input')).toBeNull()
    expect(document.body.querySelector('[data-marker-item]')).not.toBeNull()
    expect(state.mockUpdate).toHaveBeenCalledWith('m1', { label: 'Esc自动保存文字' })

    /** 3b. 测试失焦自动保存 */
    itemRow!.querySelector<HTMLButtonElement>('[data-marker-edit]')!.click()
    await nextTick()
    const inputForBlur = itemRow!.querySelector<HTMLInputElement>('input')!
    inputForBlur.value = '失焦自动保存文字'
    inputForBlur.dispatchEvent(new Event('input'))
    inputForBlur.dispatchEvent(new FocusEvent('blur'))
    await nextTick()
    expect(itemRow!.querySelector('input')).toBeNull()
    expect(state.mockUpdate).toHaveBeenCalledWith('m1', { label: '失焦自动保存文字' })

    /** 4. 点击删除按钮触发 remove */
    const deleteBtn = document.body.querySelector<HTMLButtonElement>('[data-marker-delete]')
    expect(deleteBtn).not.toBeNull()
    deleteBtn!.click()
    expect(state.mockRemove).toHaveBeenCalledWith('m1')
  })

  it('输入框聚焦时按键不会向上冒泡触发播放器快捷键', async () => {
    markersListRef.value = [{ id: 'm1', time: 10, label: '测试' }]

    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp(MarkersButton)
    app.mount(host)
    apps.push(app)
    await nextTick()

    host.querySelector('button')!.click()
    await nextTick()

    const editBtn = document.body.querySelector<HTMLButtonElement>('[data-marker-edit]')
    editBtn!.click()
    await nextTick()

    const input = document.body.querySelector<HTMLInputElement>('[data-marker-item] input[type="text"]')
    expect(input).not.toBeNull()

    const spaceEvent = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
    const stopSpy = vi.spyOn(spaceEvent, 'stopPropagation')
    input!.dispatchEvent(spaceEvent)

    // 确认 @keydown.stop 已阻止冒泡
    expect(stopSpy).toHaveBeenCalled()
  })

  it('根据 storageMode 展示本地保存或 115 备注保存标签', async () => {
    storageModeRef.value = 'local'
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp(MarkersButton)
    app.mount(host)
    apps.push(app)
    await nextTick()

    host.querySelector('button')!.click()
    await nextTick()
    expect(document.body.textContent).toContain('本地保存')

    storageModeRef.value = 'file_desc'
    await nextTick()
    expect(document.body.textContent).toContain('115 备注保存')

    storageModeRef.value = 'local_truncated'
    await nextTick()
    expect(document.body.textContent).toContain('本地保存（备注已满）')
  })

  it('支持标记起点/出点、行内设入出点/清除出点及切换只播打点片段', async () => {
    markersListRef.value = [
      { id: 'm1', time: 30, endTime: 90, label: '区间点' },
    ]
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp(MarkersButton)
    app.mount(host)
    apps.push(app)
    await nextTick()

    host.querySelector('button')!.click()
    await nextTick()

    expect(document.body.textContent).toContain('0:30 - 1:30')

    document.body.querySelector<HTMLButtonElement>('[data-marker-mark-in]')!.click()
    expect(state.mockMarkInAtCurrentTime).toHaveBeenCalledTimes(1)

    document.body.querySelector<HTMLButtonElement>('[data-marker-mark-out]')!.click()
    expect(state.mockMarkOutAtCurrentTime).toHaveBeenCalledTimes(1)

    document.body.querySelector<HTMLButtonElement>('[data-marker-segment-toggle]')!.click()
    expect(state.mockToggleSegmentOnlyMode).toHaveBeenCalledTimes(1)

    document.body.querySelector<HTMLButtonElement>('[data-marker-set-in]')!.click()
    expect(state.mockSetMarkerStartAtCurrentTime).toHaveBeenCalledWith('m1')

    document.body.querySelector<HTMLButtonElement>('[data-marker-set-out]')!.click()
    expect(state.mockSetMarkerEndAtCurrentTime).toHaveBeenCalledWith('m1')

    document.body.querySelector<HTMLButtonElement>('[data-marker-clear-out]')!.click()
    expect(state.mockClearMarkerEnd).toHaveBeenCalledWith('m1')
  })
})
