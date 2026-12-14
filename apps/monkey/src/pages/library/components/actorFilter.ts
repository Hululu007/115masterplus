import type { ActorFacetStat, AutoTagId } from '@/utils/mediaIndex'
import { useStorage } from '@vueuse/core'
import { computed, shallowRef } from 'vue'
import { normalizeActressName } from '@/utils/actressNameMatcher'
import { readAllCacheEntries } from '@/utils/cache/readAllEntries'

export type ActorMinWorks = 0 | 3 | 5 | 10
export type ActorRecentDays = 7 | 30 | 90
export type ActorAvatarFilter = 'all' | 'has' | 'missing'
export type ActorAgeRange = 'all' | 'under25' | '26-30' | '31-35' | '36-40' | 'over40'
export type ActorCupRange = 'all' | 'A-C' | 'D' | 'E' | 'F' | 'G' | 'H+'
export type ActorHeightRange = 'all' | 'under155' | '155-160' | '161-165' | '166-170' | 'over170'

export interface ActorProfileMetrics {
  age?: number
  cup?: string
  heightCm?: number
}

export interface ActorFilterState {
  hideLowFreq: boolean
  lowFreqMaxWorks: number
  minWorks: ActorMinWorks
  recentDays?: ActorRecentDays
  genre?: string
  driveLabel?: string
  autoTag?: AutoTagId
  ageRange: ActorAgeRange
  cupRange: ActorCupRange
  heightRange: ActorHeightRange
  avatar: ActorAvatarFilter
  onlyMarked: boolean
  onlyWithNote: boolean
  onlyWithAliases: boolean
}

export interface ActorFilterMatchContext {
  hasAvatar: boolean
  hasNote: boolean
  matchesGenre?: boolean
  matchesDriveLabel?: boolean
  matchesAutoTag?: boolean
  age?: number
  cup?: string
  heightCm?: number
  nowSec?: number
}

export const ACTOR_LOW_FREQ_MIN_WORKS = 1
export const ACTOR_LOW_FREQ_MAX_WORKS = 100
export const DEFAULT_ACTOR_LOW_FREQ_MAX_WORKS = 1

export const ACTOR_HIDE_LOW_FREQ_STORAGE_KEY = '115Master_library_actors_hide_low_freq'
export const ACTOR_HIDE_LOW_FREQ_MAX_WORKS_STORAGE_KEY = '115Master_library_actors_hide_low_freq_max_works'

export const ACTOR_MIN_WORKS_OPTIONS: Array<{ value: ActorMinWorks, label: string }> = [
  { value: 0, label: '全部' },
  { value: 3, label: '≥3 部' },
  { value: 5, label: '≥5 部' },
  { value: 10, label: '≥10 部' },
]

export const ACTOR_RECENT_DAYS_OPTIONS: Array<{ value: ActorRecentDays | undefined, label: string }> = [
  { value: undefined, label: '全部' },
  { value: 7, label: '近7天' },
  { value: 30, label: '近30天' },
  { value: 90, label: '近90天' },
]

export const ACTOR_AGE_RANGE_OPTIONS: Array<{ value: ActorAgeRange, label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'under25', label: '≤25岁' },
  { value: '26-30', label: '26-30岁' },
  { value: '31-35', label: '31-35岁' },
  { value: '36-40', label: '36-40岁' },
  { value: 'over40', label: '40+岁' },
]

export const ACTOR_CUP_RANGE_OPTIONS: Array<{ value: ActorCupRange, label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'A-C', label: 'A-C' },
  { value: 'D', label: 'D' },
  { value: 'E', label: 'E' },
  { value: 'F', label: 'F' },
  { value: 'G', label: 'G' },
  { value: 'H+', label: 'H+' },
]

export const ACTOR_HEIGHT_RANGE_OPTIONS: Array<{ value: ActorHeightRange, label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'under155', label: '<155cm' },
  { value: '155-160', label: '155-160' },
  { value: '161-165', label: '161-165' },
  { value: '166-170', label: '166-170' },
  { value: 'over170', label: '170+' },
]

export const ACTOR_AVATAR_OPTIONS: Array<{ value: ActorAvatarFilter, label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'has', label: '有头像' },
  { value: 'missing', label: '缺头像' },
]

