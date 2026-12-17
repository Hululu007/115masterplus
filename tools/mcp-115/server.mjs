#!/usr/bin/env node
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
/**
 * 115 网盘本地 MCP 服务器
 *
 * - MCP 传输：stdio（由 DSH dsh-mcp-client 拉起）
 * - Cookie 来源：
 *   1. 配置文件（默认 %USERPROFILE%\.115-mcp\config.json，可由 MCP_115_CONFIG 覆盖）
 *   2. 本地 HTTP 桥：POST http://127.0.0.1:26315/cookie {"cookie": "..."}（配合 cookie-bridge.user.js）
 *
 * 工具（只读 + 安全写操作）：
 * - list_files { cid?, page?, page_size?, search_value?, order?, asc? }
 * - get_cookie_status {}
 * - trash_files { file_ids, pid?, dry_run? } （仅移入回收站，绝不永久删除）
 * - move_files { file_ids, target_cid, dry_run? }
 * - rename_files { items, dry_run? }
 * - create_folder { parent_cid?, name }
 * - star_files { file_ids, starred }
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import {
  buildCreateFolderForm,
  buildMoveForm,
  buildRenameForm,
  buildStarForm,
  buildTrashForm,
  listFavoriteActors,
  queryLibraryByActor,
  searchLibraryIndex,
} from './helpers.mjs'
import {
  DEFAULT_QR_APP,
  SUPPORTED_QR_APPS,
  canAutoOpenGui,
  exchangeQrCodeForCookie,
  extractUidSlot,
  fetchTerminalQr,
  normalizeQrApp,
  openQrImageInViewer,
  pollQrStatus,
  readSavedQrApp,
  requestQrToken,
  shouldPreserveIndependentSlot,
  verifyCookie,
} from './qr-login.mjs'

const CONFIG_PATH = process.env.MCP_115_CONFIG
  ?? path.join(os.homedir(), '.115-mcp', 'config.json')
const LIBRARY_INDEX_PATH = path.join(path.dirname(CONFIG_PATH), 'library-index.json')
const REPLACED_MIGRATIONS_PATH = process.env.MCP_115_REPLACED_MIGRATIONS_PATH
  ?? path.join(os.homedir(), 'Library', 'Caches', 'dev-builds', 'video-compressor', 'replaced-migrations.json')
const BRIDGE_PORT = Number(process.env.MCP_115_BRIDGE_PORT ?? 26315)
const FILES_API = 'https://webapi.115.com/files'
const WEB_API_ORIGIN = 'https://webapi.115.com'
const TASK_TIMEOUT_MS = 30_000

/** 浏览器代理任务队列：油猴脚本轮询 GET /task 领取任务，POST /result 回传结果 */
const taskQueue = []
const taskWaiters = new Set()
const pendingTasks = new Map()

function nextQueuedTask() {
  return taskQueue.shift() ?? null
}

function enqueueTask(url, { method = 'GET', body } = {}) {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID()
    const task = { id, url, method, body, createdAt: Date.now(), delivered: false }
    taskQueue.push(task)
    pendingTasks.set(id, { task, resolve, reject })
    const waiters = [...taskWaiters]
    taskWaiters.clear()
    for (const wake of waiters) wake()
    setTimeout(() => {
      if (!pendingTasks.has(id))
        return
      pendingTasks.delete(id)
      const idx = taskQueue.indexOf(task)
      if (idx >= 0)
        taskQueue.splice(idx, 1)
      reject(new Error('浏览器代理超时：请确认已打开 115 页面且油猴桥脚本在运行（v0.3.0+）'))
    }, TASK_TIMEOUT_MS)
  })
}

function loadCookie() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'))
    const cookie = String(raw.cookie ?? '').trim()
    return cookie || null
  }
  catch {
    return null
  }
}

