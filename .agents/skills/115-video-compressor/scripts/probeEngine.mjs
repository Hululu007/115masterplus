import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const DEFAULT_PRESETS_PATH = path.resolve(__dirname, '../presets.json')

const LEGACY_CONTAINER_EXTS = new Set([
  '.mpg',
  '.mpeg',
  '.vob',
  '.wmv',
  '.avi',
  '.rmvb',
  '.rm',
  '.flv',
  '.ts',
  '.m2ts',
])

const TIER_ORDER = ['sd', 'hd720p', 'fhd1080p', 'uhd4k']

/**
 * 读取预设与筛选规则配置
 * @param {string} [customPath]
 */
export function loadPresetsConfig(customPath = DEFAULT_PRESETS_PATH) {
  const raw = fs.readFileSync(customPath, 'utf8')
  return JSON.parse(raw)
}

/**
 * 计算平均总码率（Mbps）
 * @param {number} sizeBytes
 * @param {number} durationSec
 * @returns {number | null}
 */
export function calcAvgMbps(sizeBytes, durationSec) {
  if (!Number.isFinite(sizeBytes) || !Number.isFinite(durationSec) || sizeBytes <= 0 || durationSec <= 0)
    return null
  return Number(((sizeBytes * 8) / (durationSec * 1_000_000)).toFixed(2))
}

/**
 * 判断是否属于老编码常见封装扩展名
 * @param {string} filename
 * @returns {boolean}
 */
export function isLegacyContainerFilename(filename) {
  if (!filename)
    return false
  const ext = path.extname(filename).toLowerCase()
  return LEGACY_CONTAINER_EXTS.has(ext)
}

/**
 * 按 115 vdi 清晰度编码匹配档位（1=标清 2=高清 3=超清 4=1080P 5=4K 100=原画）
 * 未知 vdi 回退 fhd1080p
 */
export function resolveTierByVdi(vdi, tiers) {
  const code = Number(vdi)
  if (Number.isFinite(code)) {
    for (const key of TIER_ORDER) {
      const tier = tiers[key]
      if (tier && Array.isArray(tier.vdi) && tier.vdi.includes(code))
        return { key, ...tier }
    }
  }
  const fallbackKey = tiers.fhd1080p ? 'fhd1080p' : Object.keys(tiers)[0]
  return { key: fallbackKey, ...tiers[fallbackKey] }
}

/**
 * 按实际视频高度匹配清晰度档位
 */
export function resolveTierByHeight(height, tiers) {
  const h = Number(height)
  if (Number.isFinite(h) && h > 0) {
    for (const key of TIER_ORDER) {
      const tier = tiers[key]
      if (tier && h <= tier.maxHeight)
        return { key, ...tier }
    }
  }
  const fallbackKey = tiers.uhd4k ? 'uhd4k' : TIER_ORDER[TIER_ORDER.length - 1]
  return { key: fallbackKey, ...tiers[fallbackKey] }
}

/**
 * 第一层：零额外请求的秒级粗筛（基于 115 列表自带的 size / play_long / vdi 与扩展名）
 */
export function evaluateCoarseFilter(video, filterConfig) {
  const size = Number(video.size ?? 0)
  const duration = Number(video.duration ?? 0)
  const avgMbps = calcAvgMbps(size, duration)
  const tier = resolveTierByVdi(video.vdi, filterConfig.tiers)

  if (size <= 0) {
    return {
      status: 'skip',
      reason: 'invalid_size',
      reasonText: '文件体积无效（≤ 0）',
      tierKey: tier.key,
      tierLabel: tier.label,
      avgMbps,
    }
  }

  if (duration > 0 && duration < (filterConfig.minDurationSec ?? 300)) {
    return {
      status: 'skip',
      reason: 'duration_too_short',
      reasonText: `时长不足 ${filterConfig.minDurationSec ?? 300}s，跳过`,
      tierKey: tier.key,
      tierLabel: tier.label,
      avgMbps,
    }
  }

  if (isLegacyContainerFilename(video.name)) {
    return {
      status: 'candidate',
      reason: 'legacy_container_candidate',
      reasonText: '老容器/老编码候选，建议远程探测确认',
      tierKey: tier.key,
      tierLabel: tier.label,
      avgMbps,
    }
  }

  if (avgMbps === null) {
    return {
      status: 'candidate',
      reason: 'missing_duration_candidate',
      reasonText: '缺少时长信息，需远程探测确认',
      tierKey: tier.key,
      tierLabel: tier.label,
      avgMbps: null,
    }
  }

  if (avgMbps > tier.encodeAboveMbps) {
    return {
      status: 'candidate',
      reason: 'coarse_bitrate_exceeded',
      reasonText: `平均码率 ${avgMbps} Mbps > ${tier.label}阈值 ${tier.encodeAboveMbps} Mbps`,
      tierKey: tier.key,
      tierLabel: tier.label,
      avgMbps,
    }
  }

  return {
    status: 'skip',
    reason: 'coarse_bitrate_ok',
    reasonText: `平均码率 ${avgMbps} Mbps ≤ ${tier.label}阈值 ${tier.encodeAboveMbps} Mbps`,
    tierKey: tier.key,
    tierLabel: tier.label,
    avgMbps,
  }
}

