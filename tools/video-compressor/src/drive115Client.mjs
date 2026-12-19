import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createJiti } from 'jiti'

export const DEFAULT_USER_AGENT
  = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const TOOL_DIR = path.resolve(__dirname, '..')
const REPO_ROOT = path.resolve(TOOL_DIR, '../..')

let cachedDrive115ModulePromise = null

/**
 * 通过 jiti 按需加载 packages/drive115 源码，避免要求提前构建或触发 packages/* 发版
 */
export async function loadDrive115Module() {
  if (!cachedDrive115ModulePromise) {
    const jiti = createJiti(import.meta.url)
    const entryUrl = pathToFileURL(path.join(REPO_ROOT, 'packages/drive115/src/index.ts')).href
    cachedDrive115ModulePromise = jiti.import(entryUrl)
  }
  return cachedDrive115ModulePromise
}

/**
 * 解析 .env 文件中的键值对
 * @param {string} filePath
 * @returns {Record<string, string>}
 */
function parseDotEnvFile(filePath) {
  if (!fs.existsSync(filePath))
    return {}
  const result = {}
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/)
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#'))
      continue
    const eqIndex = line.indexOf('=')
    if (eqIndex <= 0)
      continue
    const key = line.slice(0, eqIndex).trim()
    let val = line.slice(eqIndex + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith('\'') && val.endsWith('\'')))
      val = val.slice(1, -1)
    result[key] = val
  }
  return result
}

/**
 * 从 ~/.115-mcp/config.json 读取 MCP 工具共享的 Cookie
 * @returns {string}
 */
function readMcpCookie() {
  const configPath = process.env.MCP_115_CONFIG
    ?? path.join(os.homedir(), '.115-mcp', 'config.json')
  if (!fs.existsSync(configPath))
    return ''
  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'))
    return typeof parsed?.cookie === 'string' ? parsed.cookie.trim() : ''
  }
  catch {
    return ''
  }
}

/**
 * 解析 115 认证凭据（Cookie 与 User-Agent）
 * 优先级：显式参数 > 环境变量 > tools/video-compressor/.env > 仓库根 .env > ~/.115-mcp/config.json
 */
export function loadAuthConfig(options = {}) {
  const toolEnv = parseDotEnvFile(path.join(TOOL_DIR, '.env'))
  const rootEnv = parseDotEnvFile(path.join(REPO_ROOT, '.env'))

  const cookie = [
    options.cookie,
    process.env.COOKIE_115,
    process.env.DRIVE115_COOKIE,
    toolEnv.COOKIE_115,
    toolEnv.DRIVE115_COOKIE,
    rootEnv.COOKIE_115,
    rootEnv.DRIVE115_COOKIE,
    readMcpCookie(),
  ]
    .find(v => typeof v === 'string' && v.trim().length > 0)
    ?.trim() ?? ''

  const userAgent = [
    options.userAgent,
    process.env.UA_115,
    toolEnv.UA_115,
    rootEnv.UA_115,
    DEFAULT_USER_AGENT,
  ]
    .find(v => typeof v === 'string' && v.trim().length > 0)
    ?.trim() ?? DEFAULT_USER_AGENT

  return { cookie, userAgent }
}

function appendQueryParams(url, params) {
  if (!params || typeof params !== 'object')
    return url
  const parsed = new URL(url)
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null)
      continue
    parsed.searchParams.set(key, String(value))
  }
  return parsed.toString()
}

/**
 * 创建符合 @115master/shared IRequest 契约的 Node.js fetch 适配器
 * 强制注入一致的 Cookie、User-Agent、Referer 与 Origin
 */
export function createNodeRequest({ cookie, userAgent }) {
  async function request(url, options = {}) {
    const targetUrl = appendQueryParams(url, options.params)
    const headers = new Headers(options.headers ?? {})
    if (cookie)
      headers.set('Cookie', cookie)
    if (userAgent)
      headers.set('User-Agent', userAgent)
    if (!headers.has('Referer'))
      headers.set('Referer', 'https://115.com/')
    if (!headers.has('Origin'))
      headers.set('Origin', 'https://115.com')

    const init = {
      method: options.method ?? 'GET',
      headers,
      signal: options.signal,
    }

    if (options.body !== undefined) {
      if (typeof options.body === 'string' && !headers.has('Content-Type'))
        headers.set('Content-Type', 'application/x-www-form-urlencoded')
      init.body = options.body
    }
    else if (options.data !== undefined && init.method !== 'GET' && init.method !== 'HEAD') {
      const contentType = headers.get('Content-Type') ?? 'application/x-www-form-urlencoded'
      if (contentType.includes('application/json')) {
        headers.set('Content-Type', 'application/json')
        init.body = JSON.stringify(options.data)
      }
      else {
        headers.set('Content-Type', 'application/x-www-form-urlencoded')
        const form = new URLSearchParams()
        for (const [key, val] of Object.entries(options.data)) {
          if (val !== undefined && val !== null)
            form.set(key, String(val))
        }
        init.body = form.toString()
      }
    }

    let timeoutId = null
    let controller = null
    if (options.timeout && !options.signal) {
      controller = new AbortController()
      init.signal = controller.signal
      timeoutId = setTimeout(() => controller.abort(new Error('Request timeout')), options.timeout)
    }

    try {
      return await fetch(targetUrl, init)
    }
    finally {
      if (timeoutId !== null)
        clearTimeout(timeoutId)
    }
  }

  return {
    request,
    get(url, options = {}) {
      return request(url, { ...options, method: 'GET' })
    },
    post(url, options = {}) {
      return request(url, { ...options, method: 'POST' })
    },
  }
}