function loadCookieMeta() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'))
    const cookie = String(raw.cookie ?? '').trim()
    if (!cookie)
      return { hasCookie: false, app: null, uidSlot: null, updatedAt: null }
    return {
      hasCookie: true,
      app: raw.app ? String(raw.app) : null,
      uidSlot: raw.uidSlot ? String(raw.uidSlot) : extractUidSlot(cookie),
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : null,
    }
  }
  catch {
    return { hasCookie: false, app: null, uidSlot: null, updatedAt: null }
  }
}

function saveCookie(cookie, meta = {}) {
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true })
  const uidSlot = meta.uidSlot ?? extractUidSlot(cookie)
  const payload = {
    cookie,
    ...(meta.app ? { app: meta.app } : {}),
    ...(uidSlot ? { uidSlot } : {}),
    updatedAt: Date.now(),
  }
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 })
}

let lastBridgePollAt = 0

function isBrowserBridgeActive() {
  return Date.now() - lastBridgePollAt <= 25_000
}

function assertCookieOrBridge(cookie) {
  if (!cookie && !isBrowserBridgeActive()) {
    throw new Error(
      '未配置 115 Cookie（且未检测到浏览器桥接）。请立即调用 start_qr_login 自动弹出扫码登录二维码，再调用 poll_qr_login 完成登录。',
    )
  }
}

async function call115(params) {
  const url = new URL(FILES_API)
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '')
      url.searchParams.set(k, String(v))
  }
  const cookie = loadCookie()
  assertCookieOrBridge(cookie)
  const data = cookie ? await directFetch(url, cookie) : await proxyFetchJson(url.href)
  if (!data.state) {
    throw new Error(`115 API 返回失败（可能是登录态失效，请调用 start_qr_login 自动弹出登录二维码重新授权）: ${JSON.stringify({
      state: data.state,
      error: data.error ?? data.message ?? null,
      noLogin: data.noLogin ?? null,
    })}`)
  }
  return data
}

async function call115Post(endpoint, formFields) {
  const url = new URL(endpoint, WEB_API_ORIGIN)
  const form = new URLSearchParams()
  for (const [k, v] of Object.entries(formFields)) {
    if (v !== undefined && v !== null)
      form.set(k, String(v))
  }
  const body = form.toString()
  const cookie = loadCookie()
  assertCookieOrBridge(cookie)
  const data = cookie
    ? await directFetch(url, cookie, { method: 'POST', body })
    : await proxyFetchJson(url.href, { method: 'POST', body })
  if (!data.state) {
    throw new Error(`115 API 返回失败（如为登录态失效请调用 start_qr_login 自动弹出登录二维码重新授权）: ${JSON.stringify({
      state: data.state,
      errno: data.errno ?? null,
      error: data.error ?? data.message ?? null,
      noLogin: data.noLogin ?? null,
    })}`)
  }
  return data
}

async function directFetch(url, cookie, { method = 'GET', body } = {}) {
  const headers = {
    cookie,
    'user-agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
    'referer': 'https://115.com/',
    'origin': 'https://115.com',
  }
  if (method === 'POST')
    headers['content-type'] = 'application/x-www-form-urlencoded; charset=UTF-8'

  const res = await fetch(url, {
    method,
    headers,
    ...(body !== undefined ? { body } : {}),
  })
  if (!res.ok)
    throw new Error(`115 API HTTP ${res.status}`)
  return res.json()
}

/** 通过油猴脚本代理：GM_xmlhttpRequest 自动携带浏览器登录态（含 httpOnly） */
async function proxyFetchJson(url, options = {}) {
  return enqueueTask(url, options)
}

function normalizeItem(item) {
  const isDir = item.fid === undefined
  return {
    id: isDir ? item.cid : item.fid,
    name: item.n,
    type: isDir ? 'dir' : 'file',
    parentId: item.pid,
    size: isDir ? undefined : item.s,
    ext: isDir ? undefined : item.ico,
    stars: item.stars ?? 0,
    updateTime: item.te,
    pickCode: item.pc,
  }
}