const BIRTHDAY_FULL_RE = /(\d{4})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})/
const BIRTHDAY_YEAR_RE = /\b(19\d{2}|20\d{2})\b/
const AGE_NUMBER_RE = /(\d{2})/
const CUP_LETTER_RE = /([A-Z])/i
const BUST_CUP_RE = /[（(]\s*([A-Z])(?:\s*(?:カップ|杯|cup))?\s*[)）]/i
const HEIGHT_CM_RE = /(\d{3}(?:\.\d+)?)/

function isValidActorAge(age: number): boolean {
  return Number.isFinite(age) && age >= 15 && age <= 99
}

export function resolveActorAge(
  profile: { birthday?: string, age?: string } | null | undefined,
  nowDate = new Date(),
): number | undefined {
  if (!profile)
    return undefined

  const birthday = profile.birthday?.trim()
  if (birthday) {
    const fullMatch = birthday.match(BIRTHDAY_FULL_RE)
    if (fullMatch) {
      const year = Number(fullMatch[1])
      const month = Number(fullMatch[2])
      const day = Number(fullMatch[3])
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        let age = nowDate.getFullYear() - year
        const currentMonth = nowDate.getMonth() + 1
        const currentDay = nowDate.getDate()
        if (currentMonth < month || (currentMonth === month && currentDay < day))
          age -= 1
        if (isValidActorAge(age))
          return age
      }
    }
    const yearMatch = birthday.match(BIRTHDAY_YEAR_RE)
    if (yearMatch) {
      const age = nowDate.getFullYear() - Number(yearMatch[1])
      if (isValidActorAge(age))
        return age
    }
  }

  const ageText = profile.age?.trim()
  if (ageText) {
    const match = ageText.match(AGE_NUMBER_RE)
    if (match) {
      const age = Number(match[1])
      if (isValidActorAge(age))
        return age
    }
  }

  return undefined
}

export function resolveActorCup(
  profile: { cup?: string, bust?: string } | null | undefined,
): string | undefined {
  if (!profile)
    return undefined

  const cupText = profile.cup?.trim()
  if (cupText) {
    const match = cupText.match(CUP_LETTER_RE)
    if (match?.[1])
      return match[1].toUpperCase()
  }

  const bustText = profile.bust?.trim()
  if (bustText) {
    const match = bustText.match(BUST_CUP_RE)
    if (match?.[1])
      return match[1].toUpperCase()
  }

  return undefined
}

export function resolveActorHeightCm(
  profile: { height?: string } | null | undefined,
): number | undefined {
  if (!profile?.height)
    return undefined

  const match = profile.height.trim().match(HEIGHT_CM_RE)
  if (!match?.[1])
    return undefined

  const height = Math.round(Number(match[1]))
  if (!Number.isFinite(height) || height < 130 || height > 210)
    return undefined
  return height
}

export function matchesActorAgeRange(age: number, range: ActorAgeRange): boolean {
  switch (range) {
    case 'all':
      return true
    case 'under25':
      return age <= 25
    case '26-30':
      return age >= 26 && age <= 30
    case '31-35':
      return age >= 31 && age <= 35
    case '36-40':
      return age >= 36 && age <= 40
    case 'over40':
      return age > 40
  }
}

export function matchesActorCupRange(cup: string, range: ActorCupRange): boolean {
  const normalized = cup.trim().toUpperCase().slice(0, 1)
  if (!normalized)
    return false
  switch (range) {
    case 'all':
      return true
    case 'A-C':
      return normalized === 'A' || normalized === 'B' || normalized === 'C'
    case 'D':
    case 'E':
    case 'F':
    case 'G':
      return normalized === range
    case 'H+':
      return normalized >= 'H' && normalized <= 'Z'
  }
}

export function matchesActorHeightRange(heightCm: number, range: ActorHeightRange): boolean {
  switch (range) {
    case 'all':
      return true
    case 'under155':
      return heightCm < 155
    case '155-160':
      return heightCm >= 155 && heightCm <= 160
    case '161-165':
      return heightCm >= 161 && heightCm <= 165
    case '166-170':
      return heightCm >= 166 && heightCm <= 170
    case 'over170':
      return heightCm > 170
  }
}

export function clampActorLowFreqMaxWorks(
  value: unknown,
  fallback = DEFAULT_ACTOR_LOW_FREQ_MAX_WORKS,
): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num))
    return fallback
  return Math.min(ACTOR_LOW_FREQ_MAX_WORKS, Math.max(ACTOR_LOW_FREQ_MIN_WORKS, Math.round(num)))
}

