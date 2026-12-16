#!/usr/bin/env node
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const DEFAULT_PORT = 26315

export function normalizeBridgePort(rawPort) {
  const num = Math.floor(Number(rawPort) || 0)
  if (num >= 1024 && num <= 65535)
    return num
  return DEFAULT_PORT
}

/**
 * 解析自定义协议 URI（例如 mcp115://start?port=26315）
 * @param {string} rawUri
 * @returns {{ ok: true, action: 'start', port: number } | { ok: false, error: string }}
 */
export function parseProtocolUri(rawUri) {
  if (!rawUri || typeof rawUri !== 'string')
    return { ok: false, error: '缺少协议 URI 参数' }

  let parsed
  try {
    parsed = new URL(rawUri.trim())
  }
  catch {
    return { ok: false, error: `无效的协议 URI: ${rawUri}` }
  }

  if (parsed.protocol !== 'mcp115:')
    return { ok: false, error: `不支持的协议: ${parsed.protocol}` }

  const action = (parsed.hostname || parsed.pathname.replace(/^\/+/, '')).toLowerCase()
  if (action !== 'start')
    return { ok: false, error: `不支持的动作: ${action || '(empty)'}` }

  const port = normalizeBridgePort(parsed.searchParams.get('port'))
  return { ok: true, action: 'start', port }
}

async function isBridgeOnline(port) {
  try {
    const resp = await fetch(`http://127.0.0.1:${port}/status`, {
      signal: AbortSignal.timeout(800),
    })
    if (!resp.ok)
      return false
    const data = await resp.json()
    return Boolean(data?.ok)
  }
  catch {
    return false
  }
}

async function main() {
  const parsed = parseProtocolUri(process.argv[2])
  if (!parsed.ok) {
    console.error(`[mcp-115 protocol] ${parsed.error}`)
    process.exit(1)
  }

  if (await isBridgeOnline(parsed.port)) {
    console.error(`[mcp-115 protocol] bridge already online on 127.0.0.1:${parsed.port}`)
    process.exit(0)
  }

  const dir = path.dirname(fileURLToPath(import.meta.url))
  const serverPath = path.join(dir, 'server.mjs')
  const logPath = path.join(dir, 'bridge-daemon.log')
  const logFd = fs.openSync(logPath, 'a')

  const child = spawn(process.execPath, [serverPath, '--bridge-only'], {
    cwd: dir,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', 'ignore', logFd],
    env: {
      ...process.env,
      MCP_115_BRIDGE_PORT: String(parsed.port),
    },
  })
  child.unref()
  console.error(`[mcp-115 protocol] spawned bridge daemon on 127.0.0.1:${parsed.port} (pid=${child.pid})`)
  process.exit(0)
}

const isEntry = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isEntry) {
  main().catch((err) => {
    console.error('[mcp-115 protocol] fatal:', err)
    process.exit(1)
  })
}
