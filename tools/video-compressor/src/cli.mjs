#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import { createDrive115Client } from './drive115Client.mjs'
import {
  evaluateCoarseFilter,
  evaluateProbeResult,
  loadPresetsConfig,
} from './probeEngine.mjs'
import { checkFfprobeAvailable, probeRemoteVideo } from './remoteProbe.mjs'
import { decodeVideoMetaFromDesc, encodeVideoMetaIntoDesc } from './videoDescMeta.mjs'

function printHelp() {
  console.log(`115 视频两层预检与远程探测 CLI

用法:
  pnpm --filter @115master/video-compressor probe [选项]
  node tools/video-compressor/src/cli.mjs [选项]

选项:
  --cid <id>         扫描指定 115 目录下的视频（默认 "0" 全盘）
  --pickcode <pc>    直接对单个 115 视频（pickcode）执行远程 ffprobe 探测
  --input <path>     从已有的任务清单 JSON（如 compress-tasks.json）读取候选视频
  --coarse-only      仅执行第一层秒级粗筛（0 直链请求、0 ffprobe 调用）
  --limit <n>        第二层远程 ffprobe 最大探测数量（默认 20，0 表示不限制）
  --throttle <ms>    远程 ffprobe 单并发节流间隔毫秒数（默认读取 presets.json）
  --preset <name>    导出任务清单时写入的压制预设名（默认读取 presets.json）
  --out <path>       将建议压制（encode）的任务导出为 JSON 清单（建议输出到 /tmp 或外部缓存目录）
  --json             以 JSON 格式输出探测结果摘要
  --sync-desc        读写 115 文件备注 [115M:VIDEO:v1]：已标记压制（enc）直接跳过探测，探测成功后回写编码/分辨率/码率
  --cookie <str>     临时指定 115 Cookie（也可通过 COOKIE_115 / .env / ~/.115-mcp/config.json 提供）
  --ua <str>         临时指定 User-Agent
  -h, --help         显示帮助信息
`)
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0)
    return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let val = bytes
  let idx = 0
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024
    idx += 1
  }
  return `${val.toFixed(idx >= 2 ? 2 : 0)} ${units[idx]}`
}

function normalizeTaskInput(raw) {
  const tasks = Array.isArray(raw?.tasks) ? raw.tasks : Array.isArray(raw) ? raw : []
  return tasks.map(item => ({
    fid: String(item.fid ?? ''),
    pickCode: String(item.pickCode ?? item.pc ?? ''),
    cid: String(item.cid ?? ''),
    name: String(item.name ?? item.pickCode ?? 'unknown'),
    size: Number(item.size ?? 0) || 0,
    duration: Number(item.duration ?? 0) || 0,
    vdi: item.vdi !== undefined && item.vdi !== null ? Number(item.vdi) : undefined,
    starred: Boolean(item.starred),
    labels: Array.isArray(item.labels) ? item.labels.map(String) : [],
    markers: Array.isArray(item.markers) ? item.markers : undefined,
  }))
}