function summarize(data, offset) {
  const list = (data.data ?? []).map(normalizeItem)
  return {
    count: data.count,
    total: data.total,
    offset,
    list,
    hasMore: (offset ?? 0) + list.length < (data.count ?? 0),
    folderName: data.path?.map(p => p.name).join(' / '),
  }
}

const server = new McpServer({ name: 'drive115', version: '0.2.0' })

server.registerTool(
  'list_files',
  {
    title: 'List 115 drive files',
    description:
      '列出 115 网盘目录内容或按关键词搜索。cid=0 为根目录；传 search_value 时进行全局搜索，忽略 cid。',
    inputSchema: {
      cid: z.number().int().default(0).describe('目录 id，0 = 根目录'),
      page: z.number().int().min(1).default(1).describe('页码，从 1 开始'),
      page_size: z.number().int().min(1).max(1150).default(50).describe('每页条数'),
      search_value: z.string().optional().describe('关键词，提供时执行全局搜索'),
      order: z
        .enum(['user_ptime', 'file_name', 'file_size', 'file_type'])
        .default('user_ptime')
        .describe('排序字段'),
      asc: z.boolean().default(false).describe('是否升序'),
    },
  },
  async ({ cid, page, page_size, search_value, order, asc }) => {
    const offset = (page - 1) * page_size
    const data = await call115({
      cid: search_value ? undefined : cid,
      offset,
      pagesize: page_size,
      limit: page_size,
      o: order,
      asc: asc ? 1 : 0,
      show_count: 1,
      format: 'json',
      search_value,
    })
    return { content: [{ type: 'text', text: JSON.stringify(summarize(data, offset), null, 2) }] }
  },
)

server.registerTool(
  'get_cookie_status',
  {
    title: 'Check 115 cookie status',
    description: '检查是否已配置 115 Cookie 及配置文件位置（不返回 Cookie 内容）。',
    inputSchema: {},
  },
  async () => {
    const meta = loadCookieMeta()
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          configured: meta.hasCookie,
          app: meta.app,
          uidSlot: meta.uidSlot,
          updatedAt: meta.updatedAt,
          configPath: CONFIG_PATH,
          bridgePort: BRIDGE_PORT,
          libraryIndex: getLibraryIndexSummary(),
        }),
      }],
    }
  },
)

const qrSessions = new Map()
const QR_SESSION_TTL_MS = 10 * 60 * 1000

function pruneQrSessions() {
  const cutoff = Date.now() - QR_SESSION_TTL_MS
  for (const [id, session] of qrSessions.entries()) {
    if (session.createdAt < cutoff)
      qrSessions.delete(id)
  }
}

server.registerTool(
  'start_qr_login',
  {
    title: 'Start 115 QR-code login for an independent client slot',
    description:
      '发起 115 独立客户端槽位扫码登录（无需打开浏览器）。桌面环境默认自动弹出二维码图片窗口，并自动复用本机上次绑定的槽位（不同机器绑定不同 app，如 Mac 用 alipaymini、4090 用 tv，日常浏览器保留 web，互不踢线）。',
    inputSchema: {
      app: z
        .enum(SUPPORTED_QR_APPS)
        .optional()
        .describe('独立客户端槽位；留空时自动复用本机上次绑定的槽位（首次默认 tv；建议 Mac 用 alipaymini、4090 用 tv）'),
      auto_open: z
        .boolean()
        .default(true)
        .describe('是否自动在桌面弹出二维码图片窗口（默认 true；SSH/无头环境自动跳过）'),
    },
  },
  async ({ app, auto_open }) => {
    pruneQrSessions()
    const targetApp = app
      ? normalizeQrApp(app)
      : (readSavedQrApp(CONFIG_PATH) ?? DEFAULT_QR_APP)
    const token = await requestQrToken()
    const [terminalQr, openRes] = await Promise.all([
      fetchTerminalQr(token.qrImageUrl),
      auto_open && canAutoOpenGui()
        ? openQrImageInViewer(token.qrImageUrl)
        : Promise.resolve({ opened: false, imagePath: null, error: null }),
    ])
    const sessionId = crypto.randomUUID()
    qrSessions.set(sessionId, {
      token,
      app: targetApp,
      createdAt: Date.now(),
    })

    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          session_id: sessionId,
          app: targetApp,
          auto_opened: openRes.opened,
          qr_image_path: openRes.imagePath,
          qr_image_url: token.qrImageUrl,
          qrcode_content: token.qrcode,
          terminal_qr: terminalQr,
          tip: openRes.opened
            ? `已自动弹出二维码窗口（绑定槽位：${targetApp}），请用手机 115 App 扫码并确认，随后调用 poll_qr_login 轮询结果。`
            : `请用手机 115 App 扫描二维码并确认（绑定槽位：${targetApp}），随后调用 poll_qr_login 轮询结果。`,
        }, null, 2),
      }],
    }
  },
)

