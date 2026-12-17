import type { CustomActorMergeGroup, LibraryEntry } from '@/utils/mediaIndex'
import { GM_cookie, GM_xmlhttpRequest } from '$'
import { shallowRef, watch } from 'vue'
import { userSettings } from './userSettings'

export const DEFAULT_MCP_BRIDGE_PORT = 26315
const COOKIE_REFRESH_INTERVAL_MS = 15 * 60 * 1000
const OFFLINE_BACKOFF_MS = 15_000

export interface McpBridgeLiveState {
  status: 'idle' | 'online' | 'offline'
  entryCount: number
  actorCount: number
  updatedAt: number | null
  error?: string
}

/** 跨组件共享的本地 MCP 实时连接状态（供影视库侧栏指示器与设置页共用） */
export const mcpBridgeLiveState = shallowRef<McpBridgeLiveState>({
  status: 'idle',
  entryCount: 0,
  actorCount: 0,
  updatedAt: null,
})

export interface McpBridgeLibraryIndexSummary {
  loaded: boolean
  path?: string
  entryCount: number
  actorCount: number
  updatedAt: number | null
}

export interface McpBridgeStatusResult {
  online: boolean
  bridgePort?: number
  hasCookie?: boolean
  libraryIndex?: McpBridgeLibraryIndexSummary
  error?: string
}

export const ACTOR_GENDER_OVERRIDES_STORAGE_KEY = '115Master_library_actor_gender_overrides'

export interface CompactLibraryIndexPayload {
  version: number
  updatedAt: number
  actorAliases: Record<string, string[]>
  actorGenders: Record<string, 'female' | 'male'>
  favoriteActors: string[]
  entries: Array<{
    mediaKey: string
    externalId?: string
    title: string
    kind: string
    year?: number
    actors: string[]
    genres: string[]
    starred: boolean
    marked: boolean
    markerCount: number
    files: Array<{
      fid: string
      cid: string
      pickCode: string
      name: string
      size: number
    }>
  }>
}

/** 规范化本地 MCP 桥接端口（超出范围时回退默认 26315） */
export function normalizeMcpBridgePort(port?: number): number {
  const num = Math.floor(Number(port) || 0)
  if (num >= 1024 && num <= 65535)
    return num
  return DEFAULT_MCP_BRIDGE_PORT
}

/** 生成用于网页一键唤起本地 mcp-115 的自定义协议 URL */
export function buildMcpProtocolLaunchUrl(port?: number): string {
  return `mcp115://start?port=${normalizeMcpBridgePort(port)}`
}

/** 触发浏览器打开 mcp115://start 协议以拉起本机 mcp-115 桥接服务 */
export function launchLocalMcpBridge(port?: number): string {
  const url = buildMcpProtocolLaunchUrl(port)
  const link = document.createElement('a')
  link.href = url
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  return url
}

function gmRequestJson<T = Record<string, unknown>>(
  method: 'GET' | 'POST',
  url: string,
  body?: unknown,
  timeout = 5000,
): Promise<{ status: number, data: T | null, text: string }> {
  return new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method,
      url,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      data: body !== undefined ? JSON.stringify(body) : undefined,
      timeout,
      onload: (resp) => {
        const text = resp.responseText ?? ''
        let data: T | null = null
        try {
          data = text ? JSON.parse(text) as T : null
        }
        catch {
          data = null
        }
        resolve({ status: resp.status, data, text })
      },
      onerror: (err) => {
        const detail = err && typeof err === 'object' && 'error' in err && err.error
          ? ` (${String(err.error)})`
          : ''
        reject(new Error(`无法连接到本地 mcp-115 服务${detail}`))
      },
      ontimeout: () => reject(new Error('连接本地 mcp-115 超时')),
    })
  })
}

