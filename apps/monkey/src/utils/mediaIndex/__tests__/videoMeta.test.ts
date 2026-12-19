// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { encodeUserNoteIntoDesc, extractUserNoteFromDesc } from '@/utils/markers/descCodec'
import { applyDedupeKeepStrategy, selectSmartRedundantFids } from '../duplicateScoring'
import { decodeFolderRuleFromDesc, encodeFolderRuleIntoDesc, resolveEffectiveFolderRule } from '../folderMeta'
import {
  decodeVideoMetaFromDesc,
  encodeVideoMetaIntoDesc,
  readStoredVideoMetaMap,
  sanitizeVideoMeta,
  stripVideoMetaBlock,
  syncVideoMetaFromRawDesc,
  VIDEO_META_STORAGE_KEY,
} from '../videoMeta'

const MARKERS = '[115M:MARKERS:v1]\n12.5|开场\n[/115M]'

describe('videoMeta [115M:VIDEO:v1]', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('sanitizeVideoMeta 校验并裁剪字段', () => {
    expect(sanitizeVideoMeta({ rot: 95, rate: 9, skipIntro: -1, br: 3.456, keep: true })).toEqual({ rot: 90, br: 3.46, keep: true })
    expect(sanitizeVideoMeta({ rot: 0 })).toBeNull()
  })

  it('无损写入并保留打点块与用户备注', () => {
    const original = `精校中字\n\n${MARKERS}`
    const { desc, truncated } = encodeVideoMetaIntoDesc(original, { rot: 90, rate: 4, keep: true })
    expect(truncated).toBe(false)
    expect(desc).toContain(MARKERS)
    expect(desc.startsWith('精校中字')).toBe(true)
    expect(decodeVideoMetaFromDesc(desc)).toMatchObject({ rot: 90, rate: 4, keep: true })
    expect(stripVideoMetaBlock(desc)).toBe(original)
    expect(extractUserNoteFromDesc(desc)).toBe('精校中字')
  })

  it('写用户备注时同时保留打点块与视频块', () => {
    const withVideo = encodeVideoMetaIntoDesc(MARKERS, { rate: 5 }).desc
    const { desc } = encodeUserNoteIntoDesc(withVideo, '新备注')
    expect(desc.startsWith('新备注')).toBe(true)
    expect(desc).toContain(MARKERS)
    expect(decodeVideoMetaFromDesc(desc)?.rate).toBe(5)
  })

  it('syncVideoMetaFromRawDesc 写入本地缓存（0 网络请求）', () => {
    const desc = encodeVideoMetaIntoDesc('', { skipIntro: 90 }).desc
    syncVideoMetaFromRawDesc('fid-1', desc)
    expect(readStoredVideoMetaMap()['fid-1']?.skipIntro).toBe(90)
    expect(localStorage.getItem(VIDEO_META_STORAGE_KEY)).toContain('fid-1')
  })
})

describe('folderMeta 扩展字段', () => {
  it('dedupe / rot / skipIntro / compress 编解码与继承', () => {
    const desc = encodeFolderRuleIntoDesc('原备注', { dedupe: 'protect', rot: 90, skipIntro: 60, compress: 'skip' })
    expect(desc.startsWith('原备注')).toBe(true)
    expect(decodeFolderRuleFromDesc(desc)).toMatchObject({ dedupe: 'protect', rot: 90, skipIntro: 60, compress: 'skip' })

    const lookup = (cid: string) => (cid === 'child' ? { ancestorCids: ['root', 'child'] } : undefined)
    const effective = resolveEffectiveFolderRule('child', {
      root: { dedupe: 'temp', rot: 90 },
      child: { dedupe: 'prefer' },
    }, lookup)
    expect(effective.rule).toMatchObject({ dedupe: 'prefer', rot: 90 })
  })
})

describe('去重铁保与目录区域策略', () => {
  const GB = 1024 ** 3
  function makeFile(fid: string, cid: string, size: number, mtime: number) {
    return {
      fid,
      cid,
      pickCode: `pc-${fid}`,
      name: `ABP-100-${fid}.mp4`,
      size,
      mtime,
      duration: 3600,
      starred: false,
      mediaKey: 'jav:ABP100',
      keepScore: 0,
      keepReasons: [],
      recommendedKeep: false,
      markerCount: 0,
    } as any
  }

  const groups = [{
    id: 'g1',
    kind: 'avNumber' as const,
    title: 'ABP-100',
    key: 'ABP100',
    files: [makeFile('best', 'normal', 4 * GB, 2000), makeFile('old', 'archive', 3 * GB, 1000)],
    totalSize: 7 * GB,
    reclaimableSize: 3 * GB,
    suspectedMultiPart: false,
  }]

  it('铁保 fid 优先推荐保留且永不被智能勾选', () => {
    const options = { protectedFids: new Set(['old']) }
    const applied = applyDedupeKeepStrategy(groups, options)
    expect(applied[0].files[0].fid).toBe('old')
    expect(applied[0].files[0].keepReasons).toContain('去重铁保')
    const { fids } = selectSmartRedundantFids(groups, options)
    expect(fids.has('old')).toBe(false)
    expect(fids.has('best')).toBe(true)
  })

  it('目录保护区文件即使非推荐也不被勾选；临时区排在最后', () => {
    const options = {
      folderDedupePolicyByCid: new Map([['normal', 'temp' as const], ['archive', 'protect' as const]]),
    }
    const applied = applyDedupeKeepStrategy(groups, options)
    expect(applied[0].files[0].fid).toBe('old')
    const { fids } = selectSmartRedundantFids(groups, options)
    expect(fids.has('old')).toBe(false)
  })
})