server.registerTool(
  'poll_qr_login',
  {
    title: 'Poll 115 QR-code login status and save Cookie',
    description: '轮询 start_qr_login 创建的扫码会话；确认后自动换取独立槽位 Cookie 并写入本机 ~/.115-mcp/config.json（不返回 Cookie 明文）。',
    inputSchema: {
      session_id: z.string().min(1).describe('start_qr_login 返回的 session_id'),
      wait_seconds: z.number().int().min(1).max(60).default(25).describe('本次最多等待秒数'),
    },
  },
  async ({ session_id, wait_seconds }) => {
    pruneQrSessions()
    const session = qrSessions.get(session_id)
    if (!session)
      throw new Error('扫码会话不存在或已过期，请重新调用 start_qr_login')

    const deadline = Date.now() + wait_seconds * 1000
    let lastStatus = { state: 'waiting', rawStatus: 0, message: '' }

    while (Date.now() < deadline) {
      lastStatus = await pollQrStatus(session.token)
      if (lastStatus.state === 'confirmed') {
        const { cookie, app, uidSlot } = await exchangeQrCodeForCookie(session.token.uid, session.app)
        saveCookie(cookie, { app, uidSlot })
        const check = await verifyCookie(cookie)
        qrSessions.delete(session_id)
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              status: 'logged_in',
              app,
              uidSlot,
              savedTo: CONFIG_PATH,
              verified: check.ok,
              verifyError: check.error,
            }, null, 2),
          }],
        }
      }
      if (lastStatus.state === 'expired') {
        qrSessions.delete(session_id)
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              status: 'expired',
              message: lastStatus.message || '二维码已过期，请重新调用 start_qr_login',
            }, null, 2),
          }],
        }
      }
      await new Promise(resolve => setTimeout(resolve, 1200))
    }

    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          status: lastStatus.state,
          app: session.app,
          message: lastStatus.state === 'scanned'
            ? '已扫码，请在手机 115 App 点击确认后再次调用 poll_qr_login'
            : '等待扫码中，可继续调用 poll_qr_login',
        }, null, 2),
      }],
    }
  },
)

function loadLibraryIndex() {
  try {
    return JSON.parse(fs.readFileSync(LIBRARY_INDEX_PATH, 'utf8'))
  }
  catch {
    return null
  }
}

function saveLibraryIndex(payload) {
  fs.mkdirSync(path.dirname(LIBRARY_INDEX_PATH), { recursive: true })
  fs.writeFileSync(LIBRARY_INDEX_PATH, JSON.stringify(payload), { mode: 0o600 })
}

function getLibraryIndexSummary() {
  const index = loadLibraryIndex()
  if (!index || !Array.isArray(index.entries)) {
    return {
      loaded: false,
      path: LIBRARY_INDEX_PATH,
      entryCount: 0,
      actorCount: 0,
      favoriteActorCount: 0,
      updatedAt: null,
    }
  }
  return {
    loaded: true,
    path: LIBRARY_INDEX_PATH,
    entryCount: index.entries.length,
    actorCount: index.actorAliases && typeof index.actorAliases === 'object'
      ? Object.keys(index.actorAliases).length
      : 0,
    favoriteActorCount: Array.isArray(index.favoriteActors) ? index.favoriteActors.length : 0,
    updatedAt: index.updatedAt ?? null,
  }
}

