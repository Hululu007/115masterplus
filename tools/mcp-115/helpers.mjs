const MAX_BATCH_SIZE = 100
const ILLEGAL_NAME_RE = /[\\/\0]/

function normalizeIds(rawIds, actionName) {
  if (!Array.isArray(rawIds) || rawIds.length === 0)
    throw new Error(`${actionName}: file_ids 不能为空`)
  if (rawIds.length > MAX_BATCH_SIZE)
    throw new Error(`${actionName}: 单次最多操作 ${MAX_BATCH_SIZE} 项（当前 ${rawIds.length} 项）`)

  const ids = rawIds.map(id => String(id).trim()).filter(Boolean)
  if (ids.length !== rawIds.length)
    throw new Error(`${actionName}: file_ids 包含空值`)
  if (ids.includes('0'))
    throw new Error(`${actionName}: 禁止操作根目录 (id=0)`)
  return ids
}

/**
 * 构造移入回收站表单参数（/rb/delete），绝不永久删除
 */
export function buildTrashForm(fileIds, pid = '0') {
  const ids = normalizeIds(fileIds, 'trash_files')
  const form = {
    pid: String(pid).trim() || '0',
    ignore_warn: '1',
  }
  ids.forEach((id, idx) => {
    form[`fid[${idx}]`] = id
  })
  return form
}

/**
 * 构造移动文件/目录表单参数（/files/move）
 */
export function buildMoveForm(fileIds, targetCid) {
  const ids = normalizeIds(fileIds, 'move_files')
  const target = String(targetCid ?? '').trim()
  if (!target)
    throw new Error('move_files: target_cid 不能为空')
  if (ids.includes(target))
    throw new Error(`move_files: 禁止将目录自身 (${target}) 移动到自己内部`)

  const form = { pid: target }
  ids.forEach((id, idx) => {
    form[`fid[${idx}]`] = id
  })
  return form
}

/**
 * 构造批量重命名表单参数（/files/batch_rename）
 */
export function buildRenameForm(items) {
  if (!Array.isArray(items) || items.length === 0)
    throw new Error('rename_files: items 不能为空')
  if (items.length > MAX_BATCH_SIZE)
    throw new Error(`rename_files: 单次最多重命名 ${MAX_BATCH_SIZE} 项`)

  const form = {}
  for (const item of items) {
    const id = String(item?.id ?? '').trim()
    const newName = String(item?.new_name ?? '').trim()
    if (!id || id === '0')
      throw new Error('rename_files: 文件/目录 id 无效（禁止操作根目录 0）')
    if (!newName || ILLEGAL_NAME_RE.test(newName))
      throw new Error(`rename_files: 新名称 "${newName}" 为空或包含非法字符 (/ \\ \\0)`)
    form[`files_new_name[${id}]`] = newName
  }
  return form
}

/**
 * 构造新建目录表单参数（/files/add）
 */
export function buildCreateFolderForm(parentCid = '0', name) {
  const cname = String(name ?? '').trim()
  if (!cname || ILLEGAL_NAME_RE.test(cname))
    throw new Error(`create_folder: 目录名 "${cname}" 为空或包含非法字符 (/ \\ \\0)`)
  return {
    pid: String(parentCid ?? '0').trim() || '0',
    cname,
  }
}

/**
 * 构造文件星标表单参数（/files/star）
 */
export function buildStarForm(fileIds, starred) {
  const ids = normalizeIds(fileIds, 'star_files')
  return {
    file_id: ids.join(','),
    star: starred ? '1' : '0',
  }
}

/**
 * 归一化演员名（去空格并转小写，用于模糊与别名匹配）
 */
export function normalizeActorKey(name) {
  return String(name ?? '').trim().replace(/\s+/g, '').toLowerCase()
}

/**
 * 根据 actorAliases 构建规范名与别名之间的等价集合映射
 */
export function buildActorAliasMap(actorAliases = {}) {
  const aliasGroups = new Map()
  if (!actorAliases || typeof actorAliases !== 'object')
    return aliasGroups

  for (const [canonical, aliases] of Object.entries(actorAliases)) {
    const names = [canonical, ...(Array.isArray(aliases) ? aliases : [])]
      .map(v => String(v ?? '').trim())
      .filter(Boolean)
    const keys = Array.from(new Set(names.map(normalizeActorKey).filter(Boolean)))
    if (keys.length === 0)
      continue
    const groupSet = new Set(keys)
    for (const k of keys) {
      const existing = aliasGroups.get(k)
      if (existing) {
        for (const ek of existing) groupSet.add(ek)
      }
    }
    for (const k of groupSet)
      aliasGroups.set(k, groupSet)
  }
  return aliasGroups
}

