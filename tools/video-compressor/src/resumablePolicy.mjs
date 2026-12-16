/**
 * 根据本地已存在原片字节数与远端期望字节数，决定下载动作（跳过 / Range 断点续传 / 全量重下）
 * @param {{ existingBytes?: number, expectedBytes?: number }} params
 */
export function decideDownloadAction({ existingBytes = 0, expectedBytes = 0 } = {}) {
  const existing = Number(existingBytes) || 0
  const expected = Number(expectedBytes) || 0

  if (existing <= 0) {
    return { action: 'fresh', startByte: 0, rangeHeader: null }
  }

  if (expected > 0 && existing === expected) {
    return { action: 'skip', startByte: expected, rangeHeader: null }
  }

  if (expected > 0 && existing > expected) {
    // 本地文件异常超标，重新下载覆盖
    return { action: 'fresh', startByte: 0, rangeHeader: null }
  }

  return {
    action: 'resume',
    startByte: existing,
    rangeHeader: `bytes=${existing}-`,
  }
}

/**
 * 仅在云端替换二次校验通过（且未指定保留缓存）时才清理本地原片与成片临时文件
 * @param {{ replacedVerified?: boolean, keepCache?: boolean }} params
 */
export function decideCleanupAction({ replacedVerified = false, keepCache = false } = {}) {
  const shouldDelete = Boolean(replacedVerified) && !Boolean(keepCache)
  return {
    deleteOrig: shouldDelete,
    deleteComp: shouldDelete,
  }
}

/**
 * 构建 NVENC 全链路 GPU 缩放或 CPU 回退参数
 * @param {{ targetHeight?: number | null, useGpuScale?: boolean, fps?: number }} params
 */
export function buildNvencScaleArgs({ targetHeight = null, useGpuScale = true, fps = 0 } = {}) {
  const height = Number(targetHeight)
  const hasScale = Number.isFinite(height) && height > 0
  const gpu = Boolean(useGpuScale)

  const inputArgs = gpu ? ['-hwaccel', 'cuda', '-hwaccel_output_format', 'cuda'] : []
  let vfArgs = []
  if (hasScale) {
    vfArgs = gpu
      ? ['-vf', `scale_cuda=-2:${height}:interp_algo=lanczos:format=p010le`]
      : ['-vf', `scale=-2:${height}:flags=lanczos`]
  }

  return {
    inputArgs,
    vfArgs,
    fpsArgs: Number(fps) > 30.5 ? ['-r', '30'] : [],
    omitPixFmt: gpu,
  }
}

/**
 * 根据码控模式生成 ffmpeg 码率控制参数（constrained-vbr 或 capped-cq）
 * @param {{ rateControlMode?: string, cq?: number | null, targetVideoMbps?: number, maxrateMbps?: number, bufsizeMbps?: number }} params
 */
export function buildRateControlArgs({
  rateControlMode = 'constrained-vbr',
  cq = null,
  targetVideoMbps,
  maxrateMbps,
  bufsizeMbps,
} = {}) {
  if (rateControlMode === 'capped-cq' && cq != null && Number.isFinite(Number(cq))) {
    return [
      '-cq',
      String(Number(cq)),
      '-b:v',
      '0',
      '-maxrate',
      `${maxrateMbps}M`,
      '-bufsize',
      `${bufsizeMbps}M`,
    ]
  }

  return [
    '-b:v',
    `${targetVideoMbps}M`,
    '-maxrate',
    `${maxrateMbps}M`,
    '-bufsize',
    `${bufsizeMbps}M`,
  ]
}

/**
 * 构建 115 OSS multipart 表单上传的 curl 参数数组
 * @param {{ oss: { host: string, object: string, policy: string, accessid: string, callback: string, signature: string }, filePath: string, uploadFileName: string, connectTimeoutSec?: number, lowSpeedLimit?: number, lowSpeedTime?: number }} params
 */
export function buildCurlOssUploadArgs({
  oss,
  filePath,
  uploadFileName,
  connectTimeoutSec = 30,
  lowSpeedLimit = 10240,
  lowSpeedTime = 120,
}) {
  return [
    '-sS',
    '-w',
    '\n%{http_code}',
    '--connect-timeout',
    String(connectTimeoutSec),
    '--speed-limit',
    String(lowSpeedLimit),
    '--speed-time',
    String(lowSpeedTime),
    '-F',
    `name=${uploadFileName}`,
    '-F',
    `key=${oss.object}`,
    '-F',
    `policy=${oss.policy}`,
    '-F',
    `OSSAccessKeyId=${oss.accessid}`,
    '-F',
    'success_action_status=200',
    '-F',
    `callback=${oss.callback}`,
    '-F',
    `signature=${oss.signature}`,
    '-F',
    `file=@"${filePath}";filename="${uploadFileName}";type=video/mp4`,
    oss.host,
  ]
}