server.registerTool(
  'query_library_by_actor',
  {
    title: 'Query synced 115master scraped library by actor',
    description: '按演员名（自动匹配曾用名/合并别名与模糊匹配）查询 115master 同步过来的本地刮削索引，返回全部作品的 fid、cid、pickCode 与体积，便于后续移动或整理。',
    inputSchema: {
      actor: z.string().min(1).describe('演员姓名或曾用名'),
      limit: z.number().int().min(1).max(500).default(100).describe('最大返回作品数'),
      min_size_mb: z.number().min(0).default(0).describe('最小文件体积过滤（MB）'),
      kind: z.enum(['all', 'jav', 'cinema']).default('all').describe('作品类型过滤'),
    },
  },
  async ({ actor, limit, min_size_mb, kind }) => {
    const index = loadLibraryIndex()
    if (!index)
      throw new Error('尚未同步影视库刮削索引：请在 115master 设置中开启「本地 MCP 桥接」并点击同步。')
    const result = queryLibraryByActor(index, { actor, limit, minSizeMb: min_size_mb, kind })
    return {
      content: [{
        type: 'text',
        text: JSON.stringify(result, null, 2),
      }],
    }
  },
)

server.registerTool(
  'search_library_index',
  {
    title: 'Search synced 115master scraped library index',
    description: '多关键词（空格分隔 AND 匹配）搜索 115master 同步过来的刮削索引，支持按题材、年份、星标、打点、收藏演员或演员性别过滤。',
    inputSchema: {
      keyword: z.string().default('').describe('空格分隔的多关键词（匹配番号/标题/演员/题材/文件名）'),
      genre: z.string().default('').describe('题材关键词过滤'),
      year: z.number().int().optional().describe('年份过滤'),
      only_starred: z.boolean().default(false).describe('仅看星标作品'),
      only_marked: z.boolean().default(false).describe('仅看有打点作品'),
      only_favorite_actors: z.boolean().default(false).describe('仅看收藏演员的作品（自动联动曾用名/合并别名）'),
      actor_gender: z.enum(['all', 'female', 'male']).default('all').describe('按演员性别过滤（female=女演员，male=男演员）'),
      limit: z.number().int().min(1).max(500).default(100).describe('最大返回作品数'),
    },
  },
  async ({ keyword, genre, year, only_starred, only_marked, only_favorite_actors, actor_gender, limit }) => {
    const index = loadLibraryIndex()
    if (!index)
      throw new Error('尚未同步影视库刮削索引：请在 115master 设置中开启「本地 MCP 桥接」并点击同步。')
    const result = searchLibraryIndex(index, {
      keyword,
      genre,
      year,
      onlyStarred: only_starred,
      onlyMarked: only_marked,
      onlyFavoriteActors: only_favorite_actors,
      actorGender: actor_gender,
      limit,
    })
    return {
      content: [{
        type: 'text',
        text: JSON.stringify(result, null, 2),
      }],
    }
  },
)

server.registerTool(
  'list_favorite_actors',
  {
    title: 'List favorite actors from synced 115master library index',
    description: '列出 115master 中已收藏的演员及其关联作品数、打点作品数与总体积（自动联动曾用名/合并别名）。',
    inputSchema: {},
  },
  async () => {
    const index = loadLibraryIndex()
    if (!index)
      throw new Error('尚未同步影视库刮削索引：请在 115master 设置中开启「本地 MCP 桥接」并点击同步。')
    return {
      content: [{
        type: 'text',
        text: JSON.stringify(listFavoriteActors(index), null, 2),
      }],
    }
  },
)

