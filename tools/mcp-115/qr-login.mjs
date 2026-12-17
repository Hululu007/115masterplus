import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { inflateSync } from 'node:zlib'

export const SUPPORTED_QR_APPS = [
  'tv',
  'alipaymini',
  'wechatmini',
  'harmony',
  'ipad',
  'qandroid',
  'android',
  'ios',
  'mac',
  'windows',
  'linux',
  'web',
]

export const DEFAULT_QR_APP = 'tv'

const QRCODE_API_ORIGIN = 'https://qrcodeapi.115.com'
const PASSPORT_API_ORIGIN = 'https://passportapi.115.com'
const WEB_API_ORIGIN = 'https://webapi.115.com'
const DEFAULT_USER_AGENT
  = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'

/** 校验并规范化 115 扫码客户端类型标识 */
export function normalizeQrApp(app) {
  if (app === undefined || app === null || String(app).trim() === '')
    return DEFAULT_QR_APP
  const normalized = String(app).trim().toLowerCase()
  if (!SUPPORTED_QR_APPS.includes(normalized)) {
    throw new Error(
      `不支持的 115 客户端标识 "${app}"。可选值：${SUPPORTED_QR_APPS.join(', ')}`,
    )
  }
  return normalized
}

/** 从完整 Cookie 或 UID 中提取中间端槽位标识（如 A1 / H1 / R2），绝不返回完整 UID */
export function extractUidSlot(cookieOrUid) {
  if (!cookieOrUid)
    return null
  const text = String(cookieOrUid).trim()
  const cookieMatch = text.match(/(?:^|;\s*)UID=[^_;]+_([A-Za-z0-9]+)_/)
  if (cookieMatch?.[1])
    return cookieMatch[1]
  const uidMatch = text.match(/^[^_;]+_([A-Za-z0-9]+)_/)
  return uidMatch?.[1] ?? null
}

/**
 * 判断是否应保留本机已配置的独立扫码槽位（防止浏览器桥推送的网页 A1 Cookie 覆盖 R1/R2/I1 等独立槽位）
 */
export function shouldPreserveIndependentSlot(existingMeta, incomingCookie, force = false) {
  if (force || !existingMeta?.hasCookie)
    return false
  const existingIsIndependent = Boolean(
    (existingMeta.app && existingMeta.app !== 'web')
    || (existingMeta.uidSlot && existingMeta.uidSlot !== 'A1'),
  )
  if (!existingIsIndependent)
    return false
  const incomingSlot = extractUidSlot(incomingCookie)
  return incomingSlot === null || incomingSlot === 'A1'
}

/** 将 115 登录接口返回的 cookie 对象格式化为标准请求头字符串 */
export function formatCookieObject(cookieObj) {
  if (!cookieObj || typeof cookieObj !== 'object')
    throw new Error('115 登录响应缺少 cookie 对象')

  const entries = Object.entries(cookieObj)
    .map(([k, v]) => [String(k).trim(), v === undefined || v === null ? '' : String(v).trim()])
    .filter(([k, v]) => Boolean(k) && Boolean(v))

  const map = new Map(entries)
  for (const required of ['UID', 'CID', 'SEID']) {
    if (!map.get(required))
      throw new Error(`115 登录响应缺少必要 Cookie 字段：${required}`)
  }

  return entries.map(([k, v]) => `${k}=${v}`).join('; ')
}

/** 生成 115 官方登录二维码图片 URL */
export function buildQrImageUrl(uid) {
  const url = new URL('/api/1.0/web/1.0/qrcode', QRCODE_API_ORIGIN)
  url.searchParams.set('qrfrom', '1')
  url.searchParams.set('uid', String(uid))
  return url.href
}

async function fetchJsonWithTimeout(fetchImpl, url, options = {}, timeoutMs = 15_000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'user-agent': DEFAULT_USER_AGENT,
        ...(options.headers ?? {}),
      },
    })
    if (!res.ok)
      throw new Error(`HTTP ${res.status}`)
    const text = await res.text()
    try {
      return JSON.parse(text)
    }
    catch {
      const match = text.match(/^[^(]*\((.*)\)\s*;?$/s)
      if (match?.[1])
        return JSON.parse(match[1])
      throw new Error('115 接口返回了无效 JSON')
    }
  }
  finally {
    clearTimeout(timer)
  }
}