export function normalizeMtimeSec(mtime: number): number {
  if (!Number.isFinite(mtime) || mtime <= 0)
    return 0
  return mtime > 1e12 ? Math.floor(mtime / 1000) : mtime
}

export function countActiveActorFilters(state: ActorFilterState): number {
  let count = 0
  if (state.hideLowFreq)
    count += 1
  if (state.minWorks > 0)
    count += 1
  if (state.recentDays !== undefined)
    count += 1
  if (state.genre)
    count += 1
  if (state.driveLabel)
    count += 1
  if (state.autoTag)
    count += 1
  if (state.ageRange !== 'all')
    count += 1
  if (state.cupRange !== 'all')
    count += 1
  if (state.heightRange !== 'all')
    count += 1
  if (state.avatar !== 'all')
    count += 1
  if (state.onlyMarked)
    count += 1
  if (state.onlyWithNote)
    count += 1
  if (state.onlyWithAliases)
    count += 1
  return count
}

export function matchesActorFilter(
  actor: ActorFacetStat,
  state: ActorFilterState,
  ctx: ActorFilterMatchContext,
): boolean {
  if (state.hideLowFreq && actor.count <= clampActorLowFreqMaxWorks(state.lowFreqMaxWorks))
    return false
  if (state.minWorks > 0 && actor.count < state.minWorks)
    return false
  if (state.recentDays !== undefined) {
    const nowSec = ctx.nowSec ?? Math.floor(Date.now() / 1000)
    const cutoffSec = nowSec - state.recentDays * 86400
    const mtimeSec = normalizeMtimeSec(actor.latestMtime)
    if (mtimeSec <= 0 || mtimeSec < cutoffSec)
      return false
  }
  if (state.genre && ctx.matchesGenre === false)
    return false
  if (state.driveLabel && ctx.matchesDriveLabel === false)
    return false
  if (state.autoTag && ctx.matchesAutoTag === false)
    return false
  if (state.ageRange !== 'all') {
    if (ctx.age === undefined || !matchesActorAgeRange(ctx.age, state.ageRange))
      return false
  }
  if (state.cupRange !== 'all') {
    if (!ctx.cup || !matchesActorCupRange(ctx.cup, state.cupRange))
      return false
  }
  if (state.heightRange !== 'all') {
    if (ctx.heightCm === undefined || !matchesActorHeightRange(ctx.heightCm, state.heightRange))
      return false
  }
  if (state.avatar === 'has' && !ctx.hasAvatar)
    return false
  if (state.avatar === 'missing' && ctx.hasAvatar)
    return false
  if (state.onlyMarked && actor.markedCount <= 0)
    return false
  if (state.onlyWithNote && !ctx.hasNote)
    return false
  if (state.onlyWithAliases && actor.aliases.length === 0)
    return false
  return true
}

const hideLowFreq = useStorage<boolean>(ACTOR_HIDE_LOW_FREQ_STORAGE_KEY, false)
const lowFreqMaxWorks = useStorage<number>(
  ACTOR_HIDE_LOW_FREQ_MAX_WORKS_STORAGE_KEY,
  DEFAULT_ACTOR_LOW_FREQ_MAX_WORKS,
)
const minWorks = shallowRef<ActorMinWorks>(0)
const recentDays = shallowRef<ActorRecentDays | undefined>(undefined)
const genre = shallowRef<string | undefined>(undefined)
const driveLabel = shallowRef<string | undefined>(undefined)
const autoTag = shallowRef<AutoTagId | undefined>(undefined)
const ageRange = shallowRef<ActorAgeRange>('all')
const cupRange = shallowRef<ActorCupRange>('all')
const heightRange = shallowRef<ActorHeightRange>('all')
const avatar = shallowRef<ActorAvatarFilter>('all')
const onlyMarked = shallowRef(false)
const onlyWithNote = shallowRef(false)
const onlyWithAliases = shallowRef(false)
const actorProfilesByKey = shallowRef<Record<string, ActorProfileMetrics>>({})

let hydratingProfiles = false