server.registerTool(
  'trash_files',
  {
    title: 'Move 115 files/folders to recycle bin',
    description:
      '将指定文件或目录移入 115 回收站（绝不永久删除）。默认 dry_run=true 仅预览校验参数；确认删除时请显式传入 dry_run=false。禁止操作根目录 0。',
    inputSchema: {
      file_ids: z.array(z.union([z.string(), z.number()])).min(1).max(100).describe('要移入回收站的文件 fid 或目录 cid 列表（最多 100 项）'),
      pid: z.union([z.string(), z.number()]).default('0').describe('所在父目录 cid（可选，默认 0）'),
      dry_run: z.boolean().default(true).describe('是否仅预览校验（默认 true；真正执行须传 false）'),
    },
  },
  async ({ file_ids, pid, dry_run }) => {
    const form = buildTrashForm(file_ids, pid)
    if (dry_run) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ dryRun: true, action: 'trash_files', count: file_ids.length, payload: form }, null, 2),
        }],
      }
    }
    const data = await call115Post('/rb/delete', form)
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({ ok: true, action: 'trash_files', trashedCount: file_ids.length, data }, null, 2),
      }],
    }
  },
)

server.registerTool(
  'move_files',
  {
    title: 'Move 115 files/folders',
    description: '将指定文件或目录移动到目标目录 target_cid 下。支持 dry_run 预览。',
    inputSchema: {
      file_ids: z.array(z.union([z.string(), z.number()])).min(1).max(100).describe('要移动的文件 fid 或目录 cid 列表'),
      target_cid: z.union([z.string(), z.number()]).describe('目标父目录 cid（0 = 根目录）'),
      dry_run: z.boolean().default(false).describe('是否仅预览不实际移动（默认 false）'),
    },
  },
  async ({ file_ids, target_cid, dry_run }) => {
    const form = buildMoveForm(file_ids, target_cid)
    if (dry_run) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ dryRun: true, action: 'move_files', count: file_ids.length, targetCid: String(target_cid), payload: form }, null, 2),
        }],
      }
    }
    const data = await call115Post('/files/move', form)
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({ ok: true, action: 'move_files', movedCount: file_ids.length, targetCid: String(target_cid), data }, null, 2),
      }],
    }
  },
)

server.registerTool(
  'rename_files',
  {
    title: 'Batch rename 115 files/folders',
    description: '批量重命名指定的文件或目录。支持 dry_run 预览。',
    inputSchema: {
      items: z.array(z.object({
        id: z.union([z.string(), z.number()]).describe('文件 fid 或目录 cid'),
        new_name: z.string().min(1).describe('新名称（不能含 / 或 \\）'),
      })).min(1).max(100).describe('重命名列表'),
      dry_run: z.boolean().default(false).describe('是否仅预览不实际重命名（默认 false）'),
    },
  },
  async ({ items, dry_run }) => {
    const form = buildRenameForm(items)
    if (dry_run) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ dryRun: true, action: 'rename_files', count: items.length, payload: form }, null, 2),
        }],
      }
    }
    const data = await call115Post('/files/batch_rename', form)
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({ ok: true, action: 'rename_files', renamedCount: items.length, data }, null, 2),
      }],
    }
  },
)

server.registerTool(
  'create_folder',
  {
    title: 'Create a folder in 115 drive',
    description: '在指定父目录下新建文件夹。',
    inputSchema: {
      parent_cid: z.union([z.string(), z.number()]).default('0').describe('父目录 cid（默认 0 = 根目录）'),
      name: z.string().min(1).describe('新文件夹名称'),
    },
  },
  async ({ parent_cid, name }) => {
    const form = buildCreateFolderForm(parent_cid, name)
    const data = await call115Post('/files/add', form)
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({ ok: true, action: 'create_folder', parentCid: form.pid, name: form.cname, data }, null, 2),
      }],
    }
  },
)

server.registerTool(
  'star_files',
  {
    title: 'Star or unstar 115 files/folders',
    description: '批量为 115 文件或目录加星标 / 取消星标。',
    inputSchema: {
      file_ids: z.array(z.union([z.string(), z.number()])).min(1).max(100).describe('文件 fid 或目录 cid 列表'),
      starred: z.boolean().describe('true = 加星标，false = 取消星标'),
    },
  },
  async ({ file_ids, starred }) => {
    const form = buildStarForm(file_ids, starred)
    const data = await call115Post('/files/star', form)
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({ ok: true, action: 'star_files', count: file_ids.length, starred, data }, null, 2),
      }],
    }
  },
)