/** 申请新的 115 登录二维码 token */
export async function requestQrToken(fetchImpl = fetch) {
  const url = new URL('/api/1.0/web/1.0/token', QRCODE_API_ORIGIN).href
  const raw = await fetchJsonWithTimeout(fetchImpl, url, { method: 'GET' }, 15_000)
  const data = raw?.data ?? {}
  const uid = data.uid ? String(data.uid) : ''
  const time = data.time !== undefined && data.time !== null ? String(data.time) : ''
  const sign = data.sign ? String(data.sign) : ''
  const qrcode = data.qrcode ? String(data.qrcode) : ''

  if (!raw?.state || !uid || !time || !sign)
    throw new Error(raw?.error || raw?.message || '无法获取 115 登录二维码')

  return {
    uid,
    time,
    sign,
    qrcode,
    qrImageUrl: buildQrImageUrl(uid),
  }
}

/** 轮询 115 二维码扫码状态 */
export async function pollQrStatus(token, fetchImpl = fetch) {
  const url = new URL('/get/status/', QRCODE_API_ORIGIN)
  url.searchParams.set('uid', String(token.uid))
  url.searchParams.set('time', String(token.time))
  url.searchParams.set('sign', String(token.sign))
  url.searchParams.set('_', String(Math.floor(Date.now() / 1000)))

  const raw = await fetchJsonWithTimeout(fetchImpl, url.href, { method: 'GET' }, 35_000)
  const data = raw?.data ?? {}
  const rawStatus = Number(data.status ?? -1)
  const code = Number(raw?.code ?? raw?.errno ?? raw?.err_code ?? 0)
  const message = String(raw?.message ?? raw?.error ?? raw?.err_msg ?? '')

  if (rawStatus === 2)
    return { state: 'confirmed', rawStatus, message }
  if (rawStatus === 1)
    return { state: 'scanned', rawStatus, message }
  if (rawStatus === -1 || rawStatus === -2 || code === 40199002 || (!raw?.state && code !== 0))
    return { state: 'expired', rawStatus, message: message || '二维码已过期' }

  return { state: 'waiting', rawStatus, message }
}

/** 扫码确认后按指定客户端槽位换取独立 Cookie */
export async function exchangeQrCodeForCookie(uid, app, fetchImpl = fetch) {
  const normalizedApp = normalizeQrApp(app)
  const url = new URL(`/app/1.0/${normalizedApp}/1.0/login/qrcode`, PASSPORT_API_ORIGIN).href
  const body = new URLSearchParams({
    account: String(uid),
    app: normalizedApp,
  }).toString()

  const raw = await fetchJsonWithTimeout(
    fetchImpl,
    url,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'referer': 'https://115.com/',
        'origin': 'https://115.com',
      },
      body,
    },
    15_000,
  )

  if (!raw?.state) {
    throw new Error(
      raw?.message || raw?.error || raw?.err_msg || `换取 Cookie 失败（code=${raw?.errno ?? raw?.code ?? 'unknown'}）`,
    )
  }

  const cookie = formatCookieObject(raw?.data?.cookie)
  return {
    cookie,
    app: normalizedApp,
    uidSlot: extractUidSlot(cookie),
  }
}

/** 验证获取到的 Cookie 是否可正常调用 115 /files 接口 */
export async function verifyCookie(cookie, fetchImpl = fetch) {
  const url = new URL('/files', WEB_API_ORIGIN)
  url.searchParams.set('cid', '0')
  url.searchParams.set('limit', '1')
  url.searchParams.set('format', 'json')

  try {
    const data = await fetchJsonWithTimeout(
      fetchImpl,
      url.href,
      {
        method: 'GET',
        headers: {
          cookie,
          referer: 'https://115.com/',
          origin: 'https://115.com',
        },
      },
      15_000,
    )
    if (data?.state)
      return { ok: true, error: null }
    return { ok: false, error: String(data?.error ?? data?.message ?? '登录态校验失败') }
  }
  catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

function paethPredictor(a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc)
    return a
  if (pb <= pc)
    return b
  return c
}