function normalizeVideoItem(item) {
  return {
    fid: String(item.fid ?? ''),
    pickCode: String(item.pc ?? ''),
    cid: String(item.pid ?? ''),
    name: String(item.n ?? ''),
    size: Number(item.s ?? 0) || 0,
    duration: Number(item.play_long ?? 0) || 0,
    vdi: item.vdi !== undefined && item.vdi !== null ? Number(item.vdi) : undefined,
    sha1: item.sha ? String(item.sha) : undefined,
    utime: Number(item.te ?? item.tp ?? 0) || 0,
    starred: item.m === '1' || item.m === 1,
    labels: Array.isArray(item.fl) ? item.fl.map(tag => String(tag.name ?? '')).filter(Boolean) : [],
  }
}

/**
 * 创建基于 Drive115 门面的 Node.js 客户端
 */
export async function createDrive115Client(options = {}) {
  const { cookie, userAgent } = loadAuthConfig(options)
  if (!cookie) {
    throw new Error(
      '未找到 115 Cookie。请设置环境变量 COOKIE_115、写入 tools/video-compressor/.env，或通过 115 MCP 桥写入 ~/.115-mcp/config.json',
    )
  }

  const { Drive115, Crypto115 } = await loadDrive115Module()
  const req = createNodeRequest({ cookie, userAgent })
  const drive115 = new Drive115({
    fetchRequest: req,
    proApiRequest: req,
    crypto115: new Crypto115(),
  })

  /**
   * 分页拉取指定目录下的全部视频文件
   */
  async function listVideos({ cid = '0', maxPages = 50, pageSize = 1150, onPage } = {}) {
    const videos = []
    let offset = 0
    for (let page = 0; page < maxPages; page += 1) {
      const res = await drive115.file.getFilesWithFallback({
        aid: 1,
        cid: String(cid),
        offset,
        limit: pageSize,
        show_dir: 0,
        nf: '',
        qid: 0,
        type: 4,
        source: '',
        format: 'json',
        is_q: '',
        is_share: '',
        r_all: 1,
        o: 'file_size',
        asc: 0,
        cur: 0,
        custom_order: 1,
        natsort: 1,
      })

      const rows = Array.isArray(res?.data) ? res.data : []
      const pageVideos = rows
        .filter(item => item && item.fc === 1)
        .map(normalizeVideoItem)
      videos.push(...pageVideos)

      if (onPage)
        onPage({ page: page + 1, fetched: videos.length, total: Number(res?.count ?? videos.length) })

      if (rows.length < pageSize || videos.length >= Number(res?.count ?? 0))
        break
      offset += rows.length
    }
    return videos
  }

  /**
   * 获取文件下载直链（优先 Pro 下载，失败自动回退 Web 普通下载）
   */
  async function getDirectDownloadUrl(pickCode) {
    const result = await drive115.video.getFileDownloadUrl(String(pickCode))
    const url = result?.url?.url
    if (!url)
      throw new Error(`未能获取 pickCode=${pickCode} 的下载直链`)
    return {
      url,
      fileName: result.file_name,
      fileSize: result.file_size ? Number(result.file_size) : undefined,
    }
  }

  /**
   * 按修改/入库时间倒序分页拉取视频，支持 sinceUtime 增量早停
   */
  async function listVideosByTime({ cid = '0', sinceUtime = 0, maxPages = 100, pageSize = 1150, onPage } = {}) {
    const videos = []
    let offset = 0
    let pagesFetched = 0
    let totalRemoteCount = 0
    let stoppedEarly = false

    for (let page = 0; page < maxPages; page += 1) {
      const res = await drive115.file.getFilesWithFallback({
        aid: 1,
        cid: String(cid),
        offset,
        limit: pageSize,
        show_dir: 0,
        nf: '',
        qid: 0,
        type: 4,
        source: '',
        format: 'json',
        is_q: '',
        is_share: '',
        r_all: 1,
        o: 'user_ptime',
        asc: 0,
        cur: 0,
        custom_order: 1,
        natsort: 1,
      })

      pagesFetched += 1
      totalRemoteCount = Number(res?.count ?? totalRemoteCount)
      const rows = Array.isArray(res?.data) ? res.data : []
      const pageVideos = rows
        .filter(item => item && item.fc === 1)
        .map(normalizeVideoItem)

      if (sinceUtime > 0) {
        for (const v of pageVideos) {
          if (v.utime > 0 && v.utime <= sinceUtime) {
            stoppedEarly = true
            break
          }
          videos.push(v)
        }
      }
      else {
        videos.push(...pageVideos)
      }

      if (onPage) {
        onPage({
          page: page + 1,
          fetched: videos.length,
          total: totalRemoteCount,
          stoppedEarly,
        })
      }

      if (stoppedEarly || rows.length < pageSize || offset + rows.length >= totalRemoteCount)
        break
      offset += rows.length
    }

    return {
      videos,
      pagesFetched,
      totalRemoteCount,
      stoppedEarly,
    }
  }

  /**
   * 读取 115 文件 / 文件夹备注原文
   */
  async function getFileDesc(fileId) {
    const res = await drive115.file.getFileDesc({ file_id: String(fileId) })
    if (!res?.state)
      throw new Error(`读取备注失败 fid=${fileId}`)
    return String(res.desc ?? res.file_desc ?? '')
  }

  /**
   * 写入 115 文件 / 文件夹备注原文
   */
  async function setFileDesc(fileId, fileDesc) {
    const res = await drive115.file.setFileDesc({ file_id: String(fileId), file_desc: String(fileDesc ?? '') })
    if (!res?.state)
      throw new Error(`写入备注失败 fid=${fileId}`)
    return true
  }

  return {
    drive115,
    cookie,
    userAgent,
    listVideos,
    listVideosByTime,
    getDirectDownloadUrl,
    getFileDesc,
    setFileDesc,
  }
}