function buildExpandedActorKeySet(names = [], aliasMap = new Map()) {
  const keys = new Set()
  for (const name of Array.isArray(names) ? names : []) {
    const key = normalizeActorKey(name)
    if (!key)
      continue
    keys.add(key)
    const group = aliasMap.get(key)
    if (group) {
      for (const aliasKey of group)
        keys.add(aliasKey)
    }
  }
  return keys
}

function resolveMarkerCount(entry) {
  const count = Number(entry?.markerCount)
  if (Number.isFinite(count) && count >= 0)
    return Math.floor(count)
  return entry?.marked ? 1 : 0
}

function buildActorGenderLookup(actorGenders = {}) {
  const lookup = new Map()
  if (!actorGenders || typeof actorGenders !== 'object')
    return lookup
  for (const [name, gender] of Object.entries(actorGenders)) {
    if (gender !== 'female' && gender !== 'male')
      continue
    const key = normalizeActorKey(name)
    if (key)
      lookup.set(key, gender)
  }
  return lookup
}

function resolveActorGender(name, genderLookup, aliasMap) {
  const key = normalizeActorKey(name)
  if (!key)
    return null
  const direct = genderLookup.get(key)
  if (direct)
    return direct
  const group = aliasMap.get(key)
  if (group) {
    for (const aliasKey of group) {
      const aliasGender = genderLookup.get(aliasKey)
      if (aliasGender)
        return aliasGender
    }
  }
  return null
}

/**
 * 按演员名（自动联动曾用名/合并关系 + 模糊匹配）查询已同步的影视库刮削索引
 */
export function queryLibraryByActor(index, { actor, limit = 100, minSizeMb = 0, kind = 'all' } = {}) {
  const rawQuery = String(actor ?? '').trim()
  const queryKey = normalizeActorKey(rawQuery)
  if (!queryKey)
    throw new Error('query_library_by_actor: actor 不能为空')

  const entries = Array.isArray(index?.entries) ? index.entries : []
  const aliasMap = buildActorAliasMap(index?.actorAliases)
  const expandedKeys = aliasMap.get(queryKey) ?? new Set([queryKey])
  const minBytes = Math.max(0, Number(minSizeMb) || 0) * 1024 * 1024

  const matchedActorsSet = new Set()
  const matchedEntries = []

  for (const entry of entries) {
    if (!entry || typeof entry !== 'object')
      continue
    if (kind !== 'all' && entry.kind && entry.kind !== kind)
      continue

    const entryActors = Array.isArray(entry.actors) ? entry.actors : []
    let hitActor = false
    for (const a of entryActors) {
      const ak = normalizeActorKey(a)
      if (!ak)
        continue
      if (expandedKeys.has(ak) || ak.includes(queryKey) || queryKey.includes(ak)) {
        matchedActorsSet.add(String(a))
        hitActor = true
      }
    }
    if (!hitActor)
      continue

    const files = (Array.isArray(entry.files) ? entry.files : [])
      .filter(f => (Number(f?.size) || 0) >= minBytes)
    if (minBytes > 0 && files.length === 0)
      continue

    matchedEntries.push({
      mediaKey: entry.mediaKey ?? '',
      externalId: entry.externalId ?? '',
      title: entry.title ?? '',
      kind: entry.kind ?? 'jav',
      year: entry.year ?? null,
      actors: entryActors,
      starred: Boolean(entry.starred),
      marked: Boolean(entry.marked),
      markerCount: resolveMarkerCount(entry),
      files,
    })
  }

  const maxItems = Math.max(1, Math.min(500, Number(limit) || 100))
  const sliced = matchedEntries.slice(0, maxItems)
  let totalFiles = 0
  let totalSizeBytes = 0
  for (const item of matchedEntries) {
    totalFiles += item.files.length
    for (const f of item.files)
      totalSizeBytes += Number(f?.size) || 0
  }

  return {
    matchedActors: Array.from(matchedActorsSet),
    totalEntries: matchedEntries.length,
    returnedEntries: sliced.length,
    totalFiles,
    totalSizeBytes,
    entries: sliced,
  }
}

