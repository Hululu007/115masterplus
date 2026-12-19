import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { migrateCloudMetadata } from '../src/cloudMetadataMigration.mjs'
import {
  decodeFolderCompressPolicyFromDesc,
  decodeVideoMetaFromDesc,
  encodeVideoMetaIntoDesc,
  stripVideoMetaBlock,
} from '../src/videoDescMeta.mjs'

const MARKERS = '[115M:MARKERS:v1]\n12.5|开场\n[/115M]'

describe('videoDescMeta - [115M:VIDEO:v1] 备注协议', () => {
  it('无损写入：保留用户手写备注与打点块', () => {
    const original = `精校中字版\n\n${MARKERS}`
    const { desc, truncated, meta } = encodeVideoMetaIntoDesc(original, { codec: 'hevc10', res: '1080p', br: 3.812 })
    assert.equal(truncated, false)
    assert.ok(desc.startsWith('精校中字版'))
    assert.ok(desc.includes(MARKERS))
    assert.equal(meta.br, 3.81)
    const decoded = decodeVideoMetaFromDesc(desc)
    assert.equal(decoded.codec, 'hevc10')
    assert.equal(decoded.res, '1080p')
    assert.equal(decoded.br, 3.81)
  })

  it('增量合并：保留已有评分/铁保字段，并可清除字段', () => {
    const first = encodeVideoMetaIntoDesc('', { rate: 5, keep: true }).desc
    const second = encodeVideoMetaIntoDesc(first, { enc: 'L1', vmaf: 96.44 }).desc
    const decoded = decodeVideoMetaFromDesc(second)
    assert.equal(decoded.rate, 5)
    assert.equal(decoded.keep, true)
    assert.equal(decoded.enc, 'L1')
    assert.equal(decoded.vmaf, 96.44)
    assert.equal((second.match(/\[115M:VIDEO:v1\]/g) ?? []).length, 1)

    const cleared = encodeVideoMetaIntoDesc(second, { rate: null, keep: null, enc: null, vmaf: null }).desc
    assert.equal(decodeVideoMetaFromDesc(cleared), null)
    assert.equal(cleared, '')
  })

  it('超长时返回原文并标记 truncated', () => {
    const longNote = 'x'.repeat(1990)
    const res = encodeVideoMetaIntoDesc(longNote, { codec: 'hevc10' })
    assert.equal(res.truncated, true)
    assert.equal(res.desc, longNote)
  })

  it('stripVideoMetaBlock 仅剥离视频块', () => {
    const desc = `备注\n\n${MARKERS}\n\n[115M:VIDEO:v1]\nrate=3\n[/115M]`
    assert.equal(stripVideoMetaBlock(desc), `备注\n\n${MARKERS}`)
  })

  it('decodeFolderCompressPolicyFromDesc 解析目录压片策略', () => {
    assert.equal(decodeFolderCompressPolicyFromDesc('说明\n[115M:FOLDER:v1]\nmode=av\ncompress=skip\n[/115M]'), 'skip')
    assert.equal(decodeFolderCompressPolicyFromDesc('[115M:FOLDER:v1]\ncompress=L2\n[/115M]'), 'L2')
    assert.equal(decodeFolderCompressPolicyFromDesc('[115M:FOLDER:v1]\ncompress=bad\n[/115M]'), null)
    assert.equal(decodeFolderCompressPolicyFromDesc(''), null)
  })

  it('migrateCloudMetadata 迁移原片备注并合并压制履历', async () => {
    const calls = []
    const req = {
      async get(url) {
        calls.push({ method: 'GET', url })
        return {
          async json() {
            return { state: true, desc: `我的备注\n\n${MARKERS}` }
          },
        }
      },
      async post(url, opts) {
        calls.push({ method: 'POST', url, body: opts.body })
        return {
          async json() {
            return { state: true }
          },
        }
      },
    }
    const res = await migrateCloudMetadata({
      req,
      newFid: 'new-1',
      oldFid: 'old-1',
      compressionMeta: { enc: 'L1', vmaf: 96.4, origGB: 9.2 },
    })
    assert.equal(res.descMigrated, true)
    const post = calls.find(c => c.method === 'POST' && c.url === 'https://webapi.115.com/files/desc')
    assert.ok(post)
    const params = new URLSearchParams(post.body)
    assert.equal(params.get('file_id'), 'new-1')
    const desc = params.get('file_desc')
    assert.ok(desc.startsWith('我的备注'))
    assert.ok(desc.includes(MARKERS))
    assert.equal(decodeVideoMetaFromDesc(desc).enc, 'L1')
  })
})