async function hydrateActorProfiles(stats: readonly ActorFacetStat[]) {
  if (hydratingProfiles || stats.length === 0)
    return
  hydratingProfiles = true
  try {
    const { actorProfileCache } = await import('@/utils/mediaIndex/actorProfileFetcher')
    const entries = await readAllCacheEntries(actorProfileCache)
    if (entries.length === 0)
      return

    const nowDate = new Date()
    const byKey = new Map<string, ActorProfileMetrics>()
    const byName = new Map<string, ActorProfileMetrics>()

    for (const [cacheKey, entry] of entries) {
      const profile = entry?.value
      const age = resolveActorAge(profile, nowDate)
      const cup = resolveActorCup(profile)
      const heightCm = resolveActorHeightCm(profile)
      if (age === undefined && cup === undefined && heightCm === undefined)
        continue
      const metrics: ActorProfileMetrics = {
        ...(age !== undefined ? { age } : {}),
        ...(cup !== undefined ? { cup } : {}),
        ...(heightCm !== undefined ? { heightCm } : {}),
      }
      if (cacheKey)
        byKey.set(cacheKey, metrics)
      const profileKey = profile?.actorKey?.trim()
      if (profileKey)
        byKey.set(profileKey, metrics)
      const profileName = profile?.name?.trim()
      if (profileName) {
        byName.set(profileName, metrics)
        const normalized = normalizeActressName(profileName)
        if (normalized)
          byKey.set(normalized, metrics)
      }
      for (const alias of profile?.aliases ?? []) {
        const trimmedAlias = alias.trim()
        if (!trimmedAlias)
          continue
        if (!byName.has(trimmedAlias))
          byName.set(trimmedAlias, metrics)
        const normalizedAlias = normalizeActressName(trimmedAlias)
        if (normalizedAlias && !byKey.has(normalizedAlias))
          byKey.set(normalizedAlias, metrics)
      }
    }

    const nextProfiles: Record<string, ActorProfileMetrics> = {}
    for (const stat of stats) {
      let metrics = byKey.get(stat.key) ?? byName.get(stat.name)
      if (!metrics) {
        const normalizedName = normalizeActressName(stat.name)
        if (normalizedName)
          metrics = byKey.get(normalizedName)
      }
      if (!metrics) {
        for (const alias of stat.aliases) {
          const aliasKey = normalizeActressName(alias) || alias.trim().toLowerCase()
          metrics = byKey.get(aliasKey) ?? byName.get(alias)
          if (metrics)
            break
        }
      }
      if (metrics)
        nextProfiles[stat.key] = metrics
    }
    actorProfilesByKey.value = nextProfiles
  }
  catch {
    // 忽略缓存读取异常，不影响演员列表展示
  }
  finally {
    hydratingProfiles = false
  }
}

const safeLowFreqMaxWorks = computed(() => clampActorLowFreqMaxWorks(lowFreqMaxWorks.value))

const snapshot = computed<ActorFilterState>(() => ({
  hideLowFreq: hideLowFreq.value,
  lowFreqMaxWorks: safeLowFreqMaxWorks.value,
  minWorks: minWorks.value,
  recentDays: recentDays.value,
  genre: genre.value,
  driveLabel: driveLabel.value,
  autoTag: autoTag.value,
  ageRange: ageRange.value,
  cupRange: cupRange.value,
  heightRange: heightRange.value,
  avatar: avatar.value,
  onlyMarked: onlyMarked.value,
  onlyWithNote: onlyWithNote.value,
  onlyWithAliases: onlyWithAliases.value,
}))

const activeCount = computed(() => countActiveActorFilters(snapshot.value))
const hasActiveFilter = computed(() => activeCount.value > 0)

function setLowFreqMaxWorks(value: unknown) {
  lowFreqMaxWorks.value = clampActorLowFreqMaxWorks(value, safeLowFreqMaxWorks.value)
}

function resetFilters() {
  hideLowFreq.value = false
  minWorks.value = 0
  recentDays.value = undefined
  genre.value = undefined
  driveLabel.value = undefined
  autoTag.value = undefined
  ageRange.value = 'all'
  cupRange.value = 'all'
  heightRange.value = 'all'
  avatar.value = 'all'
  onlyMarked.value = false
  onlyWithNote.value = false
  onlyWithAliases.value = false
}

export function useActorFilter() {
  return {
    hideLowFreq,
    lowFreqMaxWorks,
    safeLowFreqMaxWorks,
    setLowFreqMaxWorks,
    minWorks,
    recentDays,
    genre,
    driveLabel,
    autoTag,
    ageRange,
    cupRange,
    heightRange,
    avatar,
    onlyMarked,
    onlyWithNote,
    onlyWithAliases,
    actorProfilesByKey,
    hydrateActorProfiles,
    snapshot,
    activeCount,
    hasActiveFilter,
    resetFilters,
  }
}