/** 检测本机 mcp-115 桥接服务在线状态与已同步索引摘要 */
export async function checkMcpBridgeStatus(port?: number): Promise<McpBridgeStatusResult> {
  const targetPort = normalizeMcpBridgePort(port ?? userSettings.value.mcpBridgePort)
  try {
    const resp = await gmRequestJson<{
      ok?: boolean
      bridgePort?: number
      hasCookie?: boolean
      libraryIndex?: McpBridgeLibraryIndexSummary
    }>('GET', `http://127.0.0.1:${targetPort}/status`, undefined, 2500)
    if (resp.status >= 200 && resp.status < 300 && resp.data?.ok) {
      mcpBridgeLiveState.value = {
        status: 'online',
        entryCount: resp.data.libraryIndex?.entryCount ?? mcpBridgeLiveState.value.entryCount,
        actorCount: resp.data.libraryIndex?.actorCount ?? mcpBridgeLiveState.value.actorCount,
        updatedAt: resp.data.libraryIndex?.updatedAt ?? mcpBridgeLiveState.value.updatedAt,
      }
      return {
        online: true,
        bridgePort: resp.data.bridgePort ?? targetPort,
        hasCookie: resp.data.hasCookie,
        libraryIndex: resp.data.libraryIndex,
      }
    }
    mcpBridgeLiveState.value = {
      ...mcpBridgeLiveState.value,
      status: 'offline',
      error: `HTTP ${resp.status}`,
    }
    return { online: false, error: `HTTP ${resp.status}` }
  }
  catch (err) {
    const error = err instanceof Error ? err.message : '连接失败'
    mcpBridgeLiveState.value = {
      ...mcpBridgeLiveState.value,
      status: 'offline',
      error,
    }
    return {
      online: false,
      error,
    }
  }
}

export interface ReplacedMigrationsBridgeResponse {
  count: number
  migrations: unknown[]
}

/** 从本机 mcp-115 桥接拉取压缩替换映射（用于无感还原原入库排序时间与本地数据） */
export async function fetchReplacedMigrationsFromMcpBridge(
  port?: number,
): Promise<ReplacedMigrationsBridgeResponse | null> {
  const targetPort = normalizeMcpBridgePort(port ?? userSettings.value.mcpBridgePort)
  try {
    const resp = await gmRequestJson<{
      ok?: boolean
      count?: number
      migrations?: unknown[]
    }>('GET', `http://127.0.0.1:${targetPort}/replaced-migrations`, undefined, 2500)
    if (resp.status >= 200 && resp.status < 300 && resp.data?.ok && Array.isArray(resp.data.migrations)) {
      return {
        count: Number(resp.data.count) || resp.data.migrations.length,
        migrations: resp.data.migrations,
      }
    }
    return null
  }
  catch {
    return null
  }
}

export type McpCookiePushFailureReason = 'no_gm_cookie' | 'missing_httponly' | 'read_error' | 'bridge_error'

const REQUIRED_115_COOKIE_NAMES = ['UID', 'CID', 'SEID'] as const
const GM_COOKIE_TIMEOUT_MS = 3000

interface GmCookieEntry {
  name: string
  value: string
}

type GmCookieListFn = (
  details: { url?: string, domain?: string },
  callback?: (cookies: GmCookieEntry[], error: string | null) => void,
) => Promise<GmCookieEntry[]> | void

function hasRequired115Cookies(cookie: string): boolean {
  return REQUIRED_115_COOKIE_NAMES.every(name => new RegExp(`(?:^|;\\s*)${name}=[^;]+`).test(cookie))
}

function getGmCookieListFn(): GmCookieListFn | null {
  if (typeof GM_cookie !== 'undefined' && typeof GM_cookie?.list === 'function')
    return GM_cookie.list.bind(GM_cookie) as GmCookieListFn

  const asyncApi = (globalThis as {
    GM?: {
      cookie?: {
        list?: GmCookieListFn
      }
    }
  }).GM?.cookie?.list
  if (typeof asyncApi === 'function')
    return asyncApi.bind((globalThis as { GM?: { cookie?: unknown } }).GM?.cookie) as GmCookieListFn

  return null
}

function listGmCookies(
  listFn: GmCookieListFn,
  details: { url?: string, domain?: string },
): Promise<GmCookieEntry[]> {
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled)
        return
      settled = true
      reject(new Error('读取 GM_cookie 超时'))
    }, GM_COOKIE_TIMEOUT_MS)

    const finishResolve = (cookies: GmCookieEntry[] | undefined | null) => {
      if (settled)
        return
      settled = true
      clearTimeout(timer)
      resolve(Array.isArray(cookies) ? cookies : [])
    }

    const finishReject = (err: unknown) => {
      if (settled)
        return
      settled = true
      clearTimeout(timer)
      reject(err instanceof Error ? err : new Error(String(err || '未知错误')))
    }

    try {
      const maybePromise = listFn(details, (cookies, error) => {
        if (error)
          finishReject(new Error(error))
        else
          finishResolve(cookies)
      })
      if (maybePromise && typeof (maybePromise as Promise<GmCookieEntry[]>).then === 'function') {
        void (maybePromise as Promise<GmCookieEntry[]>).then(
          cookies => finishResolve(cookies),
          err => finishReject(err),
        )
      }
    }
    catch (err) {
      finishReject(err)
    }
  })
}

