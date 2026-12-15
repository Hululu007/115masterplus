import type { ComputedRef, Ref, ShallowRef } from 'vue'
import type { MediaImagePickerTarget } from './types'
import type {
  ActorFacetStat,
  CustomActorMergeGroup,
  LibraryFilterState,
  LibraryIndex,
} from '@/utils/mediaIndex'
import { actressFaceDB } from '@/utils/actressFaceDB'
import { normalizeActressName } from '@/utils/actressNameMatcher'
import { readAllCacheEntries } from '@/utils/cache/readAllEntries'
import { enqueueBackgroundDriveTask } from '@/utils/driveBackgroundQueue'
import { pullUserNoteFromFileDesc, pushUserNoteToFileDesc } from '@/utils/markers/descCodec'
import {
  actorProfileCache,
  compressCustomAvatar,
  compressCustomCover,
  fetchCandidateBlob,
  getCustomAvatar,
  invalidatePosterThumbMemoryCache,
  mergeActorGroups,
  normalizeActorMergeKey,
  removeActorMergeGroup,
  removeAliasFromActorMergeGroup,
  removeCustomAvatar,
  removeCustomCover,
  saveCustomAvatar,
  saveCustomCover,
} from '@/utils/mediaIndex'

export interface LibraryActorAndNotesContext {
  libraryIndex: ShallowRef<LibraryIndex>
  filter: LibraryFilterState
  customActorMerges: Ref<CustomActorMergeGroup[]>
  hiddenActorKeys: Ref<string[]>
  hiddenActorKeySet: ComputedRef<Set<string>>
  favoriteActorKeys: Ref<string[]>
  favoriteActorKeySet: ComputedRef<Set<string>>
  actorNotes: Ref<Record<string, string>>
  mediaNotes: Ref<Record<string, string>>
  actorAvatars: ShallowRef<Record<string, string>>
  customCoverKeys: ShallowRef<Set<string>>
  customCoverVersions: ShallowRef<Record<string, number>>
  customAvatarUrls: ShallowRef<Record<string, string>>
  imagePickerTarget: ShallowRef<MediaImagePickerTarget | null>
  checkedAvatarActors: Set<string>
  rebuildIndexOnly: () => void
  logger: { warn: (...args: unknown[]) => void }
}

const MAX_CONCURRENT_AVATAR_PROXY = 4

function inferAvatarReferer(url: string): string | undefined {
  try {
    const host = new URL(url).hostname.toLowerCase()
    if (host.includes('javbus.com') || host.includes('buscdn') || host.includes('busdmm'))
      return 'https://www.javbus.com/'
    if (host.includes('javdb.com') || host.includes('jdbstatic.com'))
      return 'https://javdb.com/'
    if (host.includes('dmm.co.jp'))
      return 'https://www.dmm.co.jp/'
    if (host.includes('mgstage.com'))
      return 'https://www.mgstage.com/'
    if (host.includes('avbase.net'))
      return 'https://www.avbase.net/'
    if (host.includes('minnano-av.com'))
      return 'https://www.minnano-av.com/'
  }
  catch {
    return undefined
  }
  return undefined
}

