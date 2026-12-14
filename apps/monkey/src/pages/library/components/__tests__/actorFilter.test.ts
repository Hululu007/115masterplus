import type { ActorFilterState } from '../actorFilter'
import type { ActorFacetStat } from '@/utils/mediaIndex'
import { describe, expect, it } from 'vitest'
import {
  clampActorLowFreqMaxWorks,
  countActiveActorFilters,
  matchesActorAgeRange,
  matchesActorCupRange,
  matchesActorFilter,
  matchesActorHeightRange,
  normalizeMtimeSec,
  resolveActorAge,
  resolveActorCup,
  resolveActorHeightCm,
} from '../actorFilter'

function makeActor(overrides: Partial<ActorFacetStat> = {}): ActorFacetStat {
  return {
    key: 'a1',
    name: '测试演员',
    count: 5,
    aliases: [],
    scrapedCount: 5,
    markedCount: 0,
    totalSize: 1000,
    latestMtime: 1_700_000_000,
    ...overrides,
  }
}

function makeState(overrides: Partial<ActorFilterState> = {}): ActorFilterState {
  return {
    hideLowFreq: false,
    lowFreqMaxWorks: 1,
    minWorks: 0,
    recentDays: undefined,
    ageRange: 'all',
    cupRange: 'all',
    heightRange: 'all',
    avatar: 'all',
    onlyMarked: false,
    onlyWithNote: false,
    onlyWithAliases: false,
    ...overrides,
  }
}