function printHumanSummary({ total, coarseOnly, coarseStats, results }) {
  console.log(`\n📊 第一层粗筛统计（共 ${total} 部视频）：`)
  console.log(`   - 进入候选：${coarseStats.candidate} 部`)
  console.log(`   - 正常跳过：${coarseStats.skip} 部`)

  if (coarseOnly) {
    console.log('\n💡 已启用 --coarse-only，跳过第二层远程 ffprobe。候选列表：')
    for (const item of results.slice(0, 30)) {
      console.log(`   [CANDIDATE] ${item.video.name} | ${formatBytes(item.video.size)} | ${item.coarse.reasonText}`)
    }
    if (results.length > 30)
      console.log(`   ... 其余 ${results.length - 30} 部略`)
    return
  }

  const encodeList = results.filter(r => r.decision?.decision === 'encode')
  const skipList = results.filter(r => r.decision?.decision === 'skip')
  const failList = results.filter(r => r.error)

  console.log(`\n🔍 第二层远程 ffprobe 结果（共探测 ${results.length} 部）：`)
  console.log(`   - 建议压制 (encode)：${encodeList.length} 部`)
  console.log(`   - 建议跳过 (skip)  ：${skipList.length} 部`)
  if (failList.length > 0)
    console.log(`   - 探测失败 (error) ：${failList.length} 部`)

  console.log('')
  for (const r of results) {
    if (r.error) {
      console.log(`   ❌ [ERROR]  ${r.video.name} -> ${r.error}`)
      continue
    }
    const tag = r.decision.decision === 'encode' ? '✅ [ENCODE]' : '⏭️  [SKIP]  '
    const resStr = r.probe ? `${r.probe.width}x${r.probe.height} ${r.probe.videoCodec}` : '-'
    const brStr = r.decision.effectiveMbps !== null ? `${r.decision.effectiveMbps} Mbps` : '-'
    console.log(
      `   ${tag} ${r.video.name} | ${formatBytes(r.video.size)} | ${resStr} | ${brStr} | ${r.decision.reasonText}`,
    )
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      'cid': { type: 'string', default: '0' },
      'pickcode': { type: 'string' },
      'input': { type: 'string' },
      'coarse-only': { type: 'boolean', default: false },
      'limit': { type: 'string', default: '20' },
      'throttle': { type: 'string' },
      'preset': { type: 'string' },
      'out': { type: 'string' },
      'json': { type: 'boolean', default: false },
      'sync-desc': { type: 'boolean', default: false },
      'cookie': { type: 'string' },
      'ua': { type: 'string' },
      'help': { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: false,
  })

  if (values.help) {
    printHelp()
    return
  }

  const config = loadPresetsConfig()
  const filterConfig = config.filter
  const coarseOnly = Boolean(values['coarse-only'])
  const syncDesc = Boolean(values['sync-desc'])
  const limit = Math.max(0, Number.parseInt(values.limit ?? '20', 10) || 0)
  const throttleMs = values.throttle !== undefined
    ? Math.max(0, Number.parseInt(values.throttle, 10) || 0)
    : Number(filterConfig.remoteProbeThrottleMs ?? 1500)
  const presetName = values.preset || config.defaultPreset

  if (!coarseOnly) {
    const ff = await checkFfprobeAvailable()
    if (!ff.available)
      throw new Error(`未检测到 ffprobe（请先安装 ffmpeg/ffprobe）：${ff.error}`)
  }

  let client = null
  const needClient = !values.input || (!coarseOnly && !values.input) || Boolean(values.pickcode) || syncDesc
  if (needClient) {
    client = await createDrive115Client({
      cookie: values.cookie,
      userAgent: values.ua,
    })
  }

  let videos = []
  if (values.pickcode) {
    const direct = await client.getDirectDownloadUrl(values.pickcode)
    videos = [{
      fid: '',
      pickCode: values.pickcode,
      cid: '',
      name: direct.fileName || `${values.pickcode}.mp4`,
      size: direct.fileSize ?? 0,
      duration: 0,
      vdi: undefined,
      starred: false,
      labels: [],
      _prefetchedUrl: direct.url,
    }]
  }
  else if (values.input) {
    const inputPath = path.resolve(values.input)
    const raw = JSON.parse(fs.readFileSync(inputPath, 'utf8'))
    videos = normalizeTaskInput(raw)
  }
  else {
    videos = await client.listVideos({
      cid: values.cid ?? '0',
      onPage: ({ page, fetched, total }) => {
        if (!values.json)
          process.stderr.write(`\r正在读取 115 视频列表：第 ${page} 页（${fetched}/${total}）...`)
      },
    })
    if (!values.json && videos.length > 0)
      process.stderr.write('\n')
  }

  const coarseEvaluated = videos.map(video => ({
    video,
    coarse: evaluateCoarseFilter(video, filterConfig),
  }))

  const candidates = values.pickcode
    ? coarseEvaluated
    : coarseEvaluated.filter(item => item.coarse.status === 'candidate')

  const coarseStats = {
    candidate: candidates.length,
    skip: coarseEvaluated.length - candidates.length,
  }

  const targetCandidates = limit > 0 ? candidates.slice(0, limit) : candidates
  const results = []

  if (coarseOnly) {
    for (const item of targetCandidates)
      results.push({ video: item.video, coarse: item.coarse, probe: null, decision: null })
  }
  else {
    for (let i = 0; i < targetCandidates.length; i += 1) {
      const { video, coarse } = targetCandidates[i]
      if (!values.json)
        process.stderr.write(`[${i + 1}/${targetCandidates.length}] 探测 ${video.name}...\n`)

      try {
        let rawDesc = null
        if (syncDesc && video.fid) {
          try {
            rawDesc = await client.getFileDesc(video.fid)
            const existing = decodeVideoMetaFromDesc(rawDesc)
            if (existing?.enc) {
              results.push({
                video,
                coarse,
                probe: null,
                decision: { decision: 'skip', effectiveMbps: existing.br ?? null, reasonText: `备注已标记压制 (${existing.enc})` },
              })
              continue
            }
          }
          catch (descError) {
            rawDesc = null
            if (!values.json)
              process.stderr.write(`   ⚠️ 读取备注失败，继续探测：${descError instanceof Error ? descError.message : String(descError)}\n`)
          }
        }

        const directUrl = video._prefetchedUrl ?? (await client.getDirectDownloadUrl(video.pickCode)).url
        const probe = await probeRemoteVideo({
          url: directUrl,
          cookie: client.cookie,
          userAgent: client.userAgent,
        })
        const effectiveVideo = {
          ...video,
          duration: video.duration > 0 ? video.duration : probe.durationSec,
        }
        const decision = evaluateProbeResult(effectiveVideo, probe, filterConfig)
        results.push({ video: effectiveVideo, coarse, probe, decision })

        if (syncDesc && video.fid && rawDesc !== null) {
          try {
            const is10bit = /10le|10be|p010/i.test(probe.pixFmt ?? '')
            const codec = probe.videoCodec ? `${probe.videoCodec}${is10bit ? '10' : ''}` : undefined
            const shortSide = Math.min(probe.width || 0, probe.height || 0)
            const res = shortSide > 0 ? `${shortSide}p` : undefined
            const encoded = encodeVideoMetaIntoDesc(rawDesc, {
              codec,
              res,
              br: decision.effectiveMbps ?? undefined,
            })
            if (!encoded.truncated && encoded.desc !== rawDesc)
              await client.setFileDesc(video.fid, encoded.desc)
          }
          catch (descError) {
            if (!values.json)
              process.stderr.write(`   ⚠️ 回写备注失败：${descError instanceof Error ? descError.message : String(descError)}\n`)
          }
        }
      }
      catch (error) {
        results.push({
          video,
          coarse,
          probe: null,
          decision: null,
          error: error instanceof Error ? error.message : String(error),
        })
      }

      if (i < targetCandidates.length - 1 && throttleMs > 0)
        await sleep(throttleMs)
    }
  }

  if (values.out) {
    const outPath = path.resolve(values.out)
    const tasks = results
      .filter(r => (coarseOnly ? r.coarse.status === 'candidate' : r.decision?.decision === 'encode'))
      .map(r => ({
        fid: r.video.fid,
        pickCode: r.video.pickCode,
        cid: r.video.cid,
        name: r.video.name,
        size: r.video.size,
        duration: r.video.duration,
        vdi: r.video.vdi,
        starred: r.video.starred,
        labels: r.video.labels,
        ...(r.video.markers ? { markers: r.video.markers } : {}),
        ...(r.probe ? { probe: r.probe } : {}),
        ...(r.decision ? { decision: r.decision } : {}),
      }))

    fs.mkdirSync(path.dirname(outPath), { recursive: true })
    fs.writeFileSync(
      outPath,
      `${JSON.stringify({
        version: 1,
        preset: presetName,
        createdAt: new Date().toISOString(),
        tasks,
      }, null, 2)}\n`,
      'utf8',
    )
    if (!values.json)
      console.log(`\n💾 已导出 ${tasks.length} 条压制任务至 ${outPath}`)
  }

  if (values.json) {
    console.log(JSON.stringify({
      total: videos.length,
      coarseOnly,
      coarseStats,
      probedCount: results.length,
      results: results.map(({ video: { _prefetchedUrl, ...rest }, ...others }) => ({
        video: rest,
        ...others,
      })),
    }, null, 2))
    return
  }

  printHumanSummary({
    total: videos.length,
    coarseOnly,
    coarseStats,
    results,
  })
}

main().catch((error) => {
  console.error(`❌ 执行失败: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