export function createLibraryActorAndNotes(ctx: LibraryActorAndNotesContext) {
  let avatarTaskRunning = false
  let avatarTaskPaused = false
  let pendingRescan = false
  let lastHydratedProfileCount = -1
  let activeAvatarProxyCount = 0
  const avatarProxyWaiters: Array<() => void> = []
  const MAX_PROXIED_AVATAR_URLS = 800
  const proxiedAvatarUrls = new Map<string, string>()
  const proxiedBlobToOriginal = new Map<string, string>()
  const proxiedAttemptedUrls = new Set<string>()
  const proxyingAvatarUrls = new Set<string>()

  function acquireAvatarProxySlot(): Promise<void> {
    if (activeAvatarProxyCount < MAX_CONCURRENT_AVATAR_PROXY) {
      activeAvatarProxyCount += 1
      return Promise.resolve()
    }
    return new Promise(resolve => avatarProxyWaiters.push(resolve))
  }

  function releaseAvatarProxySlot() {
    const next = avatarProxyWaiters.shift()
    if (next) {
      next()
      return
    }
    activeAvatarProxyCount = Math.max(0, activeAvatarProxyCount - 1)
  }

  function pauseActorAvatarMatch() {
    avatarTaskPaused = true
    pendingRescan = false
  }

  function setActorAvatarFallback(nameOrKey: string, avatarUrl: string) {
    const trimmedKey = nameOrKey.trim()
    const trimmedUrl = avatarUrl.trim()
    if (!trimmedKey || !trimmedUrl || ctx.actorAvatars.value[trimmedKey])
      return
    ctx.actorAvatars.value = {
      ...ctx.actorAvatars.value,
      [trimmedKey]: trimmedUrl,
    }
  }

  async function hydrateCachedProfileAvatars(stats: ActorFacetStat[]) {
    if (stats.length === 0)
      return
    const hasMissing = stats.some(stat =>
      !ctx.actorAvatars.value[stat.name] || (Boolean(stat.key) && !ctx.actorAvatars.value[stat.key]),
    )
    if (!hasMissing)
      return

    try {
      const entries = await readAllCacheEntries(actorProfileCache)
      if (entries.length === 0 || entries.length === lastHydratedProfileCount)
        return
      lastHydratedProfileCount = entries.length

      const byKey = new Map<string, string>()
      const byName = new Map<string, string>()
      for (const [cacheKey, entry] of entries) {
        const avatarUrl = entry?.value?.avatarUrl?.trim()
        if (!avatarUrl)
          continue
        if (cacheKey)
          byKey.set(cacheKey, avatarUrl)
        const profileKey = entry.value.actorKey?.trim()
        if (profileKey)
          byKey.set(profileKey, avatarUrl)
        const profileName = entry.value.name?.trim()
        if (profileName)
          byName.set(profileName, avatarUrl)
        for (const alias of entry.value.aliases ?? []) {
          const trimmedAlias = alias.trim()
          if (trimmedAlias && !byName.has(trimmedAlias))
            byName.set(trimmedAlias, avatarUrl)
        }
      }

      const updates: Record<string, string> = {}
      for (const stat of stats) {
        if (ctx.actorAvatars.value[stat.name] && ctx.actorAvatars.value[stat.key])
          continue
        let matchedUrl = byKey.get(stat.key) || byName.get(stat.name)
        if (!matchedUrl) {
          for (const alias of stat.aliases) {
            const aliasKey = normalizeActressName(alias) || alias.trim().toLowerCase()
            matchedUrl = byKey.get(aliasKey) || byName.get(alias)
            if (matchedUrl)
              break
          }
        }
        if (!matchedUrl)
          continue
        if (!ctx.actorAvatars.value[stat.name])
          updates[stat.name] = matchedUrl
        if (stat.key && !ctx.actorAvatars.value[stat.key])
          updates[stat.key] = matchedUrl
      }

      if (Object.keys(updates).length > 0)
        ctx.actorAvatars.value = { ...ctx.actorAvatars.value, ...updates }
    }
    catch (error) {
      ctx.logger.warn('读取本地演员资料头像缓存失败', error)
    }
  }

  async function matchActorAvatars(stats: ActorFacetStat[]) {
    if (stats.length === 0)
      return
    if (avatarTaskRunning) {
      pendingRescan = true
      return
    }

    avatarTaskRunning = true
    avatarTaskPaused = false
    try {
      await hydrateCachedProfileAvatars(stats)

      const pending = stats.filter(stat => !ctx.checkedAvatarActors.has(stat.name))
      if (pending.length === 0)
        return

      await actressFaceDB.init()
      if (!actressFaceDB.hasData())
        return

      let updates: Record<string, string> = {}
      let processed = 0
      for (const stat of pending) {
        if (avatarTaskPaused)
          break
        ctx.checkedAvatarActors.add(stat.name)
        const candidates = [stat.name, ...stat.aliases]
        for (const candidate of candidates) {
          const matched = await actressFaceDB.findActress(candidate, 'name')
          if (matched?.url) {
            updates[stat.name] = matched.url
            if (stat.key)
              updates[stat.key] = matched.url
            break
          }
        }
        processed += 1
        if (processed % 60 === 0 && Object.keys(updates).length > 0) {
          ctx.actorAvatars.value = { ...ctx.actorAvatars.value, ...updates }
          updates = {}
        }
        if (processed % 15 === 0)
          await new Promise<void>(resolve => setTimeout(resolve, 0))
      }

      if (Object.keys(updates).length > 0)
        ctx.actorAvatars.value = { ...ctx.actorAvatars.value, ...updates }
    }
    catch (error) {
      ctx.logger.warn('匹配演员头像库失败', error)
    }
    finally {
      avatarTaskRunning = false
      if (pendingRescan && !avatarTaskPaused) {
        pendingRescan = false
        void matchActorAvatars(ctx.libraryIndex.value.actorStats)
      }
    }
  }

  /** 仅针对少量指定演员按需匹配头像（供详情页/演员侧栏使用，不触发全量扫描） */
  async function matchSpecificActorAvatars(names: string[]) {
    const uniqueNames = Array.from(new Set(names.map(name => name.trim()).filter(Boolean)))
    const pendingNames = uniqueNames.filter(
      name => !ctx.checkedAvatarActors.has(name) && !ctx.actorAvatars.value[name],
    )
    if (pendingNames.length === 0)
      return

    try {
      await actressFaceDB.init()
      if (!actressFaceDB.hasData())
        return

      const updates: Record<string, string> = {}
      const stats = ctx.libraryIndex.value.actorStats

      for (const name of pendingNames) {
        if (ctx.checkedAvatarActors.has(name) || ctx.actorAvatars.value[name])
          continue
        ctx.checkedAvatarActors.add(name)
        const normalized = normalizeActressName(name) || name.toLowerCase()
        const stat = stats.find(
          item => item.name === name || item.key === normalized || item.aliases.includes(name),
        )
        const candidates = stat
          ? Array.from(new Set([name, stat.name, ...stat.aliases]))
          : [name]

        for (const candidate of candidates) {
          const matched = await actressFaceDB.findActress(candidate, 'name')
          if (matched?.url) {
            updates[name] = matched.url
            if (stat?.name && !ctx.actorAvatars.value[stat.name])
              updates[stat.name] = matched.url
            if (stat?.key && !ctx.actorAvatars.value[stat.key])
              updates[stat.key] = matched.url
            break
          }
        }
      }

      if (Object.keys(updates).length > 0)
        ctx.actorAvatars.value = { ...ctx.actorAvatars.value, ...updates }
    }
    catch (error) {
      ctx.logger.warn('按需匹配演员头像失败', error)
    }
  }

  function isActorHidden(actorKey: string): boolean {
    return ctx.hiddenActorKeySet.value.has(actorKey)
  }

  function hideActor(actorKey: string) {
    if (!actorKey || ctx.hiddenActorKeySet.value.has(actorKey))
      return
    ctx.hiddenActorKeys.value = [...ctx.hiddenActorKeys.value, actorKey]
  }

  function unhideActor(actorKey: string) {
    if (!ctx.hiddenActorKeySet.value.has(actorKey))
      return
    ctx.hiddenActorKeys.value = ctx.hiddenActorKeys.value.filter(key => key !== actorKey)
  }

  function isActorFavorite(actorKey: string): boolean {
    return ctx.favoriteActorKeySet.value.has(actorKey)
  }

  function toggleFavoriteActor(actorKey: string): boolean {
    if (!actorKey)
      return false
    if (ctx.favoriteActorKeySet.value.has(actorKey)) {
      ctx.favoriteActorKeys.value = ctx.favoriteActorKeys.value.filter(key => key !== actorKey)
      return false
    }
    ctx.favoriteActorKeys.value = [...ctx.favoriteActorKeys.value, actorKey]
    return true
  }

  function getActorNote(actorKey: string): string {
    return actorKey ? (ctx.actorNotes.value[actorKey] ?? '') : ''
  }

  function setActorNote(actorKey: string, note: string) {
    if (!actorKey)
      return
    const trimmed = note.trim()
    const next = { ...ctx.actorNotes.value }
    if (trimmed)
      next[actorKey] = trimmed
    else
      delete next[actorKey]
    ctx.actorNotes.value = next
  }

  function getMediaNote(mediaKey: string): string {
    return mediaKey ? (ctx.mediaNotes.value[mediaKey] ?? '') : ''
  }

  async function setMediaNote(
    mediaKey: string,
    note: string,
    options?: {
      syncToDriveFileIds?: string[]
      background?: boolean
      onSynced?: (res: { syncedCount: number, failedCount: number, truncated?: boolean }) => void
    },
  ): Promise<{ syncedCount: number, failedCount: number, truncated?: boolean, queued?: boolean }> {
    if (!mediaKey)
      return { syncedCount: 0, failedCount: 0 }
    const trimmed = note.trim()
    const next = { ...ctx.mediaNotes.value }
    if (trimmed)
      next[mediaKey] = trimmed
    else
      delete next[mediaKey]
    ctx.mediaNotes.value = next

    const fileIds = Array.from(new Set((options?.syncToDriveFileIds ?? []).filter(Boolean)))
    if (fileIds.length === 0)
      return { syncedCount: 0, failedCount: 0 }

    const syncFiles = async () => {
      let syncedCount = 0
      let failedCount = 0
      let truncated = false
      for (const fileId of fileIds) {
        const res = await pushUserNoteToFileDesc(fileId, trimmed)
        if (res.ok) {
          syncedCount += 1
        }
        else {
          failedCount += 1
          if (res.truncated)
            truncated = true
        }
      }
      return { syncedCount, failedCount, truncated }
    }

    if (options?.background) {
      void enqueueBackgroundDriveTask('同步片名备注到 115', async () => {
        const result = await syncFiles()
        options.onSynced?.(result)
      })
      return { syncedCount: 0, failedCount: 0, queued: true }
    }

    const result = await syncFiles()
    options?.onSynced?.(result)
    return result
  }

  async function syncMediaNoteFromDrive(mediaKey: string, fileId: string): Promise<string | null> {
    if (!mediaKey || !fileId)
      return null
    const remoteNote = await pullUserNoteFromFileDesc(fileId)
    if (remoteNote === null)
      return null
    if (remoteNote && remoteNote !== (ctx.mediaNotes.value[mediaKey] ?? '')) {
      ctx.mediaNotes.value = {
        ...ctx.mediaNotes.value,
        [mediaKey]: remoteNote,
      }
    }
    return remoteNote
  }

  function resolveActorStorageKey(
    name: string,
    explicitKey?: string,
    scope: 'jav' | 'cinema' = 'jav',
  ): string {
    if (explicitKey)
      return explicitKey
    const normalized = normalizeActressName(name) || name.trim().toLowerCase()
    if (scope === 'cinema')
      return `cinema:${normalized}`
    const matched = ctx.libraryIndex.value.actorStats.find(stat =>
      stat.key === normalized
      || stat.name === name
      || stat.aliases.includes(name),
    )
    return matched?.key ?? normalized
  }

  function getActorAvatarCandidates(actor: {
    key?: string
    name: string
    aliases?: string[]
    avatarUrl?: string
    scope?: 'jav' | 'cinema'
  }): string[] {
    const scope = actor.scope ?? 'jav'
    const key = resolveActorStorageKey(actor.name, actor.key, scope)
    const rawList: Array<string | undefined> = []

    if (scope === 'cinema') {
      rawList.push(ctx.customAvatarUrls.value[key], actor.avatarUrl)
    }
    else {
      rawList.push(
        ctx.customAvatarUrls.value[key],
        ctx.actorAvatars.value[actor.name],
        key ? ctx.actorAvatars.value[key] : undefined,
      )
      for (const alias of actor.aliases ?? []) {
        rawList.push(ctx.actorAvatars.value[alias])
        const aliasKey = normalizeActressName(alias)
        if (aliasKey)
          rawList.push(ctx.actorAvatars.value[aliasKey])
      }
      rawList.push(actor.avatarUrl)
    }

    const seen = new Set<string>()
    const result: string[] = []
    for (const raw of rawList) {
      const trimmed = raw?.trim()
      if (!trimmed || seen.has(trimmed))
        continue
      seen.add(trimmed)
      const proxied = proxiedAvatarUrls.get(trimmed)
      if (proxied && !seen.has(proxied)) {
        seen.add(proxied)
        result.push(proxied)
      }
      result.push(trimmed)
    }
    return result
  }

  function getActorAvatarUrl(actor: {
    key?: string
    name: string
    aliases?: string[]
    avatarUrl?: string
    scope?: 'jav' | 'cinema'
  }): string {
    return getActorAvatarCandidates(actor)[0] || ''
  }

  async function proxyFailedActorAvatar(
    actor: {
      key?: string
      name: string
      scope?: 'jav' | 'cinema'
    },
    failedUrl: string,
  ): Promise<string | null> {
    const rawUrl = failedUrl.trim()
    if (!rawUrl || rawUrl.startsWith('data:'))
      return null

    let targetUrl = rawUrl
    if (rawUrl.startsWith('blob:')) {
      const mapped = proxiedBlobToOriginal.get(rawUrl)
      if (!mapped)
        return null
      proxiedBlobToOriginal.delete(rawUrl)
      targetUrl = mapped
    }

    const scope = actor.scope ?? 'jav'
    const key = resolveActorStorageKey(actor.name, actor.key, scope)
    const cached = proxiedAvatarUrls.get(targetUrl)
    if (cached) {
      proxiedAvatarUrls.delete(targetUrl)
      proxiedAvatarUrls.set(targetUrl, cached)
      if (scope === 'jav') {
        ctx.actorAvatars.value = {
          ...ctx.actorAvatars.value,
          [actor.name]: cached,
          ...(key ? { [key]: cached } : {}),
        }
      }
      return cached
    }

    if (proxiedAttemptedUrls.has(targetUrl) || proxyingAvatarUrls.has(targetUrl))
      return null

    proxyingAvatarUrls.add(targetUrl)
    proxiedAttemptedUrls.add(targetUrl)
    await acquireAvatarProxySlot()
    try {
      const blob = await fetchCandidateBlob({
        url: targetUrl,
        referer: inferAvatarReferer(targetUrl),
      })
      const blobUrl = URL.createObjectURL(blob)
      if (proxiedAvatarUrls.size >= MAX_PROXIED_AVATAR_URLS) {
        const oldestEntry = proxiedAvatarUrls.entries().next().value
        if (oldestEntry) {
          const [oldestKey, oldestUrl] = oldestEntry
          proxiedAvatarUrls.delete(oldestKey)
          proxiedAttemptedUrls.delete(oldestKey)
          proxiedBlobToOriginal.set(oldestUrl, oldestKey)
          try {
            URL.revokeObjectURL(oldestUrl)
          }
          catch {
          }
        }
      }
      proxiedAvatarUrls.set(targetUrl, blobUrl)
      proxiedBlobToOriginal.set(blobUrl, targetUrl)
      if (scope === 'jav') {
        ctx.actorAvatars.value = {
          ...ctx.actorAvatars.value,
          [actor.name]: blobUrl,
          ...(key ? { [key]: blobUrl } : {}),
        }
      }
      return blobUrl
    }
    catch {
      return null
    }
    finally {
      proxyingAvatarUrls.delete(targetUrl)
      releaseAvatarProxySlot()
    }
  }

  function openCoverPicker(mediaKey: string) {
    const entry = ctx.libraryIndex.value.entryMap.get(mediaKey)
    if (!entry)
      return
    ctx.imagePickerTarget.value = {
      mode: 'cover',
      mediaKey,
      title: entry.meta?.title || entry.externalId || entry.files[0]?.name || '未命名作品',
      externalId: entry.externalId,
    }
  }

  function openAvatarPicker(actor: {
    key?: string
    name: string
    aliases?: string[]
    avatarUrl?: string
    scope?: 'jav' | 'cinema'
  }) {
    const scope = actor.scope ?? 'jav'
    const actorKey = resolveActorStorageKey(actor.name, actor.key, scope)
    if (scope === 'cinema') {
      ctx.imagePickerTarget.value = {
        mode: 'avatar',
        actorKey,
        name: actor.name,
        aliases: actor.aliases,
        avatarUrl: actor.avatarUrl,
        actorScope: 'cinema',
      }
      return
    }
    const stat = ctx.libraryIndex.value.actorStats.find(item => item.key === actorKey)
    ctx.imagePickerTarget.value = {
      mode: 'avatar',
      actorKey,
      name: stat?.name || actor.name,
      aliases: actor.aliases ?? stat?.aliases,
      avatarUrl: actor.avatarUrl ?? stat?.avatarUrl,
      actorScope: 'jav',
    }
  }

  function closeImagePicker() {
    ctx.imagePickerTarget.value = null
  }

  function bumpCustomCoverVersion(mediaKey: string) {
    ctx.customCoverVersions.value = {
      ...ctx.customCoverVersions.value,
      [mediaKey]: (ctx.customCoverVersions.value[mediaKey] ?? 0) + 1,
    }
  }

  async function applyCustomCover(mediaKey: string, blob: Blob, sourceLabel: string) {
    const { thumbBlob, fullBlob } = await compressCustomCover(blob)
    await saveCustomCover({
      kind: 'cover',
      mediaKey,
      thumbBlob,
      fullBlob,
      sourceLabel,
      updatedAt: Date.now(),
    })
    const nextKeys = new Set(ctx.customCoverKeys.value)
    nextKeys.add(mediaKey)
    ctx.customCoverKeys.value = nextKeys
    invalidatePosterThumbMemoryCache(mediaKey)
    bumpCustomCoverVersion(mediaKey)
  }

  async function resetCustomCover(mediaKey: string) {
    await removeCustomCover(mediaKey)
    const nextKeys = new Set(ctx.customCoverKeys.value)
    nextKeys.delete(mediaKey)
    ctx.customCoverKeys.value = nextKeys
    invalidatePosterThumbMemoryCache(mediaKey)
    bumpCustomCoverVersion(mediaKey)
  }

  async function applyCustomAvatar(actorKey: string, blob: Blob, sourceLabel: string) {
    const compressed = await compressCustomAvatar(blob)
    await saveCustomAvatar({
      kind: 'avatar',
      actorKey,
      blob: compressed,
      sourceLabel,
      updatedAt: Date.now(),
    })
    const prevUrl = ctx.customAvatarUrls.value[actorKey]
    if (prevUrl)
      URL.revokeObjectURL(prevUrl)
    ctx.customAvatarUrls.value = {
      ...ctx.customAvatarUrls.value,
      [actorKey]: URL.createObjectURL(compressed),
    }
  }

  async function resetCustomAvatar(actorKey: string) {
    await removeCustomAvatar(actorKey)
    const prevUrl = ctx.customAvatarUrls.value[actorKey]
    if (prevUrl)
      URL.revokeObjectURL(prevUrl)
    const next = { ...ctx.customAvatarUrls.value }
    delete next[actorKey]
    ctx.customAvatarUrls.value = next
  }

  function getActorMergeGroup(actorKeyOrName: string): CustomActorMergeGroup | undefined {
    const key = normalizeActorMergeKey(actorKeyOrName)
    if (!key)
      return undefined
    return ctx.customActorMerges.value.find((group) => {
      if (group.id === key || normalizeActorMergeKey(group.canonical) === key)
        return true
      return group.aliases.some(alias => normalizeActorMergeKey(alias) === key)
    })
  }

  function mergeActors(canonicalName: string, aliasNames: string[]): CustomActorMergeGroup | null {
    const canonicalKey = normalizeActorMergeKey(canonicalName)
    if (!canonicalKey)
      return null

    const sourceNames = [canonicalName, ...aliasNames].map(item => item.trim()).filter(Boolean)
    const oldKeys = Array.from(new Set(
      sourceNames
        .map(name => resolveActorStorageKey(name))
        .filter(key => key && key !== canonicalKey),
    ))

    const nextGroups = mergeActorGroups(ctx.customActorMerges.value, canonicalName, aliasNames)
    const created = nextGroups.find(group => group.id === canonicalKey) ?? null
    ctx.customActorMerges.value = nextGroups

    if (oldKeys.length > 0) {
      const hasAnyFavorite = ctx.favoriteActorKeySet.value.has(canonicalKey)
        || oldKeys.some(key => ctx.favoriteActorKeySet.value.has(key))
      if (hasAnyFavorite) {
        const oldKeySet = new Set(oldKeys)
        const filtered = ctx.favoriteActorKeys.value.filter(key => !oldKeySet.has(key))
        if (!filtered.includes(canonicalKey))
          filtered.push(canonicalKey)
        ctx.favoriteActorKeys.value = filtered
      }

      const allHidden = (ctx.hiddenActorKeySet.value.has(canonicalKey) || oldKeys.length > 0)
        && oldKeys.every(key => ctx.hiddenActorKeySet.value.has(key))
        && (ctx.hiddenActorKeySet.value.has(canonicalKey) || !ctx.libraryIndex.value.actorStats.some(stat => stat.key === canonicalKey))
      const oldHiddenSet = new Set(oldKeys)
      const nextHidden = ctx.hiddenActorKeys.value.filter(key => !oldHiddenSet.has(key))
      if (allHidden && !nextHidden.includes(canonicalKey))
        nextHidden.push(canonicalKey)
      if (nextHidden.length !== ctx.hiddenActorKeys.value.length)
        ctx.hiddenActorKeys.value = nextHidden

      const noteParts: string[] = []
      const existingCanonicalNote = ctx.actorNotes.value[canonicalKey]?.trim()
      if (existingCanonicalNote)
        noteParts.push(existingCanonicalNote)
      const nextNotes = { ...ctx.actorNotes.value }
      for (const oldKey of oldKeys) {
        const oldNote = nextNotes[oldKey]?.trim()
        if (oldNote && !noteParts.includes(oldNote))
          noteParts.push(oldNote)
        delete nextNotes[oldKey]
      }
      if (noteParts.length > 0)
        nextNotes[canonicalKey] = noteParts.join(' · ')
      ctx.actorNotes.value = nextNotes

      if (!ctx.customAvatarUrls.value[canonicalKey]) {
        const donorKey = oldKeys.find(key => Boolean(ctx.customAvatarUrls.value[key]))
        if (donorKey) {
          const donorUrl = ctx.customAvatarUrls.value[donorKey]!
          ctx.customAvatarUrls.value = {
            ...ctx.customAvatarUrls.value,
            [canonicalKey]: donorUrl,
          }
          void getCustomAvatar(donorKey)
            .then((record) => {
              if (!record)
                return
              return saveCustomAvatar({
                ...record,
                actorKey: canonicalKey,
                updatedAt: Date.now(),
              })
            })
            .catch(() => undefined)
        }
      }
    }

    const targetName = created?.canonical ?? canonicalName.trim()
    const avatarCandidates = Array.from(new Set([
      targetName,
      canonicalName.trim(),
      canonicalKey,
      ...sourceNames,
      ...oldKeys,
      ...sourceNames.map(normalizeActorMergeKey),
    ].filter(Boolean)))
    const inheritedAvatarUrl = avatarCandidates
      .map(key => ctx.actorAvatars.value[key])
      .find(url => Boolean(url))
    if (inheritedAvatarUrl) {
      const nextAvatars = { ...ctx.actorAvatars.value }
      let avatarUpdated = false
      if (targetName && !nextAvatars[targetName]) {
        nextAvatars[targetName] = inheritedAvatarUrl
        avatarUpdated = true
      }
      if (!nextAvatars[canonicalKey]) {
        nextAvatars[canonicalKey] = inheritedAvatarUrl
        avatarUpdated = true
      }
      if (avatarUpdated)
        ctx.actorAvatars.value = nextAvatars
    }

    ctx.checkedAvatarActors.delete(targetName)
    ctx.checkedAvatarActors.delete(canonicalName.trim())

    if (ctx.filter.actor) {
      const currentFilterKey = normalizeActorMergeKey(ctx.filter.actor)
      const mergedKeys = new Set([canonicalKey, ...oldKeys, ...sourceNames.map(normalizeActorMergeKey)])
      if (currentFilterKey && mergedKeys.has(currentFilterKey) && created)
        ctx.filter.actor = created.canonical
    }

    ctx.rebuildIndexOnly()
    if (targetName && !ctx.actorAvatars.value[targetName])
      void matchSpecificActorAvatars([targetName])
    return created
  }

  function unmergeActorAlias(groupId: string, aliasName: string) {
    ctx.customActorMerges.value = removeAliasFromActorMergeGroup(
      ctx.customActorMerges.value,
      groupId,
      aliasName,
    )
    ctx.rebuildIndexOnly()
  }

  function dissolveActorMergeGroup(groupId: string) {
    ctx.customActorMerges.value = removeActorMergeGroup(ctx.customActorMerges.value, groupId)
    ctx.rebuildIndexOnly()
  }

  return {
    matchActorAvatars,
    matchSpecificActorAvatars,
    pauseActorAvatarMatch,
    isActorHidden,
    hideActor,
    unhideActor,
    isActorFavorite,
    toggleFavoriteActor,
    getActorNote,
    setActorNote,
    getMediaNote,
    setMediaNote,
    syncMediaNoteFromDrive,
    resolveActorStorageKey,
    getActorAvatarCandidates,
    getActorAvatarUrl,
    proxyFailedActorAvatar,
    setActorAvatarFallback,
    openCoverPicker,
    openAvatarPicker,
    closeImagePicker,
    bumpCustomCoverVersion,
    applyCustomCover,
    resetCustomCover,
    applyCustomAvatar,
    resetCustomAvatar,
    getActorMergeGroup,
    mergeActors,
    unmergeActorAlias,
    dissolveActorMergeGroup,
  }
}