function parsePng(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  const sig = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
  if (buf.length < 8 || !sig.every((b, i) => buf[i] === b))
    throw new Error('无效的 PNG 数据')

  let offset = 8
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  let palette = null
  const idatChunks = []

  while (offset + 8 <= buf.length) {
    const len = buf.readUInt32BE(offset)
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii')
    const dataStart = offset + 8
    const dataEnd = dataStart + len
    if (dataEnd + 4 > buf.length)
      break
    const chunk = buf.subarray(dataStart, dataEnd)

    if (type === 'IHDR') {
      width = chunk.readUInt32BE(0)
      height = chunk.readUInt32BE(4)
      bitDepth = chunk[8]
      colorType = chunk[9]
      const interlace = chunk[12]
      if (interlace !== 0)
        throw new Error('不支持交错 PNG')
    }
    else if (type === 'PLTE') {
      palette = chunk
    }
    else if (type === 'IDAT') {
      idatChunks.push(chunk)
    }
    else if (type === 'IEND') {
      break
    }
    offset = dataEnd + 4
  }

  if (!width || !height || idatChunks.length === 0)
    throw new Error('PNG 缺少必要块')
  if (bitDepth !== 8)
    throw new Error(`不支持的 PNG 位深：${bitDepth}`)

  const bppMap = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }
  const bpp = bppMap[colorType]
  if (!bpp)
    throw new Error(`不支持的 PNG 颜色类型：${colorType}`)

  const raw = inflateSync(Buffer.concat(idatChunks))
  const stride = width * bpp
  const pixels = new Uint8Array(width * height * bpp)

  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1)
    const filter = raw[rowStart]
    const outRow = y * stride
    const prevRow = (y - 1) * stride

    for (let x = 0; x < stride; x++) {
      const val = raw[rowStart + 1 + x]
      const a = x >= bpp ? pixels[outRow + x - bpp] : 0
      const b = y > 0 ? pixels[prevRow + x] : 0
      const c = y > 0 && x >= bpp ? pixels[prevRow + x - bpp] : 0

      let recon = val
      if (filter === 1)
        recon = (val + a) & 0xFF
      else if (filter === 2)
        recon = (val + b) & 0xFF
      else if (filter === 3)
        recon = (val + ((a + b) >> 1)) & 0xFF
      else if (filter === 4)
        recon = (val + paethPredictor(a, b, c)) & 0xFF

      pixels[outRow + x] = recon
    }
  }

  return { width, height, colorType, bpp, palette, pixels }
}

function isDarkPixel(parsed, x, y) {
  const { width, colorType, bpp, palette, pixels } = parsed
  const idx = (y * width + x) * bpp
  let r = 255
  let g = 255
  let b = 255
  let a = 255

  if (colorType === 0) {
    r = g = b = pixels[idx]
  }
  else if (colorType === 2) {
    r = pixels[idx]
    g = pixels[idx + 1]
    b = pixels[idx + 2]
  }
  else if (colorType === 3 && palette) {
    const pIdx = pixels[idx] * 3
    r = palette[pIdx] ?? 255
    g = palette[pIdx + 1] ?? 255
    b = palette[pIdx + 2] ?? 255
  }
  else if (colorType === 4) {
    r = g = b = pixels[idx]
    a = pixels[idx + 1]
  }
  else if (colorType === 6) {
    r = pixels[idx]
    g = pixels[idx + 1]
    b = pixels[idx + 2]
    a = pixels[idx + 3]
  }

  if (a < 128)
    return false
  return 0.299 * r + 0.587 * g + 0.114 * b < 128
}

