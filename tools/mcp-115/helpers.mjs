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
