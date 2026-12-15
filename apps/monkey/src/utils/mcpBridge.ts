import type { CustomActorMergeGroup, LibraryEntry } from '@/utils/mediaIndex'
import { GM_xmlhttpRequest } from '$'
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

export interface CompactLibraryIndexPayload {
  version: number
  updatedAt: number
  actorAliases: Record<string, string[]>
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
      onerror: () => reject(new Error('无法连接到本地 mcp-115 服务')),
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

/** 将当前 115 登录 Cookie 推送到本地 mcp-115 桥 */
export async function pushCookieToMcpBridge(port?: number): Promise<{ ok: boolean, error?: string }> {
  if (typeof document === 'undefined')
    return { ok: false, error: '当前环境无 document' }
  const cookie = document.cookie || ''
  if (!/UID=/.test(cookie) || !/CID=/.test(cookie) || !/SEID=/.test(cookie))
    return { ok: false, error: '当前页面未检测到完整 115 登录 Cookie' }

  const targetPort = normalizeMcpBridgePort(port ?? userSettings.value.mcpBridgePort)
  try {
    const resp = await gmRequestJson<{ ok?: boolean, error?: string }>(
      'POST',
      `http://127.0.0.1:${targetPort}/cookie`,
      { cookie },
      4000,
    )
    if (resp.status >= 200 && resp.status < 300 && resp.data?.ok)
      return { ok: true }
    return { ok: false, error: resp.data?.error || `HTTP ${resp.status}` }
  }
  catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '推送 Cookie 失败' }
  }
}

/** 将影视库条目与演员合并别名压缩为精简索引载荷 */
export function buildCompactLibraryIndexPayload(
  entries: readonly LibraryEntry[],
  customActorMerges: readonly CustomActorMergeGroup[] = [],
): CompactLibraryIndexPayload {
  const actorAliases: Record<string, string[]> = {}
  for (const group of customActorMerges) {
    const canonical = group.canonical?.trim()
    if (!canonical)
      continue
    const aliases = Array.from(new Set(group.aliases.map(a => a.trim()).filter(Boolean)))
    if (aliases.length > 0)
      actorAliases[canonical] = aliases
  }

  return {
    version: 1,
    updatedAt: Date.now(),
    actorAliases,
    entries: entries.map(entry => ({
      mediaKey: entry.mediaKey,
      ...(entry.externalId ? { externalId: entry.externalId } : {}),
      title: entry.meta?.title || entry.externalId || entry.files[0]?.name || entry.mediaKey,
      kind: entry.kind,
      ...(entry.meta?.year ? { year: entry.meta.year } : {}),
      actors: (entry.meta?.actors ?? []).map(actor => actor.name).filter(Boolean),
      genres: [...(entry.meta?.genres ?? [])],
      starred: Boolean(entry.starred),
      marked: entry.markerCount > 0,
      files: entry.files.map(file => ({
        fid: file.fid,
        cid: file.cid,
        pickCode: file.pickCode,
        name: file.name,
        size: file.size,
      })),
    })),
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
    try {
      const fetchInit: RequestInit = {
        method: task.method || 'GET',
        credentials: 'include',
      }
      if (task.body && task.method === 'POST') {
        fetchInit.headers = { 'Content-Type': 'application/x-www-form-urlencoded' }
        fetchInit.body = task.body
      }
      const res = await fetch(task.url, fetchInit)
      const body = await res.text()
      await gmRequestJson('POST', `http://127.0.0.1:${port}/result`, {
        id: task.id,
        status: res.status,
        body,
      })
    }
    catch (err) {
      await gmRequestJson('POST', `http://127.0.0.1:${port}/result`, {
        id: task.id,
        status: 500,
        body: JSON.stringify({ state: false, error: err instanceof Error ? err.message : 'proxy error' }),
      }).catch(() => undefined)
    }
  }

  async function startLoop(port: number) {
    stopLoop()
    const myGen = generation

    void pushCookieToMcpBridge(port)
    refreshTimer = setInterval(() => {
      if (myGen !== generation)
        return
      void pushCookieToMcpBridge(port)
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
          if (mcpBridgeLiveState.value.status !== 'online') {
            mcpBridgeLiveState.value = {
              ...mcpBridgeLiveState.value,
              status: 'online',
              error: undefined,
            }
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
