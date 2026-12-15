import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, shallowRef } from 'vue'

const mockSettings = shallowRef({
  playerSharpness: 0,
  playerSharpnessEngine: 'auto' as 'auto' | 'svg',
})

vi.mock('@/utils/userSettings', () => ({
  userSettings: mockSettings,
}))

const { computeCasPeak } = await import('../useCasSharpen')
const { SHARPNESS_PRESETS, useVideoEnhance } = await import('../useVideoEnhance')

function createMockCtx() {
  return {
    rootPropsVm: {
      disabledHDR: shallowRef(false),
    },
    refs: {
      playerElementRef: shallowRef<HTMLDivElement | null>(null),
    },
    source: {
      current: computed(() => ({ url: 'https://example.com/demo.m3u8' })),
    },
  } as unknown as Parameters<typeof useVideoEnhance>[0]
}

describe('画面锐化（CAS + SVG 兜底 + 持久化预设）', () => {
  beforeEach(() => {
    mockSettings.value = {
      playerSharpness: 0,
      playerSharpnessEngine: 'auto',
    }
  })

  it('computeCasPeak 正确映射 0..100 到 CAS 负向波瓣峰值', () => {
    expect(computeCasPeak(0)).toBe(0)
    expect(computeCasPeak(-10)).toBe(0)
    expect(computeCasPeak(50)).toBeCloseTo(-0.1625, 4)
    expect(computeCasPeak(100)).toBeCloseTo(-0.2, 4)
  })

  it('提供关闭、轻度、标准、强力四个预设档位', () => {
    expect(SHARPNESS_PRESETS.map(p => [p.id, p.value])).toEqual([
      ['off', 0],
      ['subtle', 30],
      ['standard', 55],
      ['strong', 80],
    ])
  })

  it('初始化读取持久化设置并双向同步到 userSettings', () => {
    mockSettings.value = {
      playerSharpness: 55,
      playerSharpnessEngine: 'svg',
    }
    const scope = effectScope()
    const enhance = scope.run(() => useVideoEnhance(createMockCtx()))!

    expect(enhance.enhanceParams.values.sharpness.value).toBe(55)
    expect(enhance.activeSharpnessEngine.value).toBe('svg')
    expect(enhance.renderFilter.value).toContain('stdDeviation="0.65"')
    expect(enhance.getFilterStyle.value).toEqual({
      'filter': 'url(#video-enhance)',
      'webkit-filter': 'url(#video-enhance)',
    })

    enhance.applySharpnessPreset(80)
    expect(mockSettings.value.playerSharpness).toBe(80)

    enhance.enhanceParams.reset('sharpness')
    expect(mockSettings.value.playerSharpness).toBe(0)
    expect(enhance.activeSharpnessEngine.value).toBe('off')
    expect(enhance.getFilterStyle.value).toEqual({})

    scope.stop()
  })
})
