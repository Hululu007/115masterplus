// @vitest-environment jsdom

import type { PlayerContext } from '../usePlayerProvide'
import type { Events } from '@/components/XPlayer/events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick, ref } from 'vue'
import { EventMitt, EVENTS } from '@/components/XPlayer/events'
import { useControls } from '../useControls'

const apps: ReturnType<typeof createApp>[] = []

function mountControlsHost() {
  const rootEl = document.createElement('div')
  document.body.appendChild(rootEl)
  const rootRef = ref<HTMLElement | null>(rootEl)
  const showPlaylist = ref(false)
  const playerCore = ref<{ paused: boolean }>({ paused: false })
  const eventMitt = new EventMitt<Events>()
  let controls!: ReturnType<typeof useControls>
  let ctx!: PlayerContext

  const Host = defineComponent({
    setup() {
      ctx = {
        refs: { rootRef },
        rootPropsVm: { showPlaylist },
        playerCore,
        eventMitt,
      } as unknown as PlayerContext
      controls = useControls(ctx)
      return () => null
    },
  })

  const mountEl = document.createElement('div')
  document.body.appendChild(mountEl)
  const app = createApp(Host)
  app.mount(mountEl)
  apps.push(app)

  return { rootEl, controls, playerCore, eventMitt, ctx }
}

describe('useControls hover & visibility', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    apps.splice(0).forEach(app => app.unmount())
    document.body.innerHTML = ''
    vi.useRealTimers()
  })

  it('reveals hidden controls after hover delay and cancels when pointer leaves early', async () => {
    const { rootEl, controls } = mountControlsHost()
    await nextTick()

    // Initial move schedules auto-hide after 1000ms
    rootEl.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }))
    vi.advanceTimersByTime(1100)
    expect(controls.visible.value).toBe(false)

    // Brief pass-through cancelled by mouseleave before 150ms must not flash controls
    rootEl.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
    expect(controls.visible.value).toBe(false)
    vi.advanceTimersByTime(100)
    rootEl.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }))
    vi.advanceTimersByTime(200)
    expect(controls.visible.value).toBe(false)

    // Sustained hover reveals after 150ms
    rootEl.dispatchEvent(new Event('pointermove', { bubbles: true }))
    expect(controls.visible.value).toBe(false)
    vi.advanceTimersByTime(149)
    expect(controls.visible.value).toBe(false)
    vi.advanceTimersByTime(1)
    expect(controls.visible.value).toBe(true)

    // Auto-hides again after 1000ms idle
    vi.advanceTimersByTime(1000)
    expect(controls.visible.value).toBe(false)
  })

  it('hides immediately on PLAY / PLAYING unless dragging, popup, or playlist is open', async () => {
    const { controls, eventMitt, ctx } = mountControlsHost()
    await nextTick()

    expect(controls.visible.value).toBe(true)
    eventMitt.emit(EVENTS.PLAY, ctx)
    expect(controls.visible.value).toBe(false)

    controls.show()
    eventMitt.emit(EVENTS.PLAYING, ctx)
    expect(controls.visible.value).toBe(false)

    // Popup open keeps controls visible on PLAY
    controls.show()
    controls.setHasOpenPopup(true)
    eventMitt.emit(EVENTS.PLAY, ctx)
    expect(controls.visible.value).toBe(true)
    controls.setHasOpenPopup(false)

    // Dragging keeps controls visible on PLAY
    controls.setDragging(true)
    eventMitt.emit(EVENTS.PLAY, ctx)
    expect(controls.visible.value).toBe(true)
  })

  it('shows immediately on PAUSED / ENDED and stays visible while paused', async () => {
    const { rootEl, controls, playerCore, eventMitt, ctx } = mountControlsHost()
    await nextTick()

    eventMitt.emit(EVENTS.PLAY, ctx)
    expect(controls.visible.value).toBe(false)

    playerCore.value.paused = true
    eventMitt.emit(EVENTS.PAUSED, ctx)
    expect(controls.visible.value).toBe(true)

    // Does not auto-hide or hide on mouseleave while paused
    rootEl.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }))
    vi.advanceTimersByTime(1500)
    expect(controls.visible.value).toBe(true)

    // ENDED also reveals controls immediately
    playerCore.value.paused = false
    eventMitt.emit(EVENTS.PLAY, ctx)
    expect(controls.visible.value).toBe(false)
    playerCore.value.paused = true
    eventMitt.emit(EVENTS.ENDED, ctx)
    expect(controls.visible.value).toBe(true)
  })

  it('cancels pending mouseleave hide timer when pointer re-enters quickly', async () => {
    const { rootEl, controls } = mountControlsHost()
    await nextTick()

    expect(controls.visible.value).toBe(true)

    rootEl.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }))
    vi.advanceTimersByTime(10)
    rootEl.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
    vi.advanceTimersByTime(50)

    expect(controls.visible.value).toBe(true)
  })

  it('keeps isHovering true until all hover tokens leave and then resumes auto-hide', async () => {
    const { controls } = mountControlsHost()
    await nextTick()

    const headerToken = Symbol('header')
    const barToken = Symbol('bar')

    controls.enterHover(headerToken)
    controls.enterHover(barToken)
    expect(controls.isHovering.value).toBe(true)

    controls.leaveHover(headerToken)
    expect(controls.isHovering.value).toBe(true)
    vi.advanceTimersByTime(1200)
    expect(controls.visible.value).toBe(true)

    controls.leaveHover(barToken)
    expect(controls.isHovering.value).toBe(false)
    vi.advanceTimersByTime(1000)
    expect(controls.visible.value).toBe(false)
  })
})
