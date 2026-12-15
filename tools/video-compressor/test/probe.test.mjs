import assert from 'node:assert/strict'
// eslint-disable-next-line test/no-import-node-test
import { describe, it } from 'node:test'
import {
  calcAvgMbps,
  evaluateCoarseFilter,
  evaluateProbeResult,
  loadPresetsConfig,
  resolveTierByHeight,
  resolveTierByVdi,
} from '../src/probeEngine.mjs'
import { parseFfprobeJson, parseFps } from '../src/remoteProbe.mjs'

const config = loadPresetsConfig()
const filterConfig = config.filter

describe('probeEngine - vdi 与清晰度映射', () => {
  it('正确映射 115 vdi 编码（1=sd, 2=hd720p, 3/4=1080p, 5/100=4k）', () => {
    assert.equal(resolveTierByVdi(1, filterConfig.tiers).key, 'sd')
    assert.equal(resolveTierByVdi(2, filterConfig.tiers).key, 'hd720p')
    assert.equal(resolveTierByVdi(3, filterConfig.tiers).key, 'fhd1080p')
    assert.equal(resolveTierByVdi(4, filterConfig.tiers).key, 'fhd1080p')
    assert.equal(resolveTierByVdi(5, filterConfig.tiers).key, 'uhd4k')
    assert.equal(resolveTierByVdi(100, filterConfig.tiers).key, 'uhd4k')
    assert.equal(resolveTierByVdi(undefined, filterConfig.tiers).key, 'fhd1080p')
  })

  it('按真实分辨率高度正确匹配档位', () => {
    assert.equal(resolveTierByHeight(480, filterConfig.tiers).key, 'sd')
    assert.equal(resolveTierByHeight(720, filterConfig.tiers).key, 'hd720p')
    assert.equal(resolveTierByHeight(1080, filterConfig.tiers).key, 'fhd1080p')
    assert.equal(resolveTierByHeight(2160, filterConfig.tiers).key, 'uhd4k')
  })
})

describe('probeEngine - 第一层粗筛', () => {
  it('短片（< 300s）直接跳过', () => {
    const res = evaluateCoarseFilter({
      name: 'clip.mp4',
      size: 500_000_000,
      duration: 120,
      vdi: 4,
    }, filterConfig)
    assert.equal(res.status, 'skip')
    assert.equal(res.reason, 'duration_too_short')
  })

  it('高码率 1080p 视频进入候选', () => {
    /** 10 GB, 1 小时 (3600s) -> ~22.2 Mbps > 7.5 Mbps */
    const res = evaluateCoarseFilter({
      name: 'movie.mkv',
      size: 10_000_000_000,
      duration: 3600,
      vdi: 4,
    }, filterConfig)
    assert.equal(res.status, 'candidate')
    assert.equal(res.reason, 'coarse_bitrate_exceeded')
    assert.ok(calcAvgMbps(10_000_000_000, 3600) > 20)
  })

  it('正常码率 1080p 视频跳过', () => {
    /** 2 GB, 1 小时 (3600s) -> ~4.44 Mbps <= 7.5 Mbps */
    const res = evaluateCoarseFilter({
      name: 'movie.mp4',
      size: 2_000_000_000,
      duration: 3600,
      vdi: 4,
    }, filterConfig)
    assert.equal(res.status, 'skip')
    assert.equal(res.reason, 'coarse_bitrate_ok')
  })

  it('老容器扩展名即使码率不高也进入候选确认', () => {
    const res = evaluateCoarseFilter({
      name: 'old.mpg',
      size: 1_500_000_000,
      duration: 3600,
      vdi: 2,
    }, filterConfig)
    assert.equal(res.status, 'candidate')
    assert.equal(res.reason, 'legacy_container_candidate')
  })
})