describe('actor filter helpers', () => {
  it('resolves actor age from birthday formats and age text fallback', () => {
    const now = new Date('2026-06-15T00:00:00Z')
    expect(resolveActorAge({ birthday: '2000-06-10' }, now)).toBe(26)
    expect(resolveActorAge({ birthday: '2000-06-20' }, now)).toBe(25)
    expect(resolveActorAge({ birthday: '1995/01/05' }, now)).toBe(31)
    expect(resolveActorAge({ birthday: '1990年12月01日' }, now)).toBe(35)
    expect(resolveActorAge({ birthday: '1998' }, now)).toBe(28)
    expect(resolveActorAge({ age: '29歳' }, now)).toBe(29)
    expect(resolveActorAge({ birthday: 'invalid', age: '5' }, now)).toBeUndefined()
    expect(resolveActorAge(null, now)).toBeUndefined()
  })

  it('resolves actor cup and height from profile fields', () => {
    expect(resolveActorCup({ cup: 'e' })).toBe('E')
    expect(resolveActorCup({ cup: 'Gカップ' })).toBe('G')
    expect(resolveActorCup({ bust: 'B88(F)' })).toBe('F')
    expect(resolveActorCup({ bust: '90' })).toBeUndefined()
    expect(resolveActorCup(null)).toBeUndefined()

    expect(resolveActorHeightCm({ height: '162cm' })).toBe(162)
    expect(resolveActorHeightCm({ height: '158.6 cm' })).toBe(159)
    expect(resolveActorHeightCm({ height: '110cm' })).toBeUndefined()
    expect(resolveActorHeightCm({ height: '240cm' })).toBeUndefined()
    expect(resolveActorHeightCm(null)).toBeUndefined()
  })

  it('matches actor age, cup, and height ranges accurately', () => {
    expect(matchesActorAgeRange(25, 'under25')).toBe(true)
    expect(matchesActorAgeRange(26, 'under25')).toBe(false)
    expect(matchesActorAgeRange(26, '26-30')).toBe(true)
    expect(matchesActorAgeRange(30, '26-30')).toBe(true)
    expect(matchesActorAgeRange(31, '31-35')).toBe(true)
    expect(matchesActorAgeRange(36, '36-40')).toBe(true)
    expect(matchesActorAgeRange(41, 'over40')).toBe(true)
    expect(matchesActorAgeRange(40, 'over40')).toBe(false)

    expect(matchesActorCupRange('A', 'A-C')).toBe(true)
    expect(matchesActorCupRange('C', 'A-C')).toBe(true)
    expect(matchesActorCupRange('D', 'A-C')).toBe(false)
    expect(matchesActorCupRange('E', 'E')).toBe(true)
    expect(matchesActorCupRange('F', 'E')).toBe(false)
    expect(matchesActorCupRange('H', 'H+')).toBe(true)
    expect(matchesActorCupRange('J', 'H+')).toBe(true)
    expect(matchesActorCupRange('G', 'H+')).toBe(false)

    expect(matchesActorHeightRange(154, 'under155')).toBe(true)
    expect(matchesActorHeightRange(155, 'under155')).toBe(false)
    expect(matchesActorHeightRange(155, '155-160')).toBe(true)
    expect(matchesActorHeightRange(160, '155-160')).toBe(true)
    expect(matchesActorHeightRange(163, '161-165')).toBe(true)
    expect(matchesActorHeightRange(168, '166-170')).toBe(true)
    expect(matchesActorHeightRange(171, 'over170')).toBe(true)
    expect(matchesActorHeightRange(170, 'over170')).toBe(false)
  })

  it('clamps low-frequency max works threshold into [1, 100]', () => {
    expect(clampActorLowFreqMaxWorks(0)).toBe(1)
    expect(clampActorLowFreqMaxWorks(-3)).toBe(1)
    expect(clampActorLowFreqMaxWorks(3.6)).toBe(4)
    expect(clampActorLowFreqMaxWorks(150)).toBe(100)
    expect(clampActorLowFreqMaxWorks('not-a-number', 5)).toBe(5)
  })

  it('normalizes second and millisecond timestamps', () => {
    expect(normalizeMtimeSec(0)).toBe(0)
    expect(normalizeMtimeSec(-5)).toBe(0)
    expect(normalizeMtimeSec(1_700_000_000)).toBe(1_700_000_000)
    expect(normalizeMtimeSec(1_700_000_000_000)).toBe(1_700_000_000)
  })

  it('counts active actor filters accurately', () => {
    expect(countActiveActorFilters(makeState({ lowFreqMaxWorks: 5 }))).toBe(0)
    expect(countActiveActorFilters(makeState({
      hideLowFreq: true,
      lowFreqMaxWorks: 3,
      minWorks: 5,
      recentDays: 30,
      genre: '剧情',
      driveLabel: 'label-1',
      autoTag: 'uncensored_ltx',
      ageRange: '26-30',
      cupRange: 'F',
      heightRange: '161-165',
      avatar: 'has',
      onlyMarked: true,
      onlyWithNote: true,
      onlyWithAliases: true,
    }))).toBe(13)
  })

  it('filters out low-frequency actors with count <= lowFreqMaxWorks when enabled', () => {
    const defaultThreshold = makeState({ hideLowFreq: true, lowFreqMaxWorks: 1 })
    expect(matchesActorFilter(makeActor({ count: 1 }), defaultThreshold, { hasAvatar: false, hasNote: false })).toBe(false)
    expect(matchesActorFilter(makeActor({ count: 0 }), defaultThreshold, { hasAvatar: false, hasNote: false })).toBe(false)
    expect(matchesActorFilter(makeActor({ count: 2 }), defaultThreshold, { hasAvatar: false, hasNote: false })).toBe(true)

    const customThreshold = makeState({ hideLowFreq: true, lowFreqMaxWorks: 3 })
    expect(matchesActorFilter(makeActor({ count: 2 }), customThreshold, { hasAvatar: false, hasNote: false })).toBe(false)
    expect(matchesActorFilter(makeActor({ count: 3 }), customThreshold, { hasAvatar: false, hasNote: false })).toBe(false)
    expect(matchesActorFilter(makeActor({ count: 4 }), customThreshold, { hasAvatar: false, hasNote: false })).toBe(true)
  })

  it('filters by age, cup, and height ranges excluding missing cached data', () => {
    expect(matchesActorFilter(makeActor(), makeState({ ageRange: '26-30' }), { hasAvatar: false, hasNote: false, age: 28 })).toBe(true)
    expect(matchesActorFilter(makeActor(), makeState({ ageRange: '26-30' }), { hasAvatar: false, hasNote: false, age: 35 })).toBe(false)
    expect(matchesActorFilter(makeActor(), makeState({ ageRange: '26-30' }), { hasAvatar: false, hasNote: false, age: undefined })).toBe(false)

    expect(matchesActorFilter(makeActor(), makeState({ cupRange: 'F' }), { hasAvatar: false, hasNote: false, cup: 'F' })).toBe(true)
    expect(matchesActorFilter(makeActor(), makeState({ cupRange: 'F' }), { hasAvatar: false, hasNote: false, cup: 'D' })).toBe(false)
    expect(matchesActorFilter(makeActor(), makeState({ cupRange: 'F' }), { hasAvatar: false, hasNote: false })).toBe(false)

    expect(matchesActorFilter(makeActor(), makeState({ heightRange: '166-170' }), { hasAvatar: false, hasNote: false, heightCm: 168 })).toBe(true)
    expect(matchesActorFilter(makeActor(), makeState({ heightRange: '166-170' }), { hasAvatar: false, hasNote: false, heightCm: 158 })).toBe(false)
    expect(matchesActorFilter(makeActor(), makeState({ heightRange: '166-170' }), { hasAvatar: false, hasNote: false })).toBe(false)

    expect(matchesActorFilter(makeActor(), makeState({ genre: '剧情' }), { hasAvatar: false, hasNote: false, matchesGenre: true })).toBe(true)
    expect(matchesActorFilter(makeActor(), makeState({ genre: '剧情' }), { hasAvatar: false, hasNote: false, matchesGenre: false })).toBe(false)

    expect(matchesActorFilter(makeActor(), makeState({ driveLabel: 'l1' }), { hasAvatar: false, hasNote: false, matchesDriveLabel: true })).toBe(true)
    expect(matchesActorFilter(makeActor(), makeState({ driveLabel: 'l1' }), { hasAvatar: false, hasNote: false, matchesDriveLabel: false })).toBe(false)

    expect(matchesActorFilter(makeActor(), makeState({ autoTag: 'uncensored_ltx' }), { hasAvatar: false, hasNote: false, matchesAutoTag: true })).toBe(true)
    expect(matchesActorFilter(makeActor(), makeState({ autoTag: 'uncensored_ltx' }), { hasAvatar: false, hasNote: false, matchesAutoTag: false })).toBe(false)
  })

  it('filters by minimum work count', () => {
    const state = makeState({ minWorks: 5 })
    expect(matchesActorFilter(makeActor({ count: 4 }), state, { hasAvatar: false, hasNote: false })).toBe(false)
    expect(matchesActorFilter(makeActor({ count: 5 }), state, { hasAvatar: false, hasNote: false })).toBe(true)
  })

  it('filters by recentDays supporting both seconds and milliseconds', () => {
    const nowSec = 1_700_000_000
    const state = makeState({ recentDays: 7 })
    const recentSec = nowSec - 3 * 86400
    const recentMs = recentSec * 1000
    const oldSec = nowSec - 10 * 86400

    expect(matchesActorFilter(makeActor({ latestMtime: recentSec }), state, { hasAvatar: false, hasNote: false, nowSec })).toBe(true)
    expect(matchesActorFilter(makeActor({ latestMtime: recentMs }), state, { hasAvatar: false, hasNote: false, nowSec })).toBe(true)
    expect(matchesActorFilter(makeActor({ latestMtime: oldSec }), state, { hasAvatar: false, hasNote: false, nowSec })).toBe(false)
    expect(matchesActorFilter(makeActor({ latestMtime: 0 }), state, { hasAvatar: false, hasNote: false, nowSec })).toBe(false)
  })

  it('filters by avatar availability', () => {
    expect(matchesActorFilter(makeActor(), makeState({ avatar: 'has' }), { hasAvatar: true, hasNote: false })).toBe(true)
    expect(matchesActorFilter(makeActor(), makeState({ avatar: 'has' }), { hasAvatar: false, hasNote: false })).toBe(false)
    expect(matchesActorFilter(makeActor(), makeState({ avatar: 'missing' }), { hasAvatar: false, hasNote: false })).toBe(true)
    expect(matchesActorFilter(makeActor(), makeState({ avatar: 'missing' }), { hasAvatar: true, hasNote: false })).toBe(false)
  })

  it('filters by marked, note, and aliases flags', () => {
    expect(matchesActorFilter(makeActor({ markedCount: 0 }), makeState({ onlyMarked: true }), { hasAvatar: false, hasNote: false })).toBe(false)
    expect(matchesActorFilter(makeActor({ markedCount: 2 }), makeState({ onlyMarked: true }), { hasAvatar: false, hasNote: false })).toBe(true)

    expect(matchesActorFilter(makeActor(), makeState({ onlyWithNote: true }), { hasAvatar: false, hasNote: false })).toBe(false)
    expect(matchesActorFilter(makeActor(), makeState({ onlyWithNote: true }), { hasAvatar: false, hasNote: true })).toBe(true)

    expect(matchesActorFilter(makeActor({ aliases: [] }), makeState({ onlyWithAliases: true }), { hasAvatar: false, hasNote: false })).toBe(false)
    expect(matchesActorFilter(makeActor({ aliases: ['曾用名'] }), makeState({ onlyWithAliases: true }), { hasAvatar: false, hasNote: false })).toBe(true)
  })
})
