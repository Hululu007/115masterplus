#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import { exportReplacedMigrations } from './cloudMetadataMigration.mjs'
import { createDrive115Client } from './drive115Client.mjs'
import {
  DEFAULT_LEDGER_PATH,
  getLedgerSummary,
  importBatchResults,
  loadLedger,
  mergeScannedVideos,
  saveLedger,
  setProfileRule,
  syncMarkersFromLibraryIndex,
} from './ledger.mjs'
import { loadPresetsConfig } from './probeEngine.mjs'

function printHelp() {
  console.log(`115 视频压缩增量账本 CLI

用法:
  pnpm --filter @115master/video-compressor ledger <子命令> [选项]

子命令:
  sync         同步 115 视频列表到账本（默认增量；首次或 --full 全盘扫描）
  import       导入批量压制产出的 JSONL 结果文件
  set-profile  为指定目录 (--cid) 或单文件 (--fid) 设置一级/二级压缩标准
  status             离线查看账本统计与 Top N 待压候选
  export-migrations  导出精简替换映射 JSON（供 115master 一键还原排序与本地数据）

选项:
  --full             强制全量扫描（仅 sync）
  --cid <id>         扫描目录 ID（sync 默认 "0" 全盘；set-profile 指定目标目录）
  --fid <id>         单文件 ID（仅 set-profile）
  --profile <name>   压缩级别: balanced（一级常规）| compact（二级高压缩，4K 降 1080P）
  --platform <name>  目标平台: nvidia-nvenc（默认）| macos-videotoolbox
  --preset <name>    预估体积使用的预设名（默认 hevc-nvenc-balanced）
  --ledger <path>    指定账本路径（默认 ~/Library/Caches/dev-builds/video-compressor/ledger.json）
  --results <path>   指定 JSONL 结果文件路径（仅 import）
  --top <n>          status 显示前 N 条高收益候选（默认 15）
  --under-5gb        仅展示成片预计 < 4.5 GB 的直传就绪候选
  --json             输出 JSON 格式
  -h, --help         显示帮助
`)
}

function formatGB(bytes) {
  return `${(Number(bytes || 0) / 1024 ** 3).toFixed(2)} GB`
}