/** 零依赖解码 115 二维码 PNG 并渲染为终端可扫的半块字符图 */
export function decodePngToTerminalQr(pngBuffer) {
  const parsed = parsePng(pngBuffer)
  const { width, height } = parsed

  let minX = width
  let maxX = -1
  let minY = height
  let maxY = -1

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (isDarkPixel(parsed, x, y)) {
        if (x < minX)
          minX = x
        if (x > maxX)
          maxX = x
        if (y < minY)
          minY = y
        if (y > maxY)
          maxY = y
      }
    }
  }

  if (maxX <= minX || maxY <= minY)
    throw new Error('二维码图片中未检测到有效像素')

  const boxWidth = maxX - minX + 1
  const boxHeight = maxY - minY + 1

  let finderRun = 0
  for (let x = minX; x <= maxX; x++) {
    if (isDarkPixel(parsed, x, minY))
      finderRun++
    else
      break
  }

  let moduleSize = finderRun >= 7 ? finderRun / 7 : Math.max(1, boxWidth / 33)
  const estModules = Math.round(boxWidth / moduleSize)
  if (estModules < 21 || estModules > 177)
    moduleSize = Math.max(1, boxWidth / 33)

  const cols = Math.max(21, Math.round(boxWidth / moduleSize))
  const rows = Math.max(21, Math.round(boxHeight / moduleSize))
  const quiet = 1
  const totalCols = cols + quiet * 2
  const totalRows = rows + quiet * 2

  const grid = Array.from({ length: totalRows }, () => Array(totalCols).fill(false))
  for (let r = 0; r < rows; r++) {
    const py = Math.min(maxY, Math.floor(minY + (r + 0.5) * moduleSize))
    for (let c = 0; c < cols; c++) {
      const px = Math.min(maxX, Math.floor(minX + (c + 0.5) * moduleSize))
      grid[r + quiet][c + quiet] = isDarkPixel(parsed, px, py)
    }
  }

  const lines = []
  for (let r = 0; r < totalRows; r += 2) {
    let line = '\x1B[47m\x1B[30m'
    for (let c = 0; c < totalCols; c++) {
      const top = grid[r][c]
      const bottom = r + 1 < totalRows ? grid[r + 1][c] : false
      if (top && bottom)
        line += '█'
      else if (top && !bottom)
        line += '▀'
      else if (!top && bottom)
        line += '▄'
      else
        line += ' '
    }
    line += '\x1B[0m'
    lines.push(line)
  }

  return lines.join('\n')
}

/** 判断当前是否具备可自动弹出图形窗口的本地桌面环境 */
export function canAutoOpenGui(env = process.env, platform = process.platform) {
  if (env.SSH_CONNECTION || env.SSH_TTY || env.CI)
    return false
  if (platform === 'darwin' || platform === 'win32')
    return true
  if (platform === 'linux')
    return Boolean(env.DISPLAY || env.WAYLAND_DISPLAY)
  return false
}

/** 读取本机 config.json 中已记录的客户端槽位（若有效则直接复用） */
export function readSavedQrApp(configPath) {
  try {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'))
    const candidate = raw?.app ? String(raw.app).trim().toLowerCase() : ''
    if (candidate && SUPPORTED_QR_APPS.includes(candidate))
      return normalizeQrApp(candidate)
    return null
  }
  catch {
    return null
  }
}

/** 下载二维码图片并用系统默认图片查看器自动弹出 */
export async function openQrImageInViewer(qrImageUrl, options = {}) {
  const {
    fetchImpl = fetch,
    tmpDir = os.tmpdir(),
    platform = process.platform,
    spawnImpl = spawn,
  } = options

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10_000)
    let bytes
    try {
      const res = await fetchImpl(qrImageUrl, {
        method: 'GET',
        signal: controller.signal,
        headers: { 'user-agent': DEFAULT_USER_AGENT },
      })
      if (!res.ok)
        throw new Error(`HTTP ${res.status}`)
      bytes = Buffer.from(await res.arrayBuffer())
    }
    finally {
      clearTimeout(timer)
    }

    fs.mkdirSync(tmpDir, { recursive: true })
    const imagePath = path.join(tmpDir, '115-mcp-qrcode.png')
    fs.writeFileSync(imagePath, bytes)

    let child = null
    if (platform === 'darwin')
      child = spawnImpl('open', [imagePath], { detached: true, stdio: 'ignore' })
    else if (platform === 'win32')
      child = spawnImpl('cmd', ['/c', 'start', '', imagePath], { detached: true, stdio: 'ignore' })
    else
      child = spawnImpl('xdg-open', [imagePath], { detached: true, stdio: 'ignore' })

    child?.unref?.()
    return { opened: true, imagePath, error: null }
  }
  catch (err) {
    return {
      opened: false,
      imagePath: null,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

/** 下载二维码图片并转换为终端字符图（失败时返回 null，不影响链接扫码） */
export async function fetchTerminalQr(qrImageUrl, fetchImpl = fetch) {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10_000)
    try {
      const res = await fetchImpl(qrImageUrl, {
        method: 'GET',
        signal: controller.signal,
        headers: { 'user-agent': DEFAULT_USER_AGENT },
      })
      if (!res.ok)
        return null
      const arrayBuf = await res.arrayBuffer()
      return decodePngToTerminalQr(Buffer.from(arrayBuf))
    }
    finally {
      clearTimeout(timer)
    }
  }
  catch {
    return null
  }
}