const BRIDGE_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Private-Network': 'true',
}

/** Cookie 桥：油猴脚本 POST /cookie 推送登录态（DSH 探针进程会并发抢端口，失败则用新实例重试） */
function handleBridge(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, BRIDGE_CORS_HEADERS).end()
    return
  }

  if (!req.url?.startsWith('/task')) {
    console.error(`[mcp-115] bridge ${req.method} ${req.url}`)
  }

  const sendJson = (code, obj) => {
    res.writeHead(code, { 'content-type': 'application/json', ...BRIDGE_CORS_HEADERS }).end(JSON.stringify(obj))
  }

  // 油猴脚本领取代理任务（长轮询：无任务时挂起，直到有任务或超时）
  if (req.method === 'GET' && req.url.startsWith('/task')) {
    lastBridgePollAt = Date.now()
    const task = nextQueuedTask()
    if (task) {
      task.delivered = true
      sendJson(200, { ok: true, task: { id: task.id, url: task.url, method: task.method, body: task.body } })
      return
    }
    const wake = () => {
      const t = nextQueuedTask()
      if (t) {
        t.delivered = true
        sendJson(200, { ok: true, task: { id: t.id, url: t.url, method: t.method, body: t.body } })
      }
      else {
        sendJson(200, { ok: true, task: null })
      }
    }
    let timer = null
    const waiter = () => {
      clearTimeout(timer)
      taskWaiters.delete(waiter)
      wake()
    }
    taskWaiters.add(waiter)
    timer = setTimeout(() => {
      taskWaiters.delete(waiter)
      sendJson(200, { ok: true, task: null })
    }, 15_000)
    return
  }

  // 油猴脚本回传 115 API 结果
  if (req.method === 'POST' && req.url.startsWith('/result')) {
    let body = ''
    req.on('data', (c) => {
      body += c
      if (body.length > 8 * 1024 * 1024)
        req.destroy()
    })
    req.on('end', () => {
      try {
        const { id, status, body: resultBody } = JSON.parse(body)
        const pending = pendingTasks.get(id)
        if (!pending)
          return sendJson(200, { ok: false, error: 'unknown task id' })
        pendingTasks.delete(id)
        const idx = taskQueue.indexOf(pending.task)
        if (idx >= 0)
          taskQueue.splice(idx, 1)
        const parsed = JSON.parse(resultBody)
        if (status !== 200) {
          pending.reject(new Error(`115 API HTTP ${status}（浏览器代理）`))
        }
        else {
          pending.resolve(parsed)
        }
        sendJson(200, { ok: true })
      }
      catch (e) {
        sendJson(400, { ok: false, error: e.message })
      }
    })
    return
  }

  if (req.method === 'GET' && req.url.startsWith('/status')) {
    sendJson(200, {
      ok: true,
      bridgePort: BRIDGE_PORT,
      hasCookie: Boolean(loadCookie()),
      libraryIndex: getLibraryIndexSummary(),
    })
    return
  }

  if (req.method === 'GET' && req.url.startsWith('/replaced-migrations')) {
    try {
      if (!fs.existsSync(REPLACED_MIGRATIONS_PATH)) {
        sendJson(200, { ok: true, count: 0, migrations: [] })
        return
      }
      const parsed = JSON.parse(fs.readFileSync(REPLACED_MIGRATIONS_PATH, 'utf8'))
      const migrations = Array.isArray(parsed?.migrations)
        ? parsed.migrations
        : (Array.isArray(parsed) ? parsed : [])
      sendJson(200, { ok: true, count: migrations.length, migrations })
    }
    catch (e) {
      sendJson(500, { ok: false, error: e.message })
    }
    return
  }

  if (req.method === 'POST' && req.url.startsWith('/library-index')) {
    let body = ''
    req.on('data', (c) => {
      body += c
      if (body.length > 32 * 1024 * 1024)
        req.destroy()
    })
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body)
        if (!parsed || !Array.isArray(parsed.entries)) {
          sendJson(400, { ok: false, error: 'library-index payload 必须包含 entries 数组' })
          return
        }
        const actorGenders = {}
        if (parsed.actorGenders && typeof parsed.actorGenders === 'object' && !Array.isArray(parsed.actorGenders)) {
          for (const [k, v] of Object.entries(parsed.actorGenders)) {
            const name = String(k ?? '').trim()
            if (name && (v === 'female' || v === 'male'))
              actorGenders[name] = v
          }
        }
        const payload = {
          version: Number(parsed.version) || 1,
          updatedAt: Number(parsed.updatedAt) || Date.now(),
          actorAliases: parsed.actorAliases && typeof parsed.actorAliases === 'object' ? parsed.actorAliases : {},
          actorGenders,
          favoriteActors: Array.isArray(parsed.favoriteActors)
            ? Array.from(new Set(parsed.favoriteActors.map(a => String(a ?? '').trim()).filter(Boolean)))
            : [],
          entries: parsed.entries,
        }
        saveLibraryIndex(payload)
        sendJson(200, {
          ok: true,
          ...getLibraryIndexSummary(),
        })
      }
      catch (e) {
        sendJson(400, { ok: false, error: e.message })
      }
    })
    return
  }

  if (req.method !== 'POST' || !req.url.startsWith('/cookie')) {
    res.writeHead(404, BRIDGE_CORS_HEADERS).end()
    return
  }
  let body = ''
  req.on('data', (c) => {
    body += c
    if (body.length > 64 * 1024)
      req.destroy()
  })
  req.on('end', () => {
    try {
      const { cookie, force } = JSON.parse(body)
      if (!cookie || !/UID=/.test(cookie) || !/CID=/.test(cookie) || !/SEID=/.test(cookie)) {
        sendJson(400, { ok: false, error: 'cookie 必须包含 UID/CID/SEID' })
        return
      }
      const existingMeta = loadCookieMeta()
      if (shouldPreserveIndependentSlot(existingMeta, cookie, Boolean(force))) {
        sendJson(200, {
          ok: true,
          skipped: true,
          preservedApp: existingMeta.app,
          preservedUidSlot: existingMeta.uidSlot,
          reason: '已保留独立扫码槽位，跳过网页 A1 Cookie 覆盖',
        })
        return
      }
      saveCookie(cookie)
      sendJson(200, { ok: true, savedTo: CONFIG_PATH })
    }
    catch (e) {
      sendJson(400, { ok: false, error: e.message })
    }
  })
}