function mergeCookiesToHeader(cookieMap: Map<string, string>): string {
  return Array.from(cookieMap.entries())
    .map(([name, value]) => `${name}=${value}`)
    .join('; ')
}

async function read115LoginCookie(): Promise<{
  cookie: string | null
  reason?: Exclude<McpCookiePushFailureReason, 'bridge_error'>
  error?: string
}> {
  const listFn = getGmCookieListFn()
  const cookieMap = new Map<string, string>()
  let lastReadError: string | null = null

  if (listFn) {
    const currentUrl = typeof window !== 'undefined' && window.location?.href
      ? window.location.href
      : 'https://115.com/'
    const queries: Array<{ url?: string, domain?: string }> = [{ url: currentUrl }]
    if (currentUrl !== 'https://115.com/')
      queries.push({ url: 'https://115.com/' })
    queries.push({ domain: '115.com' })

    for (const query of queries) {
      try {
        const entries = await listGmCookies(listFn, query)
        for (const item of entries) {
          if (item?.name)
            cookieMap.set(item.name, item.value ?? '')
        }
        const merged = mergeCookiesToHeader(cookieMap)
        if (hasRequired115Cookies(merged))
          return { cookie: merged }
      }
      catch (err) {
        lastReadError = err instanceof Error ? err.message : String(err || '未知错误')
      }
    }
  }

  const docCookie = typeof document !== 'undefined' ? (document.cookie || '') : ''
  if (hasRequired115Cookies(docCookie))
    return { cookie: docCookie }

  if (!listFn) {
    return {
      cookie: null,
      reason: 'no_gm_cookie',
      error: '当前脚本管理器不支持 GM_cookie（无法读取 HttpOnly Cookie），将自动使用浏览器代理模式',
    }
  }

  if (lastReadError && cookieMap.size === 0) {
    return {
      cookie: null,
      reason: 'read_error',
      error: `读取 Cookie 失败：${lastReadError}`,
    }
  }

  return {
    cookie: null,
    reason: 'missing_httponly',
    error: '未检测到完整 115 登录 Cookie（UID/CID/SEID 为 HttpOnly，请确认已登录 115 且使用支持 GM_cookie 的 Tampermonkey，否则自动使用浏览器代理模式）',
  }
}

/** 将当前 115 登录 Cookie 推送到本地 mcp-115 桥 */
export async function pushCookieToMcpBridge(
  port?: number,
): Promise<{ ok: boolean, error?: string, reason?: McpCookiePushFailureReason }> {
  const readResult = await read115LoginCookie()
  if (!readResult.cookie) {
    return {
      ok: false,
      reason: readResult.reason,
      error: readResult.error,
    }
  }

  const targetPort = normalizeMcpBridgePort(port ?? userSettings.value.mcpBridgePort)
  try {
    const resp = await gmRequestJson<{ ok?: boolean, error?: string }>(
      'POST',
      `http://127.0.0.1:${targetPort}/cookie`,
      { cookie: readResult.cookie },
      4000,
    )
    if (resp.status >= 200 && resp.status < 300 && resp.data?.ok)
      return { ok: true }
    return { ok: false, reason: 'bridge_error', error: resp.data?.error || `HTTP ${resp.status}` }
  }
  catch (err) {
    return {
      ok: false,
      reason: 'bridge_error',
      error: err instanceof Error ? err.message : '推送 Cookie 失败',
    }
  }
}

function normalizeActorGenderKey(name: string): string {
  return name.trim().replace(/\s+/g, '').toLowerCase()
}

function readActorGenderOverridesFromStorage(): Record<string, 0 | 1> {
  if (typeof localStorage === 'undefined')
    return {}
  try {
    const raw = localStorage.getItem(ACTOR_GENDER_OVERRIDES_STORAGE_KEY)
    if (!raw)
      return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return {}
    const result: Record<string, 0 | 1> = {}
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const key = k.trim()
      if (key && (v === 0 || v === 1))
        result[key] = v
    }
    return result
  }
  catch {
    return {}
  }
}