describe('remoteProbe - ffprobe JSON 解析', () => {
  it('正确解析分数帧率', () => {
    assert.equal(parseFps('30000/1001'), 29.97)
    assert.equal(parseFps('24/1'), 24)
    assert.equal(parseFps('0/0'), null)
  })

  it('跳过 attached_pic 封面流并提取主视频与音频信息', () => {
    const parsed = parseFfprobeJson({
      streams: [
        {
          codec_type: 'video',
          codec_name: 'mjpeg',
          width: 600,
          height: 600,
          disposition: { attached_pic: 1 },
        },
        {
          codec_type: 'video',
          codec_name: 'hevc',
          codec_tag_string: 'hvc1',
          width: 3840,
          height: 2160,
          avg_frame_rate: '24000/1001',
          pix_fmt: 'yuv420p10le',
        },
        {
          codec_type: 'audio',
          codec_name: 'aac',
          channels: 2,
          bit_rate: '192000',
        },
      ],
      format: {
        format_name: 'mov,mp4,m4a,3gp,3g2,mj2',
        duration: '7200.4',
        bit_rate: '10500000',
      },
    })

    assert.equal(parsed.videoCodec, 'hevc')
    assert.equal(parsed.codecTag, 'hvc1')
    assert.equal(parsed.width, 3840)
    assert.equal(parsed.height, 2160)
    assert.equal(parsed.fps, 23.98)
    assert.equal(parsed.videoBitrateMbps, null)
    assert.equal(parsed.formatBitrateMbps, 10.5)
    assert.equal(parsed.durationSec, 7200)
    assert.equal(parsed.audioCodec, 'aac')
    assert.equal(parsed.audioBitrateKbps, 192)
  })
})

describe('probeEngine - 第二层精准决策', () => {
  const baseVideo = { name: 'demo.mkv', size: 12_000_000_000, duration: 3600, vdi: 4 }

  it('老编码（mpeg2video / vc1 等）强制压制', () => {
    const decision = evaluateProbeResult(baseVideo, {
      videoCodec: 'mpeg2video',
      width: 1920,
      height: 1080,
      videoBitrateMbps: 5.0,
      formatBitrateMbps: 5.5,
      durationSec: 3600,
    }, filterConfig)
    assert.equal(decision.decision, 'encode')
    assert.equal(decision.reason, 'always_encode_codec')
  })

  it('低码率 HEVC 自动跳过（1080p < 4.5 Mbps）', () => {
    const decision = evaluateProbeResult(baseVideo, {
      videoCodec: 'hevc',
      width: 1920,
      height: 1080,
      videoBitrateMbps: 3.8,
      formatBitrateMbps: 4.1,
      durationSec: 3600,
    }, filterConfig)
    assert.equal(decision.decision, 'skip')
    assert.equal(decision.reason, 'hevc_already_efficient')
  })

  it('高码率 H.264 建议压制（1080p > 7.5 Mbps）', () => {
    const decision = evaluateProbeResult(baseVideo, {
      videoCodec: 'h264',
      width: 1920,
      height: 1080,
      videoBitrateMbps: 14.2,
      formatBitrateMbps: 15.0,
      durationSec: 3600,
    }, filterConfig)
    assert.equal(decision.decision, 'encode')
    assert.equal(decision.reason, 'high_bitrate')
    assert.ok(decision.estimatedSavedBytes > 0)
  })

  it('超高码率 HEVC（4K > 18 Mbps）仍建议压制', () => {
    const decision = evaluateProbeResult(baseVideo, {
      videoCodec: 'hevc',
      width: 3840,
      height: 2160,
      videoBitrateMbps: 28.5,
      formatBitrateMbps: 30.0,
      durationSec: 3600,
    }, filterConfig)
    assert.equal(decision.decision, 'encode')
    assert.equal(decision.reason, 'high_bitrate')
  })

  it('正常码率 H.264 未超阈值时跳过', () => {
    const decision = evaluateProbeResult(baseVideo, {
      videoCodec: 'h264',
      width: 1920,
      height: 1080,
      videoBitrateMbps: 6.0,
      formatBitrateMbps: 6.4,
      durationSec: 3600,
    }, filterConfig)
    assert.equal(decision.decision, 'skip')
    assert.equal(decision.reason, 'bitrate_within_threshold')
  })
})
