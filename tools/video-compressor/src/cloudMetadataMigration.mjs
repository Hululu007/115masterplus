import { encodeVideoMetaIntoDesc } from './videoDescMeta.mjs'

/**
 * 从 115 /files 条目或账本条目中提取标签 ID、标签名与星标状态
 * @param {object} rawItem
 */
export function extractCloudMetadataFromItem(rawItem) {
  if (!rawItem || typeof rawItem !== 'object')
    return { starred: false, labelIds: [], labelNames: [] }

  const starred = rawItem.m === 1 || rawItem.m === '1' || rawItem.is_m === 1 || rawItem.is_m === '1' || Boolean(rawItem.starred)
  const labelIds = []
  const labelNames = []

  const rawFl = Array.isArray(rawItem.fl) ? rawItem.fl : (Array.isArray(rawItem.labels) ? rawItem.labels : [])
  for (const label of rawFl) {
    if (typeof label === 'string') {
      const name = label.trim()
      if (name)
        labelNames.push(name)
      continue
    }
    if (label && typeof label === 'object') {
      if (label.id !== undefined && label.id !== null && String(label.id).trim())
        labelIds.push(String(label.id).trim())
      if (typeof label.name === 'string' && label.name.trim())
        labelNames.push(label.name.trim())
    }
  }

  return {
    starred,
    labelIds: Array.from(new Set(labelIds)),
    labelNames: Array.from(new Set(labelNames)),
  }
}

/**
 * 将标签名称解析为 115 标签 ID（调用 /label/list）
 */
export async function resolveLabelIds({ req, labelIds = [], labelNames = [] }) {
  const result = new Set(labelIds.map(String).map(s => s.trim()).filter(Boolean))
  const pendingNames = labelNames.map(String).map(s => s.trim()).filter(Boolean)
  if (pendingNames.length === 0)
    return Array.from(result)

  const resp = await req.get('https://webapi.115.com/label/list?limit=1000')
  const json = await resp.json()
  const list = Array.isArray(json?.data?.list) ? json.data.list : (Array.isArray(json?.data) ? json.data : [])
  const nameToId = new Map()
  for (const item of list) {
    if (item && typeof item === 'object' && item.id !== undefined && item.name)
      nameToId.set(String(item.name).trim(), String(item.id).trim())
  }
  for (const name of pendingNames) {
    const id = nameToId.get(name)
    if (id)
      result.add(id)
  }
  return Array.from(result)
}

/**
 * 读取指定 fid 的 115 文件备注原文
 */
export async function fetchFileDesc({ req, fid }) {
  const target = String(fid ?? '').trim()
  if (!target)
    return ''
  const resp = await req.get(`https://webapi.115.com/files/desc?file_id=${encodeURIComponent(target)}&compat=1&new_html=1&format=json`)
  const json = await resp.json()
  if (!json?.state)
    throw new Error(`files/desc get failed: ${JSON.stringify(json)}`)
  return String(json.desc ?? json.file_desc ?? '')
}

/**
 * 将原片的星标、网盘文字标签与文件备注（含打点 / [115M:VIDEO:v1] / 用户手写）迁移到替换后的新 fid，
 * 并可将压制履历（compressionMeta）合并写入新文件备注
 */
export async function migrateCloudMetadata({
  req,
  newFid,
  oldFid,
  sourceDesc,
  compressionMeta,
  starred = false,
  labelIds = [],
  labelNames = [],
}) {
  const targetFid = String(newFid ?? '').trim()
  if (!targetFid)
    throw new Error('Missing newFid for cloud metadata migration')

  let starredMigrated = false
  if (starred) {
    const starBody = new URLSearchParams()
    starBody.set('file_id', targetFid)
    starBody.set('star', '1')
    const starResp = await req.post('https://webapi.115.com/files/star', { body: starBody.toString() })
    const starJson = await starResp.json()
    if (!starJson?.state)
      throw new Error(`files/star failed: ${JSON.stringify(starJson)}`)
    starredMigrated = true
  }

  const resolvedIds = await resolveLabelIds({ req, labelIds, labelNames })
  if (resolvedIds.length > 0) {
    const labelBody = new URLSearchParams()
    labelBody.set('fid', targetFid)
    labelBody.set('file_label', resolvedIds.join(','))
    const editResp = await req.post('https://webapi.115.com/files/edit', { body: labelBody.toString() })
    const editJson = await editResp.json()
    if (!editJson?.state)
      throw new Error(`files/edit failed: ${JSON.stringify(editJson)}`)
  }

  const shouldMigrateDesc = Boolean(oldFid) || sourceDesc !== undefined || Boolean(compressionMeta)
  if (!shouldMigrateDesc) {
    return {
      starredMigrated,
      labelIdsMigrated: resolvedIds,
    }
  }

  let baseDesc = typeof sourceDesc === 'string' ? sourceDesc : ''
  if (sourceDesc === undefined && oldFid)
    baseDesc = await fetchFileDesc({ req, fid: oldFid })

  let finalDesc = baseDesc
  if (compressionMeta && typeof compressionMeta === 'object') {
    const encoded = encodeVideoMetaIntoDesc(baseDesc, compressionMeta)
    if (!encoded.truncated)
      finalDesc = encoded.desc
  }

  let descMigrated = false
  if (finalDesc.trim()) {
    const descBody = new URLSearchParams()
    descBody.set('file_id', targetFid)
    descBody.set('file_desc', finalDesc)
    const descResp = await req.post('https://webapi.115.com/files/desc', { body: descBody.toString() })
    const descJson = await descResp.json()
    if (!descJson?.state)
      throw new Error(`files/desc set failed: ${JSON.stringify(descJson)}`)
    descMigrated = true
  }

  return {
    starredMigrated,
    labelIdsMigrated: resolvedIds,
    descMigrated,
  }
}

/**
 * 从全盘账本导出精简的已替换映射文件，供 115master 一键导入还原排序与本地数据
 */
export function exportReplacedMigrations(ledger) {
  const entries = ledger?.entries && typeof ledger.entries === 'object' ? Object.values(ledger.entries) : []
  const migrations = []
  for (const entry of entries) {
    if (!entry || entry.status !== 'replaced' || !entry.fid || !entry.newFid)
      continue
    migrations.push({
      oldFid: String(entry.fid),
      newFid: String(entry.newFid),
      ...(entry.cid ? { cid: String(entry.cid) } : {}),
      ...(entry.name ? { name: String(entry.name) } : {}),
      ...(entry.utime ? { utime: Number(entry.utime) } : {}),
      ...(entry.starred ? { starred: true } : {}),
      ...(Array.isArray(entry.labels) && entry.labels.length > 0 ? { labels: entry.labels } : {}),
    })
  }
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    count: migrations.length,
    migrations,
  }
}