/** 将影视库条目、演员合并别名、性别与收藏演员压缩为精简索引载荷 */
export function buildCompactLibraryIndexPayload(
  entries: readonly LibraryEntry[],
  customActorMerges: readonly CustomActorMergeGroup[] = [],
  favoriteActors: readonly string[] = [],
  actorGenderOverrides?: Record<string, 0 | 1>,
): CompactLibraryIndexPayload {
  const actorAliases: Record<string, string[]> = {}
  const knownActorNames = new Set<string>()
  for (const group of customActorMerges) {
    const canonical = group.canonical?.trim()
    if (!canonical)
      continue
    knownActorNames.add(canonical)
    const aliases = Array.from(new Set(group.aliases.map(a => a.trim()).filter(Boolean)))
    for (const alias of aliases)
      knownActorNames.add(alias)
    if (aliases.length > 0)
      actorAliases[canonical] = aliases
  }

  const normalizedFavorites = Array.from(new Set(favoriteActors.map(a => a.trim()).filter(Boolean)))
  for (const fav of normalizedFavorites)
    knownActorNames.add(fav)

  const sexVotesByName = new Map<string, { female: number, male: number }>()
  for (const entry of entries) {
    for (const actor of entry.meta?.actors ?? []) {
      const name = actor.name?.trim()
      if (!name)
        continue
      knownActorNames.add(name)
      if (actor.sex === 0 || actor.sex === 1) {
        const votes = sexVotesByName.get(name) ?? { female: 0, male: 0 }
        if (actor.sex === 1)
          votes.female += 1
        else
          votes.male += 1
        sexVotesByName.set(name, votes)
      }
    }
  }

  const actorGenders: Record<string, 'female' | 'male'> = {}
  for (const [name, votes] of sexVotesByName.entries())
    actorGenders[name] = votes.male > votes.female ? 'male' : 'female'

  const overrides = actorGenderOverrides ?? readActorGenderOverridesFromStorage()
  const overrideByNormalizedKey = new Map<string, 'female' | 'male'>()
  for (const [rawKey, sex] of Object.entries(overrides)) {
    if (sex !== 0 && sex !== 1)
      continue
    const gender: 'female' | 'male' = sex === 0 ? 'male' : 'female'
    const normalizedKey = normalizeActorGenderKey(rawKey)
    if (normalizedKey)
      overrideByNormalizedKey.set(normalizedKey, gender)
    if (rawKey.trim())
      actorGenders[rawKey.trim()] = gender
  }

  for (const name of knownActorNames) {
    const overridden = overrideByNormalizedKey.get(normalizeActorGenderKey(name))
    if (overridden)
      actorGenders[name] = overridden
  }

  return {
    version: 1,
    updatedAt: Date.now(),
    actorAliases,
    actorGenders,
    favoriteActors: normalizedFavorites,
    entries: entries.map((entry) => {
      const markerCount = Math.max(0, Number(entry.markerCount) || 0)
      return {
        mediaKey: entry.mediaKey,
        ...(entry.externalId ? { externalId: entry.externalId } : {}),
        title: entry.meta?.title || entry.externalId || entry.files[0]?.name || entry.mediaKey,
        kind: entry.kind,
        ...(entry.meta?.year ? { year: entry.meta.year } : {}),
        actors: (entry.meta?.actors ?? []).map(actor => actor.name).filter(Boolean),
        genres: [...(entry.meta?.genres ?? [])],
        starred: Boolean(entry.starred),
        marked: markerCount > 0,
        markerCount,
        files: entry.files.map(file => ({
          fid: file.fid,
          cid: file.cid,
          pickCode: file.pickCode,
          name: file.name,
          size: file.size,
        })),
      }
    }),
  }
}

/** 将精简版影视库刮削索引推送到本地 mcp-115 */
export async function pushLibraryIndexToMcpBridge(
  payload: CompactLibraryIndexPayload,
  port?: number,
): Promise<{ ok: boolean, summary?: McpBridgeLibraryIndexSummary, error?: string }> {
  const targetPort = normalizeMcpBridgePort(port ?? userSettings.value.mcpBridgePort)
  try {
    const resp = await gmRequestJson<{
      ok?: boolean
      loaded?: boolean
      path?: string
      entryCount?: number
      actorCount?: number
      updatedAt?: number | null
      error?: string
    }>('POST', `http://127.0.0.1:${targetPort}/library-index`, payload, 12_000)

    if (resp.status >= 200 && resp.status < 300 && resp.data?.ok) {
      const summary = {
        loaded: Boolean(resp.data.loaded),
        path: resp.data.path,
        entryCount: resp.data.entryCount ?? payload.entries.length,
        actorCount: resp.data.actorCount ?? Object.keys(payload.actorAliases).length,
        updatedAt: resp.data.updatedAt ?? payload.updatedAt,
      }
      mcpBridgeLiveState.value = {
        status: 'online',
        entryCount: summary.entryCount,
        actorCount: summary.actorCount,
        updatedAt: summary.updatedAt,
      }
      return {
        ok: true,
        summary,
      }
    }
    return { ok: false, error: resp.data?.error || `HTTP ${resp.status}` }
  }
  catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '同步影视库索引失败' }
  }
}