let bridge = null
let bridgeRetryTimer = null
function listenBridge() {
  if (bridgeRetryTimer)
    return
  const b = http.createServer(handleBridge)
  bridge = b
  b.on('error', (err) => {
    if (err.code !== 'EADDRINUSE') {
      console.error(`[mcp-115] cookie bridge error: ${err.message}`)
      return
    }
    console.error(`[mcp-115] cookie bridge port ${BRIDGE_PORT} busy, retrying in 5s...`)
    b.close()
    bridgeRetryTimer = setTimeout(() => {
      bridgeRetryTimer = null
      listenBridge()
    }, 5000)
  })
  b.listen(BRIDGE_PORT, '127.0.0.1', () => {
    console.error(`[mcp-115] cookie bridge listening on http://127.0.0.1:${BRIDGE_PORT}/cookie`)
  })
}
listenBridge()

process.on('exit', () => bridge?.close())

const BRIDGE_ONLY = process.argv.includes('--bridge-only') || process.env.MCP_115_BRIDGE_ONLY === '1'
if (BRIDGE_ONLY) {
  console.error('[mcp-115] running in bridge-only daemon mode')
}
else {
  server.connect(new StdioServerTransport()).then(() => {
    console.error('[mcp-115] MCP server started on stdio')
  })
}
