import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
  createEmptyLedger,
  getLedgerSummary,
  importBatchResults,
  mergeScannedVideos,
  resolveEncodingPlan,
  setProfileRule,
} from '../src/ledger.mjs'
import { loadPresetsConfig } from '../src/probeEngine.mjs'

const presets = loadPresetsConfig()

describe('ledger - 全盘增量账本', () => {
  it('使用 4090 tierOverrides 计算预计节省空间，并推进 lastSeenUtime 水位线', () => {
    const ledger = createEmptyLedger()
    const stats = mergeScannedVideos(ledger, [
      {
        fid: '101',
        pickCode: 'pc101',
        cid: '200',
        name: 'HighBitrate1080p.mp4',
        size: 4_000_000_000,
        duration: 2400,
        vdi: 4,
        utime: 1700000100,
      },
      {
        fid: '102',
        pickCode: 'pc102',
        cid: '200',
        name: 'AlreadyOk1080p.mp4',
        size: 1_200_000_000,
        duration: 2400,
        vdi: 4,
        utime: 1700000050,
      },
    ], { presets, presetName: 'hevc-nvenc-balanced', mode: 'full', totalRemoteCount: 2 })

    assert.equal(stats.addedPending, 1)
    assert.equal(stats.skipped, 1)
    assert.equal(ledger.lastSeenUtime, 1700000100)
    assert.equal(ledger.totalRemoteVideos, 2)
    assert.equal(ledger.entries['101'].status, 'pending')
    // 4090 1080p tierOverrides (CQ 26) = 3.4M (+0.25M audio = 3.65M): 3.65e6 * 2400 / 8 = 1,095,000,000
    assert.equal(ledger.entries['101'].estTargetBytes, 1_095_000_000)
    assert.equal(ledger.entries['101'].estSavedBytes, 2_905_000_000)
    assert.equal(ledger.entries['102'].status, 'skipped')
  })

  it('跳过 replacedNewFids 中的新片且不覆盖已有 replaced 状态', () => {
    const ledger = createEmptyLedger()
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ledger-test-'))
    const jsonlPath = path.join(tmpDir, 'results.jsonl')
    fs.writeFileSync(
      jsonlPath,
      `${JSON.stringify({
        fid: 'old-1',
        parentCid: 'c1',
        name: 'Movie.mp4',
        origMB: 3000,
        compMB: 1000,
        savedMB: 2000,
        tier: 'fhd1080p (1920x1080)',
        status: 'replaced',
        newFid: 'new-1',
      })}\n`,
      'utf8',
    )

    const imp = importBatchResults(ledger, jsonlPath)
    assert.equal(imp.replaced, 1)
    assert.equal(ledger.replacedNewFids['new-1'], 'old-1')

    const mergeStats = mergeScannedVideos(ledger, [
      {
        fid: 'new-1',
        pickCode: 'pcnew',
        cid: 'c1',
        name: 'Movie.mp4',
        size: 1_048_576_000,
        duration: 1800,
        vdi: 4,
        utime: 1700000200,
      },
      {
        fid: 'old-1',
        pickCode: 'pcold',
        cid: 'c1',
        name: 'Movie.mp4',
        size: 3_145_728_000,
        duration: 1800,
        vdi: 4,
        utime: 1700000010,
      },
    ], { presets, mode: 'incremental' })

    assert.equal(mergeStats.alreadyDone, 2)
    assert.equal(mergeStats.addedPending, 0)
    assert.equal(ledger.entries['old-1'].status, 'replaced')
    assert.equal(ledger.entries['new-1'], undefined)
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('按净省空间降序汇总待压候选并区分 <4.5GB 与 >=4.5GB', () => {
    const ledger = createEmptyLedger()
    mergeScannedVideos(ledger, [
      {
        fid: 'small',
        pickCode: 'pcs',
        cid: '1',
        name: 'Small1080.mp4',
        size: 3_000_000_000,
        duration: 1800,
        vdi: 4,
        utime: 10,
      },
      {
        fid: 'huge4k',
        pickCode: 'pcb',
        cid: '1',
        name: 'Huge4K.mp4',
        size: 35_000_000_000,
        duration: 12000,
        vdi: 5,
        utime: 20,
      },
    ], { presets, mode: 'full' })

    const allSummary = getLedgerSummary(ledger, { topN: 10, onlyUnder5GB: false })
    assert.equal(allSummary.counts.pending, 2)
    assert.equal(allSummary.counts.under5GBPending, 1)
    assert.equal(allSummary.counts.over5GBPending, 1)
    assert.equal(allSummary.topCandidates[0].fid, 'huge4k')

    const under5Summary = getLedgerSummary(ledger, { topN: 10, onlyUnder5GB: true })
    assert.equal(under5Summary.topCandidates.length, 1)
    assert.equal(under5Summary.topCandidates[0].fid, 'small')
  })

  it('解析一级/二级编码计划（含二级 4K 降采样 1080P 与 128k 音频）', () => {
    const nv4kCompact = resolveEncodingPlan(presets, {
      profile: 'compact',
      platform: 'nvidia-nvenc',
      tierKey: 'uhd4k',
      height: 2160,
    })
    assert.equal(nv4kCompact.presetName, 'hevc-nvenc-compact')
    assert.equal(nv4kCompact.rateControlMode, 'capped-cq')
    assert.equal(nv4kCompact.cq, 30)
    assert.equal(nv4kCompact.targetVideoMbps, 2.0)
    assert.equal(nv4kCompact.maxrateMbps, 3.8)
    assert.equal(nv4kCompact.scaleFilter, 'scale=-2:1080')
    assert.equal(nv4kCompact.audioCopyMaxBitrateKbps, 128)
    assert.equal(nv4kCompact.audioFallbackBitrate, '128k')

    const nv1080Balanced = resolveEncodingPlan(presets, {
      profile: 'balanced',
      platform: 'nvidia-nvenc',
      tierKey: 'fhd1080p',
      height: 1080,
    })
    assert.equal(nv1080Balanced.presetName, 'hevc-nvenc-balanced')
    assert.equal(nv1080Balanced.rateControlMode, 'capped-cq')
    assert.equal(nv1080Balanced.cq, 26)
    assert.equal(nv1080Balanced.targetVideoMbps, 3.4)
    assert.equal(nv1080Balanced.maxrateMbps, 6.3)

    const mac1080Balanced = resolveEncodingPlan(presets, {
      profile: 'balanced',
      platform: 'macos-videotoolbox',
      tierKey: 'fhd1080p',
      height: 1080,
    })
    assert.equal(mac1080Balanced.presetName, 'hevc-vt-balanced')
    assert.equal(mac1080Balanced.rateControlMode, 'constrained-vbr')
    assert.equal(mac1080Balanced.cq, null)
    assert.equal(mac1080Balanced.targetVideoMbps, 4.5)
    assert.equal(mac1080Balanced.scaleFilter, null)
    assert.equal(mac1080Balanced.audioCopyMaxBitrateKbps, 256)
  })

  it('目录设为二级 compact 后重算收益并自动保护星标、文字标签与打点影片为一级 balanced', () => {
    const ledger = createEmptyLedger()
    mergeScannedVideos(ledger, [
      {
        fid: 'f-normal',
        pickCode: 'pc1',
        cid: 'dir-1',
        name: 'Normal1080.mp4',
        size: 2_000_000_000,
        duration: 2400, // 6.67 Mbps -> balanced skipped (<= 7.5M), compact pending (2.2M)
        vdi: 4,
        utime: 100,
        starred: false,
      },
      {
        fid: 'f-starred',
        pickCode: 'pc2',
        cid: 'dir-1',
        name: 'Starred1080.mp4',
        size: 3_500_000_000,
        duration: 2400, // 11.67 Mbps -> balanced pending
        vdi: 4,
        utime: 101,
        starred: true,
      },
      {
        fid: 'f-labeled',
        pickCode: 'pc3',
        cid: 'dir-1',
        name: 'Labeled1080.mp4',
        size: 3_500_000_000,
        duration: 2400,
        vdi: 4,
        utime: 102,
        starred: false,
        labels: ['精品'],
      },
      {
        fid: 'f-marked',
        pickCode: 'pc4',
        cid: 'dir-1',
        name: 'Marked1080.mp4',
        size: 3_500_000_000,
        duration: 2400,
        vdi: 4,
        utime: 103,
        starred: false,
        hasMarkers: true,
      },
    ], { presets, mode: 'full' })

    assert.equal(ledger.entries['f-normal'].status, 'skipped')
    assert.equal(ledger.entries['f-starred'].status, 'pending')
    assert.equal(ledger.entries['f-starred'].effectiveProfile, 'balanced')
    assert.equal(ledger.entries['f-labeled'].effectiveProfile, 'balanced')
    assert.equal(ledger.entries['f-marked'].effectiveProfile, 'balanced')

    const res = setProfileRule(ledger, {
      cid: 'dir-1',
      profile: 'compact',
      presets,
      platform: 'nvidia-nvenc',
    })
    assert.equal(res.updatedCount, 4)
    assert.equal(res.newlyPending, 1)
    assert.equal(ledger.entries['f-normal'].status, 'pending')
    assert.equal(ledger.entries['f-normal'].effectiveProfile, 'compact')
    assert.equal(ledger.entries['f-starred'].effectiveProfile, 'balanced')
    assert.equal(ledger.entries['f-labeled'].effectiveProfile, 'balanced')
    assert.equal(ledger.entries['f-marked'].effectiveProfile, 'balanced')

    const summary = getLedgerSummary(ledger, { topN: 10 })
    assert.equal(summary.byProfile.balanced.pending, 3)
    assert.equal(summary.byProfile.compact.pending, 1)
  })
})