let watcherInitialized = false

/** 在 115 顶层窗口监听「本地 MCP 桥接」开关，自动推送 Cookie 并承接浏览器代理任务 */
export function initMcpBridgeWatcher() {
  if (watcherInitialized || typeof window === 'undefined')
    return
  watcherInitialized = true

  let generation = 0
  let refreshTimer: ReturnType<typeof setInterval> | null = null

  function stopLoop() {
    generation += 1
    if (refreshTimer !== null) {
      clearInterval(refreshTimer)
      refreshTimer = null
    }
    if (!userSettings.value.enableMcpBridge) {
      mcpBridgeLiveState.value = {
        status: 'idle',
        entryCount: 0,
        actorCount: 0,
        updatedAt: null,
      }
    }
  }

  async function runProxyTask(port: number, task: { id: string, url: string, method?: string, body?: string }) {
    const method = (task.method || 'GET').toUpperCase() as 'GET' | 'POST'
    const headers: Record<string, string> = { accept: 'application/json' }
    if (method === 'POST')
      headers['content-type'] = 'application/x-www-form-urlencoded; charset=UTF-8'

    try {
      const res = await new Promise<{ status: number, body: string }>((resolve, reject) => {
        GM_xmlhttpRequest({
          method,
          url: task.url,
          headers,
          timeout: 20_000,
          ...(task.body !== undefined ? { data: task.body } : {}),
          onload: resp => resolve({ status: resp.status, body: resp.responseText ?? '' }),
          onerror: () => reject(new Error('request failed')),
          ontimeout: () => reject(new Error('request timeout')),
        })
      })
      await gmRequestJson('POST', `http://127.0.0.1:${port}/result`, {
        id: task.id,
        status: res.status,
        body: res.body,
      })
    }
    catch (err) {
      await gmRequestJson('POST', `http://127.0.0.1:${port}/result`, {
        id: task.id,
        status: 0,
        body: JSON.stringify({ state: false, error: err instanceof Error ? err.message : 'proxy error' }),
      }).catch(() => undefined)
    }
  }

  async function startLoop(port: number) {
    stopLoop()
    const myGen = generation
    let cookieSynced = false

    const syncCookie = () => pushCookieToMcpBridge(port).then((r) => {
      if (r.ok && myGen === generation)
        cookieSynced = true
      return r
    })

    void syncCookie()
    refreshTimer = setInterval(() => {
      if (myGen !== generation)
        return
      void syncCookie()
    }, COOKIE_REFRESH_INTERVAL_MS)

    while (true) {
      if (myGen !== generation)
        return
      try {
        const resp = await gmRequestJson<{
          ok?: boolean
          task?: { id: string, url: string, method?: string, body?: string } | null
        }>('GET', `http://127.0.0.1:${port}/task`, undefined, 20_000)
        if (myGen !== generation)
          return
        if (resp.status === 200) {
          const wasOffline = mcpBridgeLiveState.value.status !== 'online'
          if (wasOffline) {
            mcpBridgeLiveState.value = {
              ...mcpBridgeLiveState.value,
              status: 'online',
              error: undefined,
            }
            if (!cookieSynced)
              void syncCookie()
          }
          if (resp.data?.task) {
            await runProxyTask(port, resp.data.task)
            continue
          }
        }
        if (resp.status !== 200) {
          mcpBridgeLiveState.value = {
            ...mcpBridgeLiveState.value,
            status: 'offline',
            error: `HTTP ${resp.status}`,
          }
          await new Promise(r => setTimeout(r, OFFLINE_BACKOFF_MS))
        }
      }
      catch {
        if (myGen !== generation)
          return
        mcpBridgeLiveState.value = {
          ...mcpBridgeLiveState.value,
          status: 'offline',
          error: '未检测到本地 mcp-115 服务',
        }
        await new Promise(r => setTimeout(r, OFFLINE_BACKOFF_MS))
      }
    }
  }

  watch(
    [() => userSettings.value.enableMcpBridge, () => userSettings.value.mcpBridgePort],
    ([enabled, port]) => {
      if (enabled)
        void startLoop(normalizeMcpBridgePort(port))
      else
        stopLoop()
    },
    { immediate: true },
  )
}
