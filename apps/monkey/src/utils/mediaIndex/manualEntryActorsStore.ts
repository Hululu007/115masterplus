import type { LibraryEntry, UnifiedMediaMeta } from './types'
import { cleanActorName, normalizeActressName } from '@/utils/actressNameMatcher'

export const MANUAL_ENTRY_ACTORS_STORAGE_KEY = '115Master_library_manual_entry_actors_v1'

export type ManualEntryActorsMap = Record<string, string[]>

function normalizeActorKey(name: string): string {
  const cleaned = cleanActorName(name)
  return normalizeActressName(cleaned) || cleaned.toLowerCase()
}

function dedupeActorNames(rawNames: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of rawNames) {
    if (typeof raw !== 'string')
      continue
    const cleaned = cleanActorName(raw)
    const key = normalizeActorKey(cleaned)
    if (!cleaned || !key || seen.has(key))
      continue
    seen.add(key)
    result.push(cleaned)
  }
  return result
}

/** 清洗并规范化作品手动参演演员映射，移除无效与空列表项。 */
export function sanitizeManualEntryActorsMap(raw: unknown): ManualEntryActorsMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return {}
  const next: ManualEntryActorsMap = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const normalizedKey = key.trim()
    if (!normalizedKey || !Array.isArray(value))
      continue
    const names = dedupeActorNames(value as string[])
    if (names.length > 0)
      next[normalizedKey] = names
  }
  return next
}

/** 向指定作品批量添加手动参演演员（自动清洗与去重）。 */
export function addManualEntryActors(
  map: ManualEntryActorsMap,
  mediaKey: string,
  names: readonly string[],
): { nextMap: ManualEntryActorsMap, added: string[] } {
  const key = mediaKey.trim()
  if (!key || names.length === 0)
    return { nextMap: map, added: [] }

  const existing = map[key] ?? []
  const existingKeys = new Set(existing.map(normalizeActorKey).filter(Boolean))
  const added: string[] = []

  for (const raw of names) {
    const cleaned = cleanActorName(raw)
    const actorKey = normalizeActorKey(cleaned)
    if (!cleaned || !actorKey || existingKeys.has(actorKey))
      continue
    existingKeys.add(actorKey)
    added.push(cleaned)
  }

  if (added.length === 0)
    return { nextMap: map, added: [] }

  return {
    nextMap: {
      ...map,
      [key]: [...existing, ...added],
    },
    added,
  }
}

/** 从指定作品移除单个手动参演演员，列表为空时删除键。 */
export function removeManualEntryActor(
  map: ManualEntryActorsMap,
  mediaKey: string,
  actorName: string,
): { nextMap: ManualEntryActorsMap, removed: boolean } {
  const key = mediaKey.trim()
  const existing = map[key]
  if (!key || !existing?.length)
    return { nextMap: map, removed: false }

  const targetKey = normalizeActorKey(actorName)
  if (!targetKey)
    return { nextMap: map, removed: false }

  const filtered = existing.filter(item => normalizeActorKey(item) !== targetKey)
  if (filtered.length === existing.length)
    return { nextMap: map, removed: false }

  const nextMap: ManualEntryActorsMap = { ...map }
  if (filtered.length > 0)
    nextMap[key] = filtered
  else
    delete nextMap[key]

  return { nextMap, removed: true }
}

/** 将手动参演演员叠加到聚合后的作品条目上（不修改原对象）。 */
export function applyManualEntryActors(
  entries: readonly LibraryEntry[],
  map: ManualEntryActorsMap,
): LibraryEntry[] {
  const keys = Object.keys(map)
  if (keys.length === 0 || entries.length === 0)
    return [...entries]

  let anyChanged = false
  const result = entries.map((entry) => {
    const manualNames = map[entry.mediaKey]
    if (!manualNames?.length)
      return entry

    if (entry.meta) {
      const existingKeys = new Set(
        entry.meta.actors.map(actor => normalizeActorKey(actor.name)).filter(Boolean),
      )
      const extras = manualNames
        .filter((name) => {
          const k = normalizeActorKey(name)
          return Boolean(k && !existingKeys.has(k))
        })
        .map(name => ({ name }))

      if (extras.length === 0)
        return entry

      anyChanged = true
      return {
        ...entry,
        meta: {
          ...entry.meta,
          actors: [...entry.meta.actors, ...extras],
        },
      }
    }

    anyChanged = true
    const fallbackMeta: UnifiedMediaMeta = {
      mediaKey: entry.mediaKey,
      kind: entry.kind,
      externalId: entry.externalId ?? '',
      title: entry.externalId || entry.files[0]?.name || entry.mediaKey,
      directors: [],
      actors: manualNames.map(name => ({ name })),
      genres: [],
      source: 'manual',
      updatedAt: entry.latestMtime || Date.now(),
    }
    return {
      ...entry,
      meta: fallbackMeta,
    }
  })

  return anyChanged ? result : [...entries]
}