/**
 * 估算压后体积与节省空间（用于预检报告参考）
 */
function estimateSavings(video, probeInfo, reason) {
  const size = Number(video.size ?? 0)
  if (size <= 0)
    return { estimatedRatio: null, estimatedOutputBytes: null, estimatedSavedBytes: null }

  let ratio = 0.55
  if (reason === 'always_encode_codec')
    ratio = 0.35
  else if (probeInfo.videoCodec === 'hevc')
    ratio = 0.6
  else if ((probeInfo.videoBitrateMbps ?? 0) >= 20)
    ratio = 0.4

  const estimatedOutputBytes = Math.round(size * ratio)
  return {
    estimatedRatio: ratio,
    estimatedOutputBytes,
    estimatedSavedBytes: Math.max(0, size - estimatedOutputBytes),
  }
}

/**
 * 第二层：基于远程 ffprobe 结果执行精准压制/跳过决策
 */
export function evaluateProbeResult(video, probeInfo, filterConfig) {
  const tier = probeInfo.height > 0
    ? resolveTierByHeight(probeInfo.height, filterConfig.tiers)
    : resolveTierByVdi(video.vdi, filterConfig.tiers)

  const avgMbps = calcAvgMbps(video.size, probeInfo.durationSec || video.duration)
  const effectiveMbps = probeInfo.videoBitrateMbps ?? probeInfo.formatBitrateMbps ?? avgMbps
  const codec = String(probeInfo.videoCodec ?? '').toLowerCase()
  const alwaysEncode = Array.isArray(filterConfig.alwaysEncodeCodecs)
    && filterConfig.alwaysEncodeCodecs.includes(codec)

  if (alwaysEncode) {
    return {
      decision: 'encode',
      reason: 'always_encode_codec',
      reasonText: `老编码 ${codec} 强制压制为 HEVC`,
      tierKey: tier.key,
      tierLabel: tier.label,
      effectiveMbps,
      ...estimateSavings(video, probeInfo, 'always_encode_codec'),
    }
  }

  if (codec === 'hevc' && effectiveMbps !== null && effectiveMbps < tier.skipHevcBelowMbps) {
    return {
      decision: 'skip',
      reason: 'hevc_already_efficient',
      reasonText: `已是 HEVC 且码率 ${effectiveMbps} Mbps < 阈值 ${tier.skipHevcBelowMbps} Mbps`,
      tierKey: tier.key,
      tierLabel: tier.label,
      effectiveMbps,
      estimatedRatio: null,
      estimatedOutputBytes: null,
      estimatedSavedBytes: null,
    }
  }

  if (effectiveMbps !== null && effectiveMbps > tier.encodeAboveMbps) {
    return {
      decision: 'encode',
      reason: 'high_bitrate',
      reasonText: `${codec || 'video'} 码率 ${effectiveMbps} Mbps > ${tier.label}阈值 ${tier.encodeAboveMbps} Mbps`,
      tierKey: tier.key,
      tierLabel: tier.label,
      effectiveMbps,
      ...estimateSavings(video, probeInfo, 'high_bitrate'),
    }
  }

  return {
    decision: 'skip',
    reason: 'bitrate_within_threshold',
    reasonText: `${codec || 'video'} 码率 ${effectiveMbps ?? '未知'} Mbps 未超 ${tier.label}阈值 ${tier.encodeAboveMbps} Mbps`,
    tierKey: tier.key,
    tierLabel: tier.label,
    effectiveMbps,
    estimatedRatio: null,
    estimatedOutputBytes: null,
    estimatedSavedBytes: null,
  }
}
