// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { JAV_SOURCE } from '../jav'
import {
  isSourceCoolingDown,
  markSourceBlocked,
  resetSourceLimiterState,
  runWithSourceLimit,
} from '../sourceRateLimiter'
import { createJavInfoSources } from '../sources'

describe('sourceRateLimiter', () => {
  afterEach(() => {
    resetSourceLimiterState()
    vi.useRealTimers()
  })

  it('serializes requests to the same source with minInterval while running different sources in parallel', async () => {
    vi.useFakeTimers()
    const events: string[] = []

    const p1 = runWithSourceLimit('JavBus', async () => {
      events.push(`bus-1-start@${Date.now()}`)
      return 'bus-1'
    }, { minIntervalMs: 500 })

    const p2 = runWithSourceLimit('JavBus', async () => {
      events.push(`bus-2-start@${Date.now()}`)
      return 'bus-2'
    }, { minIntervalMs: 500 })

    const pOther = runWithSourceLimit('R18.dev', async () => {
      events.push(`r18-1-start@${Date.now()}`)
      return 'r18-1'
    }, { minIntervalMs: 500 })

    await vi.advanceTimersByTimeAsync(0)
    expect(events.some(item => item.startsWith('bus-1-start'))).toBe(true)
    expect(events.some(item => item.startsWith('r18-1-start'))).toBe(true)
    expect(events.some(item => item.startsWith('bus-2-start'))).toBe(false)

    await vi.advanceTimersByTimeAsync(500)
    expect(events.some(item => item.startsWith('bus-2-start'))).toBe(true)
    expect(await Promise.all([p1, p2, pOther])).toEqual(['bus-1', 'bus-2', 'r18-1'])
  })

  it('cools down only the blocked source and recovers after cooldown expires', () => {
    const t0 = 1_000_000
    markSourceBlocked(JAV_SOURCE.JAVLIBRARY, 'challenge', t0)

    expect(isSourceCoolingDown(JAV_SOURCE.JAVLIBRARY, t0 + 1000)).toBe(true)
    expect(isSourceCoolingDown(JAV_SOURCE.JAVBUS, t0 + 1000)).toBe(false)
    expect(isSourceCoolingDown(JAV_SOURCE.JAVLIBRARY, t0 + 5 * 60 * 1000)).toBe(false)
  })

  it('rotates fast primary sources by preferredPrimaryOffset and skips cooling-down sources', () => {
    const first0 = createJavInfoSources('SSIS-001', { preferredPrimaryOffset: 0 }).map(s => s.source)
    const first1 = createJavInfoSources('SSIS-002', { preferredPrimaryOffset: 1 }).map(s => s.source)
    const first2 = createJavInfoSources('SSIS-003', { preferredPrimaryOffset: 2 }).map(s => s.source)
    const first3 = createJavInfoSources('SSIS-004', { preferredPrimaryOffset: 3 }).map(s => s.source)

    expect(first0[0]).toBe(JAV_SOURCE.JAVBUS)
    expect(first1[0]).toBe(JAV_SOURCE.JAVDB)
    expect(first2[0]).toBe(JAV_SOURCE.R18DEV)
    expect(first3[0]).toBe(JAV_SOURCE.AV123)

    markSourceBlocked(JAV_SOURCE.JAVBUS, 'rate_limited', Date.now())
    const filtered = createJavInfoSources('SSIS-005', {
      preferredPrimaryOffset: 0,
      skipCoolingDownSources: true,
    }).map(s => s.source)
    expect(filtered).not.toContain(JAV_SOURCE.JAVBUS)
    expect(filtered[0]).toBe(JAV_SOURCE.JAVDB)
  })
})