function formatUtime(utime) {
  if (!utime)
    return '无'
  return `${new Date(utime * 1000).toLocaleString('zh-CN', { hour12: false })} (${utime})`
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      full: { type: 'boolean', default: false },
      cid: { type: 'string' },
      fid: { type: 'string' },
      profile: { type: 'string' },
      platform: { type: 'string', default: 'nvidia-nvenc' },
      preset: { type: 'string', default: 'hevc-nvenc-balanced' },
      ledger: { type: 'string', default: DEFAULT_LEDGER_PATH },
      results: { type: 'string' },
      out: { type: 'string' },
      top: { type: 'string', default: '15' },
      'under-5gb': { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  })

  const subcmd = positionals[0]
  if (values.help || !subcmd) {
    printHelp()
    return
  }

  const ledgerPath = values.ledger
  const ledger = loadLedger(ledgerPath)

  if (subcmd === 'import') {
    if (!values.results)
      throw new Error('import 子命令必须提供 --results <jsonlPath>')
    const stats = importBatchResults(ledger, values.results)
    saveLedger(ledgerPath, ledger)
    if (values.json)
      console.log(JSON.stringify({ ledgerPath, stats }, null, 2))
    else
      console.log(`✅ 已导入 ${stats.imported} 条记录（已替换 ${stats.replaced}，跳过 ${stats.skipped}，失败 ${stats.failed}）→ ${ledgerPath}`)
    return
  }

  if (subcmd === 'set-profile') {
    const presets = loadPresetsConfig()
    syncMarkersFromLibraryIndex(ledger)
    const stats = setProfileRule(ledger, {
      cid: values.cid,
      fid: values.fid,
      profile: values.profile,
      presets,
      platform: values.platform,
    })
    saveLedger(ledgerPath, ledger)
    if (values.json)
      console.log(JSON.stringify({ ledgerPath, profile: values.profile, stats }, null, 2))
    else
      console.log(`✅ 已设置规则 [${values.profile}]（重算 ${stats.updatedCount} 条，新增待压 ${stats.newlyPending}，转跳过 ${stats.newlySkipped}）→ ${ledgerPath}`)
    return
  }

  if (subcmd === 'sync') {
    const presets = loadPresetsConfig()
    const client = await createDrive115Client()
    const isFull = Boolean(values.full) || !ledger.lastSeenUtime
    const sinceUtime = isFull ? 0 : ledger.lastSeenUtime

    const startedAt = Date.now()
    const scan = await client.listVideosByTime({
      cid: values.cid ?? '0',
      sinceUtime,
      onPage: ({ page, fetched, total, stoppedEarly }) => {
        if (!values.json) {
          process.stderr.write(
            `\r[sync:${isFull ? 'full' : 'inc'}] 第 ${page} 页 | 已拉取 ${fetched}${total ? ` / ${total}` : ''} 部${stoppedEarly ? ' (命中水位线早停)' : ''}...`,
          )
        }
      },
    })
    if (!values.json)
      process.stderr.write('\n')

    const mergeStats = mergeScannedVideos(ledger, scan.videos, {
      presets,
      presetName: values.preset,
      mode: isFull ? 'full' : 'incremental',
      totalRemoteCount: scan.totalRemoteCount,
    })
    syncMarkersFromLibraryIndex(ledger)
    saveLedger(ledgerPath, ledger)
    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(2)

    if (values.json) {
      console.log(JSON.stringify({
        mode: isFull ? 'full' : 'incremental',
        elapsedSec: Number(elapsedSec),
        pagesFetched: scan.pagesFetched,
        stoppedEarly: scan.stoppedEarly,
        fetchedVideos: scan.videos.length,
        mergeStats,
        lastSeenUtime: ledger.lastSeenUtime,
      }, null, 2))
      return
    }

    console.log(
      `✅ ${isFull ? '全盘' : '增量'}同步完成（${elapsedSec}s，翻页 ${scan.pagesFetched} 次，拉取 ${scan.videos.length} 条${scan.stoppedEarly ? '，命中水位线早停' : ''}）`,
    )
    console.log(
      `   新增待压: ${mergeStats.addedPending} 部 | 已有更新: ${mergeStats.updatedPending} 部 | 达标跳过: ${mergeStats.skipped} 部 | 已处理保留: ${mergeStats.alreadyDone} 部`,
    )
    console.log(`   最新水位线: ${formatUtime(ledger.lastSeenUtime)}`)
    console.log(`   账本路径: ${ledgerPath}`)
    return
  }

  if (subcmd === 'status') {
    const topN = Math.max(1, Number(values.top) || 15)
    const summary = getLedgerSummary(ledger, {
      topN,
      onlyUnder5GB: Boolean(values['under-5gb']),
      profileFilter: values.profile || null,
    })

    if (values.json) {
      console.log(JSON.stringify(summary, null, 2))
      return
    }

    console.log(`📒 全盘视频压缩账本概览（${ledgerPath}）`)
    console.log(`   全盘视频总数: ${summary.totalRemoteVideos} | 账本已建档: ${summary.counts.totalTracked}`)
    console.log(`   上次全量同步: ${summary.lastFullSyncAt ?? '无'} | 上次增量同步: ${summary.lastIncrementalSyncAt ?? '无'}`)
    console.log(`   增量水位线: ${formatUtime(summary.lastSeenUtime)}`)
    console.log(
      `   状态统计: 待压 ${summary.counts.pending} 部（直传 <4.5GB: ${summary.counts.under5GBPending} 部 / 需分片 >=4.5GB: ${summary.counts.over5GBPending} 部）| 已替换 ${summary.counts.replaced} 部（已省 ${formatGB(summary.totalActualSavedBytes)}）| 达标跳过 ${summary.counts.skipped} 部 | 失败 ${summary.counts.failed} 部`,
    )
    console.log(
      `   分级统计: 一级均衡 ${summary.byProfile.balanced.pending} 部（可省 ${formatGB(summary.byProfile.balanced.estSavedBytes)}）| 二级高压缩 ${summary.byProfile.compact.pending} 部（可省 ${formatGB(summary.byProfile.compact.estSavedBytes)}）`,
    )
    console.log(
      `   待压总计: 原体积 ${formatGB(summary.totalPendingOrigBytes)} → 预计成片 ${formatGB(summary.totalPendingTargetBytes)} | 预计可净省 ${formatGB(summary.totalPendingSavedBytes)}`,
    )
    console.log('\n📊 待压候选分档位统计:')
    for (const [k, b] of Object.entries(summary.byTier)) {
      if (b.pending > 0) {
        console.log(`   - ${k.padEnd(9)} ${String(b.pending).padStart(5)} 部 | 原 ${formatGB(b.origBytes)} → 预计 ${formatGB(b.estTargetBytes)} | 可省 ${formatGB(b.estSavedBytes)}`)
      }
    }
    console.log(`\n🏆 预计净省空间 Top ${summary.topCandidates.length}:`)
    summary.topCandidates.forEach((c, idx) => {
      const estMbps = c.avgMbps ? `${c.avgMbps}M` : '?'
      const profTag = c.effectiveProfile === 'compact' ? '二级' : '一级'
      console.log(
        `   #${String(idx + 1).padStart(2)} [${profTag}/${c.tierKey}] 省 ${formatGB(c.estSavedBytes)} (${formatGB(c.size)} → ${formatGB(c.estTargetBytes)}, ${estMbps}) | ${c.name}`,
      )
    })
    return
  }

  if (subcmd === 'export-migrations') {
    const payload = exportReplacedMigrations(ledger)
    const outPath = values.out || path.join(path.dirname(ledgerPath), 'replaced-migrations.json')
    fs.mkdirSync(path.dirname(outPath), { recursive: true })
    fs.writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
    console.log(`✅ 已导出 ${payload.count} 条已替换记录到: ${outPath}`)
    return
  }

  throw new Error(`未知子命令: ${subcmd}`)
}

main().catch((err) => {
  console.error('❌', err?.message || err)
  process.exit(1)
})
