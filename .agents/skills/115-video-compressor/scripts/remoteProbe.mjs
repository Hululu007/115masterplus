import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/**
 * 检查本机是否安装了 ffprobe
 */
export async function checkFfprobeAvailable() {
  try {
    const { stdout } = await execFileAsync('ffprobe', ['-version'], { timeout: 5000 })
    const firstLine = stdout.split(/\r?\n/)[0]?.trim() ?? 'ffprobe'
    return { available: true, version: firstLine }
  }
  catch (error) {
    return {
      available: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

/**
 * 解析 ffprobe 帧率字符串（如 "30000/1001"、"24/1"）
 * @param {string | undefined} rawRate
 * @returns {number | null}
 */
export function parseFps(rawRate) {
  if (!rawRate || typeof rawRate !== 'string')
    return null
  const trimmed = rawRate.trim()
  if (!trimmed || trimmed === '0/0')
    return null
  if (trimmed.includes('/')) {
    const [numStr, denStr] = trimmed.split('/')
    const num = Number(numStr)
    const den = Number(denStr)
    if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0)
      return null
    return Number((num / den).toFixed(2))
  }
  const n = Number(trimmed)
  return Number.isFinite(n) && n > 0 ? Number(n.toFixed(2)) : null
}

function toMbps(rawBitRate) {
  const bps = Number(rawBitRate)
  if (!Number.isFinite(bps) || bps <= 0)
    return null
  return Number((bps / 1_000_000).toFixed(2))
}

function toKbps(rawBitRate) {
  const bps = Number(rawBitRate)
  if (!Number.isFinite(bps) || bps <= 0)
    return null
  return Math.round(bps / 1000)
}

/**
 * 纯解析 ffprobe JSON 输出，提取主视频流、主音频流与容器信息
 * @param {object} raw
 */
export function parseFfprobeJson(raw) {
  const streams = Array.isArray(raw?.streams) ? raw.streams : []
  const format = raw?.format ?? {}

  const videoStream = streams.find(
    s => s && s.codec_type === 'video' && s.disposition?.attached_pic !== 1,
  )
  if (!videoStream)
    throw new Error('ffprobe 未检测到有效视频流')

  const audioStream = streams.find(s => s && s.codec_type === 'audio') ?? null

  const formatDuration = Number(format.duration ?? 0)
  const streamDuration = Number(videoStream.duration ?? 0)
  const durationSec = Number.isFinite(formatDuration) && formatDuration > 0
    ? Math.round(formatDuration)
    : (Number.isFinite(streamDuration) && streamDuration > 0 ? Math.round(streamDuration) : 0)

  const formatBitrateMbps = toMbps(format.bit_rate)
  const videoBitrateMbps = toMbps(videoStream.bit_rate)

  return {
    videoCodec: String(videoStream.codec_name ?? '').toLowerCase(),
    codecTag: String(videoStream.codec_tag_string ?? ''),
    width: Number(videoStream.width ?? 0) || 0,
    height: Number(videoStream.height ?? 0) || 0,
    fps: parseFps(videoStream.avg_frame_rate) ?? parseFps(videoStream.r_frame_rate),
    pixFmt: String(videoStream.pix_fmt ?? ''),
    videoBitrateMbps,
    formatBitrateMbps,
    formatName: String(format.format_name ?? ''),
    durationSec,
    audioCodec: audioStream ? String(audioStream.codec_name ?? '').toLowerCase() : null,
    audioChannels: audioStream ? (Number(audioStream.channels ?? 0) || null) : null,
    audioBitrateKbps: audioStream ? toKbps(audioStream.bit_rate) : null,
  }
}

/**
 * 对远程 115 直链执行零下载 HTTP Range ffprobe 探测
 * 必须携带与取直链完全一致的 User-Agent 与 Cookie
 */
export async function probeRemoteVideo({ url, cookie, userAgent, timeoutMs = 25_000 }) {
  if (!url)
    throw new Error('probeRemoteVideo 缺少 url 参数')

  const headerLines = []
  if (cookie)
    headerLines.push(`Cookie: ${cookie}`)
  headerLines.push('Referer: https://115.com/')

  const args = [
    '-v',
    'error',
    '-show_format',
    '-show_streams',
    '-print_format',
    'json',
    '-analyzeduration',
    '5000000',
    '-probesize',
    '5000000',
    '-rw_timeout',
    String(Math.max(5000, timeoutMs) * 1000),
  ]

  if (userAgent)
    args.push('-user_agent', userAgent)
  if (headerLines.length > 0)
    args.push('-headers', `${headerLines.join('\r\n')}\r\n`)

  args.push(url)

  const { stdout } = await execFileAsync('ffprobe', args, {
    timeout: timeoutMs + 5000,
    maxBuffer: 4 * 1024 * 1024,
  })

  const parsed = JSON.parse(stdout)
  return parseFfprobeJson(parsed)
}