/**
 * 多关键词交集搜索已同步的影视库刮削索引（支持空格分隔的多词 AND 匹配）
 */
export function searchLibraryIndex(
  index,
  {
    keyword = '',
    genre = '',
    year,
    onlyStarred = false,
    onlyMarked = false,
    onlyFavoriteActors = false,
    actorGender = 'all',
    limit = 100,
  } = {},
) {
  const entries = Array.isArray(index?.entries) ? index.entries : []
  const tokens = String(keyword ?? '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  const genreQuery = String(genre ?? '').trim().toLowerCase()
  const targetYear = year !== undefined && year !== null && year !== '' ? Number(year) : null
  const aliasMap = buildActorAliasMap(index?.actorAliases)
  const favoriteKeySet = onlyFavoriteActors
    ? buildExpandedActorKeySet(index?.favoriteActors, aliasMap)
    : null
  const targetGender = actorGender === 'female' || actorGender === 'male' ? actorGender : 'all'
  const genderLookup = targetGender !== 'all' ? buildActorGenderLookup(index?.actorGenders) : null

  const matchedEntries = []
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object')
      continue
    if (onlyStarred && !entry.starred)
      continue
    if (onlyMarked && !entry.marked)
      continue
    if (targetYear && Number(entry.year) !== targetYear)
      continue
    if (favoriteKeySet) {
      const entryActors = Array.isArray(entry.actors) ? entry.actors : []
      if (!entryActors.some(a => favoriteKeySet.has(normalizeActorKey(a))))
        continue
    }
    if (genderLookup) {
      const entryActors = Array.isArray(entry.actors) ? entry.actors : []
      if (!entryActors.some(a => resolveActorGender(a, genderLookup, aliasMap) === targetGender))
        continue
    }

    const genres = Array.isArray(entry.genres) ? entry.genres : []
    if (genreQuery && !genres.some(g => String(g).toLowerCase().includes(genreQuery)))
      continue

    if (tokens.length > 0) {
      const files = Array.isArray(entry.files) ? entry.files : []
      const haystack = [
        entry.externalId,
        entry.title,
        ...(Array.isArray(entry.actors) ? entry.actors : []),
        ...genres,
        ...files.map(f => f?.name),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      if (!tokens.every(tok => haystack.includes(tok)))
        continue
    }

    matchedEntries.push({
      ...entry,
      markerCount: resolveMarkerCount(entry),
    })
  }

  const maxItems = Math.max(1, Math.min(500, Number(limit) || 100))
  const sliced = matchedEntries.slice(0, maxItems)
  let totalFiles = 0
  for (const item of matchedEntries)
    totalFiles += Array.isArray(item.files) ? item.files.length : 0

  return {
    totalEntries: matchedEntries.length,
    returnedEntries: sliced.length,
    totalFiles,
    entries: sliced,
  }
}

/**
 * 列出已同步索引中的收藏演员及其关联作品数、打点数与总体积
 */
export function listFavoriteActors(index) {
  const rawFavorites = Array.isArray(index?.favoriteActors) ? index.favoriteActors : []
  const favorites = Array.from(new Set(rawFavorites.map(a => String(a ?? '').trim()).filter(Boolean)))
  const entries = Array.isArray(index?.entries) ? index.entries : []
  const aliasMap = buildActorAliasMap(index?.actorAliases)
  const genderLookup = buildActorGenderLookup(index?.actorGenders)

  const items = favorites.map((name) => {
    const keySet = buildExpandedActorKeySet([name], aliasMap)
    let entryCount = 0
    let markedCount = 0
    let totalSizeBytes = 0

    for (const entry of entries) {
      if (!entry || typeof entry !== 'object')
        continue
      const entryActors = Array.isArray(entry.actors) ? entry.actors : []
      if (!entryActors.some(a => keySet.has(normalizeActorKey(a))))
        continue
      entryCount += 1
      if (entry.marked || resolveMarkerCount(entry) > 0)
        markedCount += 1
      for (const f of Array.isArray(entry.files) ? entry.files : [])
        totalSizeBytes += Number(f?.size) || 0
    }

    return {
      name,
      gender: resolveActorGender(name, genderLookup, aliasMap),
      entryCount,
      markedCount,
      totalSizeBytes,
    }
  })

  return {
    totalFavoriteActors: items.length,
    favoriteActors: items,
  }
}
