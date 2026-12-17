// @vitest-environment jsdom

import type { PlayerContext } from '../usePlayerProvide'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, ref } from 'vue'
import { useHud } from '../useHud'

const apps: ReturnType<typeof createApp>[] = []

function mountHudHost() {
  const playerCore = ref({
    currentTime: 30,
    duration: 120,
    volume: 80,
    muted: false,
    playbackRate: 1,
  })
  const longPressRate = ref(15)
  let hud!: ReturnType<typeof useHud>

  const Host = defineComponent({
    setup() {
      const ctx = {
        playerCore,
        playbackRate: { longPressRate },
      } as unknown as PlayerContext
      hud = useHud(ctx)
      return () => null
    },
  })

  const mountEl = document.createElement('div')
  document.body.appendChild(mountEl)
  const app = createApp(Host)
  app.mount(mountEl)
  apps.push(app)

  return { hud, playerCore }
}

describe('useHud seekIndicatorVisible', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    while (apps.length > 0)
      apps.pop()?.unmount()
    document.body.innerHTML = ''
    vi.useRealTimers()
  })

  it('shows seek indicator on fast jump and auto-hides after 1200ms', () => {
    const { hud } = mountHudHost()
    expect(hud.seekIndicatorVisible.value).toBe(false)

    hud.showFastJumpHud(10)
    expect(hud.seekIndicatorVisible.value).toBe(true)

    vi.advanceTimersByTime(1199)
    expect(hud.seekIndicatorVisible.value).toBe(true)

    vi.advanceTimersByTime(1)
    expect(hud.seekIndicatorVisible.value).toBe(false)
  })

  it('extends timer on repeated seek jumps', () => {
    const { hud } = mountHudHost()

    hud.showFastJumpHud(-10)
    vi.advanceTimersByTime(800)
    expect(hud.seekIndicatorVisible.value).toBe(true)

    hud.showFastJumpHud(-10)
    vi.advanceTimersByTime(800)
    expect(hud.seekIndicatorVisible.value).toBe(true)

    vi.advanceTimersByTime(400)
    expect(hud.seekIndicatorVisible.value).toBe(false)
  })

  it('shows seek indicator on progress jump and long-press fast forward', () => {
    const { hud } = mountHudHost()

    hud.showProgressJump(5)
    expect(hud.seekIndicatorVisible.value).toBe(true)

    vi.advanceTimersByTime(1200)
    expect(hud.seekIndicatorVisible.value).toBe(false)

    hud.showLongPressFastForward()
    expect(hud.seekIndicatorVisible.value).toBe(true)

    vi.advanceTimersByTime(1200)
    expect(hud.seekIndicatorVisible.value).toBe(false)
  })
})
