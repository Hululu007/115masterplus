import type { IndexedVideo, LibraryEntry, LibraryFileItem } from '../types'
import type { MarkerDoc } from '@/utils/markers/types'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/utils/logger', () => {
  const logger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    sub: () => logger,
  }
  return { appLogger: logger }
})
vi.mock('@/utils/request/gmRequest', () => ({
  GMRequest: class {},
}))
vi.mock('@/utils/cache/javCache', () => ({
  javCache: { get: vi.fn(), set: vi.fn() },
}))

const {
  analyzeDuplicateGroups,
  analyzeDuplicateGroupsAsync,
  applyDedupeKeepStrategy,
  dedupeEntryDisplayTags,
  hasUniformSha1,
  isSameFolderEpisodeGroup,
  isSuspectedMultiPartGroup,
  pruneDuplicateGroupsByFids,
  scoreEntryFilesForDedupe,
  scoreFileForKeep,
  selectSmartRedundantFids,
} = await import('../deduplicator')

function makeVideo(overrides: Partial<IndexedVideo> = {}): IndexedVideo {
  return {
    fid: 'f1',
    cid: 'c1',
    pickCode: 'pc1',
    name: 'video.mp4',
    avNumber: null,
    size: 1024 * 1024 * 1024,
    duration: 3600,
    mtime: 1_700_000_000,
    ...overrides,
  }
}

function makeEntry(mediaKey: string, videos: IndexedVideo[], title?: string): LibraryEntry {
  return {
    mediaKey,
    kind: 'jav',
    externalId: mediaKey.replace(/^jav:/, ''),
    meta: title
      ? {
          mediaKey,
          kind: 'jav',
          externalId: mediaKey.replace(/^jav:/, ''),
          title,
          directors: [],
          actors: [],
          genres: [],
          source: 'test',
          updatedAt: 0,
        }
      : null,
    files: videos.map(v => ({
      fid: v.fid,
      cid: v.cid,
      pickCode: v.pickCode,
      sha1: v.sha1,
      name: v.name,
      size: v.size,
      duration: v.duration,
      mtime: v.mtime,
      starred: v.starred,
      labels: v.labels,
    })),
    latestMtime: 0,
    markerCount: 0,
    totalSize: 0,
    maxDuration: 0,
    starred: false,
    driveLabels: [],
  }
}

describe('deduplicator', () => {
  describe('isSuspectedMultiPartGroup', () => {
    it('detects cd1/cd2, part1/part2, disc1/disc2', () => {
      expect(isSuspectedMultiPartGroup(['SSIS-001-cd1.mp4', 'SSIS-001-cd2.mp4'])).toBe(true)
      expect(isSuspectedMultiPartGroup(['movie.part1.mkv', 'movie.part2.mkv'])).toBe(true)
      expect(isSuspectedMultiPartGroup(['film_disc1.mp4', 'film_disc2.mp4'])).toBe(true)
    })

    it('detects -A/-B, 上集/下集, and (1)/(2) at stem end', () => {
      expect(isSuspectedMultiPartGroup(['ABP-123-A.mp4', 'ABP-123-B.mp4'])).toBe(true)
      expect(isSuspectedMultiPartGroup(['电影上集.mp4', '电影下集.mp4'])).toBe(true)
      expect(isSuspectedMultiPartGroup(['sample (1).mp4', 'sample (2).mp4'])).toBe(true)
    })

    it('returns false for single marker or non-multipart variants like -C subtitle', () => {
      expect(isSuspectedMultiPartGroup(['SSIS-001.mp4', 'SSIS-001-C.mp4'])).toBe(false)
      expect(isSuspectedMultiPartGroup(['SSIS-001-cd1.mp4', 'SSIS-001-cd1-copy.mp4'])).toBe(false)
      expect(isSuspectedMultiPartGroup(['SSIS-001-1080p.mp4', 'SSIS-001-720p.mp4'])).toBe(false)
    })
  })

  describe('isSameFolderEpisodeGroup', () => {
    it('将同目录下 -1/-2/3 或 A/B 命名识别为分集而非重复版本', () => {
      expect(isSameFolderEpisodeGroup([
        makeVideo({ fid: '1', cid: 'dir1', sha1: 's1', name: '-1.mp4' }),
        makeVideo({ fid: '2', cid: 'dir1', sha1: 's2', name: '-2.mp4' }),
        makeVideo({ fid: '3', cid: 'dir1', sha1: 's3', name: '3.mp4' }),
      ])).toBe(true)

      expect(isSameFolderEpisodeGroup([
        makeVideo({ fid: '1', cid: 'dir1', sha1: 's1', name: 'SSIS-001-1.mp4' }),
        makeVideo({ fid: '2', cid: 'dir1', sha1: 's2', name: 'SSIS-001-2.mp4' }),
      ])).toBe(true)

      expect(isSameFolderEpisodeGroup([
        makeVideo({ fid: '1', cid: 'dir1', sha1: 's1', name: 'A.mp4' }),
        makeVideo({ fid: '2', cid: 'dir1', sha1: 's2', name: 'B.mp4' }),
      ])).toBe(true)

      expect(isSameFolderEpisodeGroup([
        makeVideo({ fid: '1', cid: 'dir1', sha1: 's1', name: 'ABP-123-A.mp4' }),
        makeVideo({ fid: '2', cid: 'dir1', sha1: 's2', name: 'ABP-123-B.mp4' }),
      ])).toBe(true)

      expect(isSameFolderEpisodeGroup([
        makeVideo({ fid: '1', cid: 'dir1', sha1: 's1', name: 'ABP-123A.mp4' }),
        makeVideo({ fid: '2', cid: 'dir1', sha1: 's2', name: 'ABP-123B.mp4' }),
      ])).toBe(true)
    })

    it('不同目录、SHA1 完全相同、或版本后缀如 -C/1080p 不判定为同目录分集', () => {
      expect(isSameFolderEpisodeGroup([
        makeVideo({ fid: '1', cid: 'dir1', sha1: 's1', name: 'SSIS-001-1.mp4' }),
        makeVideo({ fid: '2', cid: 'dir2', sha1: 's2', name: 'SSIS-001-2.mp4' }),
      ])).toBe(false)

      expect(isSameFolderEpisodeGroup([
        makeVideo({ fid: '1', cid: 'dir1', sha1: 'same', name: '-1.mp4' }),
        makeVideo({ fid: '2', cid: 'dir1', sha1: 'same', name: '-2.mp4' }),
      ])).toBe(false)

      expect(isSameFolderEpisodeGroup([
        makeVideo({ fid: '1', cid: 'dir1', sha1: 's1', name: 'SSIS-001.mp4' }),
        makeVideo({ fid: '2', cid: 'dir1', sha1: 's2', name: 'SSIS-001-C.mp4' }),
      ])).toBe(false)

      expect(isSameFolderEpisodeGroup([
        makeVideo({ fid: '1', cid: 'dir1', sha1: 's1', name: 'SSIS-001-1080p.mp4' }),
        makeVideo({ fid: '2', cid: 'dir1', sha1: 's2', name: 'SSIS-001-720p.mp4' }),
      ])).toBe(false)
    })
  })

  describe('scoreFileForKeep', () => {
    it('prioritizes starred, markers, labels, subtitle, and larger size', () => {
      const starred = scoreFileForKeep(makeVideo({ starred: true, size: 500_000_000 }))
      const marked = scoreFileForKeep(makeVideo({ starred: false, size: 500_000_000 }), 3)
      const subbed = scoreFileForKeep(makeVideo({ name: 'SSIS-001-C.mp4', size: 2 * 1024 ** 3 }))
      const plain = scoreFileForKeep(makeVideo({ name: 'SSIS-001.mp4', size: 1024 ** 3 }))

      expect(starred.score).toBeGreaterThan(marked.score)
      expect(marked.score).toBeGreaterThan(subbed.score)
      expect(subbed.score).toBeGreaterThan(plain.score)
      expect(starred.reasons).toContain('已星标')
      expect(marked.reasons).toContain('有 3 个打点')
      expect(subbed.reasons).toContain('含中文字幕标记')
    })
  })

  describe('analyzeDuplicateGroups', () => {
    it('groups sha1 exact duplicates and skips identical avNumber group', () => {
      const v1 = makeVideo({ fid: 'f1', pickCode: 'pc1', sha1: 'ABC123', avNumber: 'SSIS-001', name: 'SSIS-001.mp4', size: 2 * 1024 ** 3 })
      const v2 = makeVideo({ fid: 'f2', pickCode: 'pc2', sha1: 'abc123', avNumber: 'SSIS-001', name: 'SSIS-001-copy.mp4', size: 2 * 1024 ** 3, starred: true })

      const groups = analyzeDuplicateGroups([v1, v2], [makeEntry('jav:SSIS001', [v1, v2], '作品1')])

      expect(groups).toHaveLength(1)
      expect(groups[0].kind).toBe('sha1')
      expect(groups[0].reclaimableSize).toBe(2 * 1024 ** 3)
      expect(groups[0].files[0].fid).toBe('f2')
      expect(groups[0].files[0].recommendedKeep).toBe(true)
      expect(groups[0].files[1].recommendedKeep).toBe(false)
    })

    it('emits avNumber group when it differs from sha1 group across folders and flags suspectedMultiPart', () => {
      const v1 = makeVideo({ fid: 'f1', cid: 'c1', pickCode: 'pc1', sha1: 's1', avNumber: 'ABP-100', name: 'ABP-100-cd1.mp4', size: 1024 ** 3 })
      const v2 = makeVideo({ fid: 'f2', cid: 'c2', pickCode: 'pc2', sha1: 's2', avNumber: 'ABP-100', name: 'ABP-100-cd2.mp4', size: 1.5 * 1024 ** 3 })

      const markerDocs: Record<string, MarkerDoc> = {
        pc1: {
          v: 1,
          pickCode: 'pc1',
          markers: [{ id: 'm1', time: 10, label: 'mark', createdAt: 1, updatedAt: 1 }],
          updatedAt: 1,
        },
      }

      const groups = analyzeDuplicateGroups([v1, v2], [makeEntry('jav:ABP100', [v1, v2])], markerDocs)

      expect(groups).toHaveLength(1)
      expect(groups[0].kind).toBe('avNumber')
      expect(groups[0].suspectedMultiPart).toBe(true)
      expect(groups[0].files[0].fid).toBe('f1')
      expect(groups[0].files[0].markerCount).toBe(1)
    })

    it('groups unnumbered videos by normalized stem or same (size >= 50MB && duration >= 60s) and sorts by reclaimableSize desc', () => {
      const a1 = makeVideo({ fid: 'a1', name: 'My Holiday (1080p).mp4', size: 600 * 1024 * 1024, duration: 300 })
      const a2 = makeVideo({ fid: 'a2', name: 'my_holiday.mkv', size: 400 * 1024 * 1024, duration: 300 })
      const b1 = makeVideo({ fid: 'b1', name: 'random_cam_01.mp4', size: 100 * 1024 * 1024, duration: 120 })
      const b2 = makeVideo({ fid: 'b2', name: 'renamed_clip.mp4', size: 100 * 1024 * 1024, duration: 120 })

      const groups = analyzeDuplicateGroups([a1, a2, b1, b2], [])

      expect(groups).toHaveLength(2)
      expect(groups[0].kind).toBe('similar')
      expect(groups[0].files.map(f => f.fid).sort()).toEqual(['a1', 'a2'])
      expect(groups[1].files.map(f => f.fid).sort()).toEqual(['b1', 'b2'])
      expect(groups[0].reclaimableSize).toBeGreaterThan(groups[1].reclaimableSize)
    })

    it('does not group similarly named videos across different parent folders with different sizes or generic numbered names', () => {
      const generic1 = makeVideo({ fid: 'g1', cid: 'dir1', name: 'Video 6.wmv', size: 432 * 1024 * 1024, duration: 313 })
      const generic2 = makeVideo({ fid: 'g2', cid: 'dir2', name: 'Video 6.wmv', size: 294 * 1024 * 1024, duration: 630 })
      const generic3 = makeVideo({ fid: 'g3', cid: 'dir3', name: 'video_ (6).mp4', size: 7 * 1024 * 1024, duration: 22 })
      const namedDiffDir1 = makeVideo({ fid: 'nd1', cid: 'dirA', name: 'My Holiday.mp4', size: 600 * 1024 * 1024, duration: 300 })
      const namedDiffDir2 = makeVideo({ fid: 'nd2', cid: 'dirB', name: 'My Holiday.mkv', size: 400 * 1024 * 1024, duration: 300 })
      const sameSizeDiffDir1 = makeVideo({ fid: 'sd1', cid: 'dirC', name: 'Concert Cut.mp4', size: 500 * 1024 * 1024, duration: 1200 })
      const sameSizeDiffDir2 = makeVideo({ fid: 'sd2', cid: 'dirD', name: 'Concert Cut.mp4', size: 500 * 1024 * 1024, duration: 1200 })

      const groups = analyzeDuplicateGroups(
        [generic1, generic2, generic3, namedDiffDir1, namedDiffDir2, sameSizeDiffDir1, sameSizeDiffDir2],
        [],
      )

      expect(groups).toHaveLength(1)
      expect(groups[0].files.map(f => f.fid).sort()).toEqual(['sd1', 'sd2'])
    })

    it('prioritizes LTX and LADA high-grade demosaiced editions in duplicate scoring', () => {
      const normal = makeVideo({ fid: 'n1', avNumber: 'IPX-811', name: 'IPX-811-UC.mp4', size: 3 * 1024 ** 3 })
      const lada = makeVideo({ fid: 'd1', avNumber: 'IPX-811', name: 'IPX-811_LADA.mp4', size: 3 * 1024 ** 3 })
      const ltx = makeVideo({ fid: 'l1', avNumber: 'IPX-811', name: 'IPX-811_LTX_restored.mp4', size: 3 * 1024 ** 3 })

      const groups = analyzeDuplicateGroups([normal, lada, ltx], [makeEntry('jav:IPX811', [normal, lada, ltx], 'IPX-811')])

      expect(groups).toHaveLength(1)
      expect(groups[0].files.map(f => f.fid)).toEqual(['l1', 'd1', 'n1'])
      expect(groups[0].files[0].keepReasons).toContain('LTX 高级去码')
      expect(groups[0].files[1].keepReasons).toContain('LADA 去码')
    })

    it('同目录下 -1/-2/3 或 A/B 命名的多集视频不检出为重复版本，SHA1 一致时仍检出', async () => {
      const ep1 = makeVideo({ fid: 'e1', cid: 'dir1', sha1: 's1', avNumber: 'SSIS-001', name: 'SSIS-001-1.mp4', size: 1024 ** 3 })
      const ep2 = makeVideo({ fid: 'e2', cid: 'dir1', sha1: 's2', avNumber: 'SSIS-001', name: 'SSIS-001-2.mp4', size: 1.1 * 1024 ** 3 })
      const ep3 = makeVideo({ fid: 'e3', cid: 'dir1', sha1: 's3', avNumber: null, name: '-1.mp4', size: 500 * 1024 ** 2, duration: 1200 })
      const ep4 = makeVideo({ fid: 'e4', cid: 'dir1', sha1: 's4', avNumber: null, name: '-2.mp4', size: 500 * 1024 ** 2, duration: 1200 })
      const ep5 = makeVideo({ fid: 'e5', cid: 'dir1', sha1: 's5', avNumber: null, name: '3.mp4', size: 500 * 1024 ** 2, duration: 1200 })
      const dup1 = makeVideo({ fid: 'd1', cid: 'dir2', sha1: 'dup_sha1', avNumber: null, name: 'A.mp4', size: 600 * 1024 ** 2, duration: 1000 })
      const dup2 = makeVideo({ fid: 'd2', cid: 'dir2', sha1: 'dup_sha1', avNumber: null, name: 'B.mp4', size: 600 * 1024 ** 2, duration: 1000 })

      const videos = [ep1, ep2, ep3, ep4, ep5, dup1, dup2]
      const entries = [makeEntry('jav:SSIS001', [ep1, ep2], 'SSIS-001')]

      const syncGroups = analyzeDuplicateGroups(videos, entries)
      const asyncGroups = await analyzeDuplicateGroupsAsync(videos, entries)

      expect(syncGroups).toHaveLength(1)
      expect(syncGroups[0].kind).toBe('sha1')
      expect(syncGroups[0].files.map(f => f.fid).sort()).toEqual(['d1', 'd2'])
      expect(asyncGroups).toEqual(syncGroups)
    })
  })

  describe('scoreEntryFilesForDedupe', () => {
    it('scores LibraryFileItem list and marks newest item in 1-8GB band as recommendedKeep', () => {
      const files: LibraryFileItem[] = [
        { fid: '1', cid: 'c1', pickCode: 'pc1', name: 'a.mp4', size: 1024 ** 3, duration: 100, mtime: 100 },
        { fid: '2', cid: 'c1', pickCode: 'pc2', name: 'a-C.mp4', size: 2 * 1024 ** 3, duration: 100, mtime: 200 },
      ]
      const result = scoreEntryFilesForDedupe(files, new Map([['pc1', 2]]))

      expect(result[0].file.fid).toBe('2')
      expect(result[0].recommendedKeep).toBe(true)
      expect(result[1].recommendedKeep).toBe(false)
      expect(result[1].keepScore).toBeGreaterThan(result[0].keepScore)
    })
  })

  describe('analyzeDuplicateGroupsAsync', () => {
    it('matches synchronous results across chunked slices and respects AbortSignal', async () => {
      const videos = [
        makeVideo({ fid: 'f1', pickCode: 'pc1', sha1: 'DUP1', avNumber: 'SSIS-001', name: 'SSIS-001.mp4', size: 2 * 1024 ** 3 }),
        makeVideo({ fid: 'f2', pickCode: 'pc2', sha1: 'dup1', avNumber: 'SSIS-001', name: 'SSIS-001-copy.mp4', size: 2 * 1024 ** 3 }),
        makeVideo({ fid: 'f3', pickCode: 'pc3', sha1: 's3', avNumber: 'ABP-100', name: 'ABP-100.mp4', size: 1024 ** 3 }),
        makeVideo({ fid: 'f4', pickCode: 'pc4', sha1: 's4', avNumber: 'ABP-100', name: 'ABP-100-C.mp4', size: 1.2 * 1024 ** 3 }),
      ]
      const entries = [
        makeEntry('jav:SSIS001', [videos[0], videos[1]], '作品1'),
        makeEntry('jav:ABP100', [videos[2], videos[3]], '作品2'),
      ]

      const sync = analyzeDuplicateGroups(videos, entries)
      const asyncRes = await analyzeDuplicateGroupsAsync(videos, entries, undefined, { chunkSize: 1 })
      expect(asyncRes).toEqual(sync)

      const controller = new AbortController()
      controller.abort()
      await expect(analyzeDuplicateGroupsAsync(videos, entries, undefined, { signal: controller.signal })).rejects.toThrow()
    })

    it('groups Blu-ray and standard editions as kind=edition and recommends keeping Blu-ray', async () => {
      const videos = [
        makeVideo({ fid: 'bd1', pickCode: 'pc-bd', sha1: 's-bd', avNumber: 'LAFBD-41', name: 'LAFBD-41.mp4', size: 4 * 1024 ** 3 }),
        makeVideo({ fid: 'dvd1', pickCode: 'pc-dvd', sha1: 's-dvd', avNumber: 'LAF-041', name: 'LAF-041.mp4', size: 2 * 1024 ** 3 }),
        makeVideo({ fid: 'std1', pickCode: 'pc-s1', sha1: 's1', avNumber: 'ABP-041', name: 'ABP-041.mp4', size: 2 * 1024 ** 3 }),
        makeVideo({ fid: 'std2', pickCode: 'pc-s2', sha1: 's2', avNumber: 'ABP-41', name: 'ABP-41.mp4', size: 1.5 * 1024 ** 3 }),
      ]
      const entries = [
        makeEntry('jav:LAFBD041', [videos[0]], '天使と悪魔（ブルーレイ版）'),
        makeEntry('jav:LAF041', [videos[1]], '天使と悪魔'),
        makeEntry('jav:ABP041', [videos[2], videos[3]], '同番号前导零'),
      ]

      const syncGroups = analyzeDuplicateGroups(videos, entries)
      const asyncGroups = await analyzeDuplicateGroupsAsync(videos, entries, undefined, { chunkSize: 1 })
      expect(asyncGroups).toEqual(syncGroups)

      const editionGroup = syncGroups.find(g => g.kind === 'edition')
      expect(editionGroup).toBeDefined()
      expect(editionGroup?.files.map(f => f.fid)).toEqual(['bd1', 'dvd1'])
      expect(editionGroup?.files[0]?.recommendedKeep).toBe(true)
      expect(editionGroup?.files[0]?.keepReasons).toContain('蓝光版')
      expect(editionGroup?.files[1]?.recommendedKeep).toBe(false)

      const avGroup = syncGroups.find(g => g.kind === 'avNumber')
      expect(avGroup?.files.map(f => f.fid)).toEqual(['std1', 'std2'])
    })

    it('excludes false-positive AV collision groups with 4+ distinct durations and titles', async () => {
      const videos = [
        makeVideo({ fid: 'm1', pickCode: 'p1', sha1: 's1', avNumber: 'DYTT-89', name: '[电影天堂www.dytt89.com]普罗米亚BD日语中字.mp4', size: 1.26 * 1024 ** 3, duration: 4200 }),
        makeVideo({ fid: 'm2', pickCode: 'p2', sha1: 's2', avNumber: 'DYTT-89', name: '[电影天堂www.dytt89.com]中国乒乓之绝地反击-2023_4K国语中字.mp4', size: 3.97 * 1024 ** 3, duration: 8257 }),
        makeVideo({ fid: 'm3', pickCode: 'p3', sha1: 's3', avNumber: 'DYTT-89', name: '[电影天堂www.dytt89.com]狗阵-2024_HD国语中字.mp4', size: 5.76 * 1024 ** 3, duration: 6665 }),
        makeVideo({ fid: 'm4', pickCode: 'p4', sha1: 's4', avNumber: 'DYTT-89', name: '[电影天堂www.dytt89.com]毗湿奴降临-2024_BD泰卢固语中字.mp4', size: 4.16 * 1024 ** 3, duration: 10558 }),
        makeVideo({ fid: 'r1', pickCode: 'pr1', sha1: 'sr1', avNumber: 'SSIS-001', name: 'SSIS-001.mp4', size: 2 * 1024 ** 3, duration: 7200 }),
        makeVideo({ fid: 'r2', pickCode: 'pr2', sha1: 'sr2', avNumber: 'SSIS-001', name: 'SSIS-001-C.mp4', size: 3 * 1024 ** 3, duration: 7210 }),
      ]
      const entries = [
        makeEntry('jav:DYTT089', videos.slice(0, 4), 'DYTT-89'),
        makeEntry('jav:SSIS001', videos.slice(4, 6), 'SSIS-001'),
      ]

      const syncGroups = analyzeDuplicateGroups(videos, entries)
      const asyncGroups = await analyzeDuplicateGroupsAsync(videos, entries, undefined, { chunkSize: 2 })
      expect(asyncGroups).toEqual(syncGroups)

      expect(syncGroups.some(g => g.key === 'jav:DYTT089')).toBe(false)
      expect(syncGroups.map(g => g.key)).toEqual(['jav:SSIS001'])
    })

    it('marks multi-episode files (S01E01/S01E02, 第01集/第02集) as suspectedMultiPart', () => {
      expect(isSuspectedMultiPartGroup(['Show.S01E01.1080p.mp4', 'Show.S01E02.1080p.mp4'])).toBe(true)
      expect(isSuspectedMultiPartGroup(['纪录片第01集.mp4', '纪录片第02集.mp4'])).toBe(true)
    })

    it('treats identical SHA1 files as duplicates rather than suspectedMultiPart even with multi-part names', () => {
      const v1 = makeVideo({ fid: 'f1', pickCode: 'pc1', sha1: 'SAMEHASH', avNumber: 'ABP-200', name: 'ABP-200-cd1.mp4', size: 2 * 1024 ** 3, starred: true })
      const v2 = makeVideo({ fid: 'f2', pickCode: 'pc2', sha1: 'samehash', avNumber: 'ABP-200', name: 'ABP-200-cd2.mp4', size: 2 * 1024 ** 3 })

      expect(hasUniformSha1([v1, v2])).toBe(true)
      expect(hasUniformSha1([v1, makeVideo({ fid: 'f3', sha1: 'other' })])).toBe(false)
      expect(hasUniformSha1([makeVideo({ fid: 'f1', sha1: '' }), makeVideo({ fid: 'f2', sha1: '' })])).toBe(false)

      const groups = analyzeDuplicateGroups([v1, v2], [makeEntry('jav:ABP200', [v1, v2])])
      expect(groups).toHaveLength(1)
      expect(groups[0].kind).toBe('sha1')
      expect(groups[0].suspectedMultiPart).toBe(false)

      const selected = selectSmartRedundantFids(groups)
      expect(Array.from(selected.fids)).toEqual(['f2'])
      expect(selected.skippedMultiPart).toBe(0)
    })

    it('smart-selects exact SHA1 duplicates inside mixed multi-part groups while skipping distinct parts', () => {
      const cd1Keep = makeVideo({ fid: 'c1a', pickCode: 'p1a', sha1: 'AAA', avNumber: 'SSIS-300', name: 'SSIS-300-cd1.mp4', size: 2 * 1024 ** 3, starred: true })
      const cd1Dup = makeVideo({ fid: 'c1b', pickCode: 'p1b', sha1: 'aaa', avNumber: 'SSIS-300', name: 'SSIS-300-cd1 (2).mp4', size: 2 * 1024 ** 3 })
      const cd2 = makeVideo({ fid: 'c2', pickCode: 'p2', sha1: 'BBB', avNumber: 'SSIS-300', name: 'SSIS-300-cd2.mp4', size: 2 * 1024 ** 3 })
      const realPart1 = makeVideo({ fid: 'r1', pickCode: 'pr1', sha1: 'CCC', avNumber: 'SSIS-301', name: 'SSIS-301-cd1.mp4', size: 2 * 1024 ** 3 })
      const realPart2 = makeVideo({ fid: 'r2', pickCode: 'pr2', sha1: 'DDD', avNumber: 'SSIS-301', name: 'SSIS-301-cd2.mp4', size: 2 * 1024 ** 3 })

      const groups = analyzeDuplicateGroups(
        [cd1Keep, cd1Dup, cd2, realPart1, realPart2],
        [
          makeEntry('jav:SSIS300', [cd1Keep, cd1Dup, cd2]),
          makeEntry('jav:SSIS301', [realPart1, realPart2]),
        ],
      )

      const avGroups = groups.filter(g => g.kind === 'avNumber')
      const selected = selectSmartRedundantFids(avGroups)
      expect(Array.from(selected.fids)).toEqual(['c1b'])
      expect(selected.skippedMultiPart).toBe(1)
    })

    it('不将连续剧不同分集误判为同番号多版本或疑似分段视频，仅在同剧同季同集时检出重复', async () => {
      const sh1 = makeVideo({
        fid: 'sh1',
        pickCode: 'psh1',
        sha1: 'SHA_SH1',
        avNumber: 'US-04',
        name: '无耻家庭.shameless.us.s04e01.中英字幕.hr-hdtv.ac3.1024x576.x264.mkv',
        size: 649 * 1024 ** 2,
        duration: 3437,
      })
      const sh2 = makeVideo({
        fid: 'sh2',
        pickCode: 'psh2',
        sha1: 'SHA_SH2',
        avNumber: 'US-04',
        name: '无耻家庭.shameless.us.s04e04.中英字幕.hr-hdtv.ac3.1024x576.x264.mkv',
        size: 643 * 1024 ** 2,
        duration: 3406,
      })
      const bb1 = makeVideo({
        fid: 'bb1',
        pickCode: 'pbb1',
        sha1: 'SHA_BB1',
        avNumber: 'EP-02',
        name: '绝命毒师.第二季.2009.EP02.BD1080P.X264.AAC.English.CHS-ENG.BDYS.mp4',
        size: 4.91 * 1024 ** 3,
        duration: 2877,
      })
      const bb2 = makeVideo({
        fid: 'bb2',
        pickCode: 'pbb2',
        sha1: 'SHA_BB2',
        avNumber: 'EP-02',
        name: '绝命毒师.第一季.2008.EP02.BD1080P.X264.AAC.English.CHS-ENG.BDYS.mp4',
        size: 4.23 * 1024 ** 3,
        duration: 2844,
      })

      const distinctGroups = analyzeDuplicateGroups([sh1, sh2, bb1, bb2], [
        makeEntry('collection:series:无耻家庭', [sh1, sh2]),
        makeEntry('collection:series:绝命毒师', [bb1, bb2]),
      ])
      expect(distinctGroups).toHaveLength(0)

      /** 若两份文件确实是同一季同一集（不同编码/体积），应只检出这一集为重复，不标为 avNumber 也不标为疑似分段 */
      const bb1Dup = makeVideo({
        fid: 'bb1_dup',
        pickCode: 'pbb1_dup',
        sha1: 'SHA_BB1_DUP',
        name: '绝命毒师.第二季.2009.EP02.720P.mp4',
        size: 1.5 * 1024 ** 3,
        duration: 2877,
      })
      const syncDup = analyzeDuplicateGroups([bb1, bb1Dup, bb2], [])
      const asyncDup = await analyzeDuplicateGroupsAsync([bb1, bb1Dup, bb2], [], undefined, { chunkSize: 1 })
      expect(asyncDup).toEqual(syncDup)
      expect(syncDup).toHaveLength(1)
      expect(syncDup[0].kind).toBe('similar')
      expect(syncDup[0].suspectedMultiPart).toBe(false)
      expect(syncDup[0].files.map(f => f.fid)).toEqual(['bb1', 'bb1_dup'])
    })
  })

  describe('pruneDuplicateGroupsByFids', () => {
    it('keeps group with 2+ remaining files after deleting 1 from a 3-file group and recomputes stats', () => {
      const v1 = makeVideo({ fid: 'f1', pickCode: 'pc1', sha1: 's1', avNumber: 'SSIS-001', name: 'SSIS-001-C.mp4', size: 3 * 1024 ** 3 })
      const v2 = makeVideo({ fid: 'f2', pickCode: 'pc2', sha1: 's2', avNumber: 'SSIS-001', name: 'SSIS-001-1080p.mp4', size: 2 * 1024 ** 3 })
      const v3 = makeVideo({ fid: 'f3', pickCode: 'pc3', sha1: 's3', avNumber: 'SSIS-001', name: 'SSIS-001.mp4', size: 1 * 1024 ** 3 })
      const other1 = makeVideo({ fid: 'o1', pickCode: 'po1', sha1: 'so1', avNumber: 'ABP-001', name: 'ABP-001.mp4', size: 2 * 1024 ** 3 })
      const other2 = makeVideo({ fid: 'o2', pickCode: 'po2', sha1: 'so2', avNumber: 'ABP-001', name: 'ABP-001-copy.mp4', size: 1 * 1024 ** 3 })

      const groups = analyzeDuplicateGroups(
        [v1, v2, v3, other1, other2],
        [
          makeEntry('jav:SSIS001', [v1, v2, v3], 'SSIS-001'),
          makeEntry('jav:ABP001', [other1, other2], 'ABP-001'),
        ],
      )
      expect(groups).toHaveLength(2)

      /** 删除推荐保留项 f1 后，剩余 f2/f3 仍为重复组，且推荐保留项应切换为 f2 */
      const afterFirstDelete = pruneDuplicateGroupsByFids(groups, new Set(['f1']))
      expect(afterFirstDelete).toHaveLength(2)
      const ssisAfterFirst = afterFirstDelete.find(g => g.key === 'jav:SSIS001')
      expect(ssisAfterFirst).toBeDefined()
      expect(ssisAfterFirst?.files.map(f => f.fid)).toEqual(['f2', 'f3'])
      expect(ssisAfterFirst?.files[0]?.recommendedKeep).toBe(true)
      expect(ssisAfterFirst?.files[1]?.recommendedKeep).toBe(false)
      expect(ssisAfterFirst?.totalSize).toBe(3 * 1024 ** 3)
      expect(ssisAfterFirst?.reclaimableSize).toBe(1 * 1024 ** 3)

      /** 再删除 f3 仅剩 1 个文件时，该组才从列表移除，其他组不受影响 */
      const afterSecondDelete = pruneDuplicateGroupsByFids(afterFirstDelete, new Set(['f3']))
      expect(afterSecondDelete).toHaveLength(1)
      expect(afterSecondDelete[0].key).toBe('jav:ABP001')
    })

    it('recomputes suspectedMultiPart when remaining 2 files are no longer multi-part', () => {
      const p1 = makeVideo({ fid: 'p1', pickCode: 'pp1', sha1: 's1', avNumber: 'ABP-500', name: 'ABP-500-cd1.mp4', size: 2 * 1024 ** 3 })
      const p1Copy = makeVideo({ fid: 'p1b', pickCode: 'pp1b', sha1: 's2', avNumber: 'ABP-500', name: 'ABP-500.mp4', size: 1.5 * 1024 ** 3 })
      const p2 = makeVideo({ fid: 'p2', pickCode: 'pp2', sha1: 's3', avNumber: 'ABP-500', name: 'ABP-500-cd2.mp4', size: 1 * 1024 ** 3 })

      const groups = analyzeDuplicateGroups([p1, p1Copy, p2], [makeEntry('jav:ABP500', [p1, p1Copy, p2])])
      expect(groups[0].suspectedMultiPart).toBe(true)

      const afterDelete = pruneDuplicateGroupsByFids(groups, new Set(['p2']))
      expect(afterDelete).toHaveLength(1)
      expect(afterDelete[0].files.map(f => f.fid)).toEqual(['p1', 'p1b'])
      expect(afterDelete[0].suspectedMultiPart).toBe(false)
    })
  })

  describe('dedupeEntryDisplayTags', () => {
    it('hides drive labels and genres that duplicate the recognized uncensored badge', () => {
      const ltxResult = dedupeEntryDisplayTags({
        uncensoredKind: 'ltx',
        driveLabels: [
          { id: '1', name: 'ltx' },
          { id: '2', name: 'LTX' },
          { id: '3', name: '中字' },
        ],
        genres: ['LTX', '中字', '单体作品', '無碼', '无码'],
      })
      expect(ltxResult.driveLabels.map(l => l.name)).toEqual(['中字'])
      expect(ltxResult.genres).toEqual(['单体作品', '無碼'])

      const ladaResult = dedupeEntryDisplayTags({
        uncensoredKind: 'lada',
        driveLabels: [{ id: '1', name: 'LADA' }, { id: '2', name: '4K' }],
        genres: ['lada', '4k', '剧情'],
      })
      expect(ladaResult.driveLabels.map(l => l.name)).toEqual(['4K'])
      expect(ladaResult.genres).toEqual(['剧情'])

      const nativeResult = dedupeEntryDisplayTags({
        uncensoredKind: 'native',
        driveLabels: [{ id: '1', name: '無碼' }, { id: '2', name: '步兵' }],
        genres: ['无码', '高清'],
      })
      expect(nativeResult.driveLabels.map(l => l.name)).toEqual(['步兵'])
      expect(nativeResult.genres).toEqual(['高清'])

      const crackedResult = dedupeEntryDisplayTags({
        uncensoredKind: 'cracked',
        driveLabels: [{ id: '1', name: '破解版' }, { id: '2', name: '收藏' }],
        genres: ['破解', '单体作品'],
      })
      expect(crackedResult.driveLabels.map(l => l.name)).toEqual(['收藏'])
      expect(crackedResult.genres).toEqual(['单体作品'])
    })
  })

  describe('explicit ad junk SHA1 groups', () => {
    it('selects all files in SHA1 duplicate groups matching explicit ad keywords while keeping normal SHA1 groups safe', () => {
      const ad1 = makeVideo({
        fid: 'ad-1',
        pickCode: 'pc-ad-1',
        sha1: 'sha-ad',
        name: '三国志H版HH.22HY.CC.mp4',
        size: 1_700_000,
        duration: 9,
      })
      const ad2 = makeVideo({
        fid: 'ad-2',
        pickCode: 'pc-ad-2',
        sha1: 'sha-ad',
        name: '三国志H版HH.22HY.CC.mp4',
        size: 1_700_000,
        duration: 9,
      })
      const normal1 = makeVideo({
        fid: 'ok-1',
        pickCode: 'pc-ok-1',
        sha1: 'sha-ok',
        avNumber: 'SSIS-001',
        name: 'SSIS-001.mp4',
        size: 2_000_000_000,
      })
      const normal2 = makeVideo({
        fid: 'ok-2',
        pickCode: 'pc-ok-2',
        sha1: 'sha-ok',
        avNumber: 'SSIS-001',
        name: 'SSIS-001-copy.mp4',
        size: 2_000_000_000,
      })

      const groups = analyzeDuplicateGroups(
        [ad1, ad2, normal1, normal2],
        [
          makeEntry('file:ad-1', [ad1, ad2]),
          makeEntry('jav:SSIS001', [normal1, normal2], 'SSIS-001'),
        ],
      )

      const adGroup = groups.find(g => g.kind === 'sha1' && g.files.some(f => f.fid === 'ad-1'))
      const okGroup = groups.find(g => g.kind === 'sha1' && g.files.some(f => f.fid === 'ok-1'))

      expect(adGroup?.allAdJunk).toBe(true)
      expect(adGroup?.files.every(f => !f.recommendedKeep)).toBe(true)
      expect(adGroup?.reclaimableSize).toBe(adGroup?.totalSize)

      expect(okGroup?.allAdJunk).toBeUndefined()
      expect(okGroup?.files.some(f => f.recommendedKeep)).toBe(true)

      const selected = selectSmartRedundantFids(groups)
      expect(selected.adJunkGroupCount).toBe(1)
      expect(Array.from(selected.fids).sort()).toEqual(['ad-1', 'ad-2', 'ok-2'])
    })

    it('never marks starred or .iso SHA1 duplicate groups as allAdJunk', () => {
      const starredAd1 = makeVideo({ fid: 'st-1', sha1: 'sha-st', name: '澳门推广.mp4', starred: true })
      const starredAd2 = makeVideo({ fid: 'st-2', sha1: 'sha-st', name: '澳门推广.mp4' })
      const isoAd1 = makeVideo({ fid: 'iso-1', sha1: 'sha-iso', name: '葡京赌场.iso', size: 600_000_000, duration: 1200 })
      const isoAd2 = makeVideo({ fid: 'iso-2', sha1: 'sha-iso', name: '葡京赌场.iso', size: 600_000_000, duration: 1200 })

      const groups = analyzeDuplicateGroups(
        [starredAd1, starredAd2, isoAd1, isoAd2],
        [
          makeEntry('file:st-1', [starredAd1, starredAd2]),
          makeEntry('file:iso-1', [isoAd1, isoAd2]),
        ],
      )

      expect(groups.every(g => !g.allAdJunk)).toBe(true)
      expect(groups.every(g => g.files.some(f => f.recommendedKeep))).toBe(true)

      const selected = selectSmartRedundantFids(groups)
      expect(selected.adJunkGroupCount).toBe(0)
      expect(selected.fids.size).toBe(2)
    })

    it('prioritizes 1-8GB size band then newest mtime above starred/LTX/4K/size', () => {
      const oldLtx = makeVideo({
        fid: 'old-ltx',
        name: 'SSIS-900-4K-LTX.mp4',
        avNumber: 'SSIS-900',
        size: 8_000_000_000,
        mtime: 1000,
      })
      const newestNormal = makeVideo({
        fid: 'new-normal',
        name: 'SSIS-900.mp4',
        avNumber: 'SSIS-900',
        size: 1_500_000_000,
        mtime: 9000,
      })
      const starredOld = makeVideo({
        fid: 'star-old',
        name: 'ABP-900.mp4',
        avNumber: 'ABP-900',
        starred: true,
        mtime: 500,
      })
      const unstarredNew = makeVideo({
        fid: 'unstar-new',
        name: 'ABP-900-new.mp4',
        avNumber: 'ABP-900',
        mtime: 8000,
      })
      const ad1 = makeVideo({ fid: 'ad-n1', sha1: 'sha-ad-new', name: '澳门新葡京推广.mp4', mtime: 1000 })
      const ad2 = makeVideo({ fid: 'ad-n2', sha1: 'sha-ad-new', name: '澳门新葡京推广.mp4', mtime: 9000 })

      const groups = analyzeDuplicateGroups(
        [oldLtx, newestNormal, starredOld, unstarredNew, ad1, ad2],
        [
          makeEntry('jav:SSIS900', [oldLtx, newestNormal]),
          makeEntry('jav:ABP900', [starredOld, unstarredNew]),
          makeEntry('file:ad-n1', [ad1, ad2]),
        ],
      )

      const updated = applyDedupeKeepStrategy(groups, { preferNewest: true })
      const ssisGroup = updated.find(g => g.mediaKey === 'jav:SSIS900')
      expect(ssisGroup?.files[0]?.fid).toBe('new-normal')
      expect(ssisGroup?.files[0]?.recommendedKeep).toBe(true)
      expect(ssisGroup?.files[0]?.keepReasons[0]).toBe('最新入库')

      const abpGroup = updated.find(g => g.mediaKey === 'jav:ABP900')
      expect(abpGroup?.files[0]?.fid).toBe('unstar-new')
      expect(abpGroup?.files[0]?.recommendedKeep).toBe(true)

      const selected = selectSmartRedundantFids(groups, { preferNewest: true })
      expect(Array.from(selected.fids).sort()).toEqual(['ad-n1', 'ad-n2', 'old-ltx', 'star-old'])

      const detailScored = scoreEntryFilesForDedupe(
        [
          { fid: 'old-ltx', cid: 'c1', pickCode: 'pc1', name: 'SSIS-900-LTX.mp4', size: 8_000_000_000, duration: 3600, mtime: 1000 },
          { fid: 'new-normal', cid: 'c1', pickCode: 'pc2', name: 'SSIS-900.mp4', size: 1_500_000_000, duration: 3600, mtime: 9000 },
        ],
        undefined,
        { preferNewest: true },
      )
      expect(detailScored[0]?.file.fid).toBe('new-normal')
      expect(detailScored[0]?.recommendedKeep).toBe(true)
      expect(detailScored[0]?.keepReasons[0]).toBe('最新入库')
    })

    it('skips avNumber duplicate group when all fids are confirmed as multi-part, and re-flags if a new fid appears', () => {
      const p1 = makeVideo({ fid: 'mp1', cid: 'c1', pickCode: 'pc1', sha1: 's1', avNumber: 'SSIS-777', name: 'SSIS-777-partA.mp4', size: 2_000_000_000 })
      const p2 = makeVideo({ fid: 'mp2', cid: 'c2', pickCode: 'pc2', sha1: 's2', avNumber: 'SSIS-777', name: 'SSIS-777-partB.mp4', size: 2_100_000_000 })
      const p3 = makeVideo({ fid: 'mp3', cid: 'c3', pickCode: 'pc3', sha1: 's3', avNumber: 'SSIS-777', name: 'SSIS-777-new.mp4', size: 2_200_000_000 })
      const manualMultiPartMap = { 'jav:SSIS777': ['mp1', 'mp2'] }

      const confirmedOnly = analyzeDuplicateGroups(
        [p1, p2],
        [makeEntry('jav:SSIS777', [p1, p2])],
        undefined,
        { manualMultiPartMap },
      )
      expect(confirmedOnly).toHaveLength(0)

      const withNewFile = analyzeDuplicateGroups(
        [p1, p2, p3],
        [makeEntry('jav:SSIS777', [p1, p2, p3])],
        undefined,
        { manualMultiPartMap },
      )
      expect(withNewFile).toHaveLength(1)
      expect(withNewFile[0]?.kind).toBe('avNumber')
      expect(withNewFile[0]?.files.map(f => f.fid).sort()).toEqual(['mp1', 'mp2', 'mp3'])
    })

    it('hides similar duplicate group when locked as multi-part via group id', () => {
      const s1 = makeVideo({ fid: 'sim-1', cid: 'c1', pickCode: 'pc1', sha1: 's1', name: 'home_clip_alpha.mp4', size: 200_000_000, duration: 600 })
      const s2 = makeVideo({ fid: 'sim-2', cid: 'c1', pickCode: 'pc2', sha1: 's2', name: 'home_clip_alpha.mkv', size: 210_000_000, duration: 600 })

      const before = analyzeDuplicateGroups([s1, s2], [])
      expect(before.some(g => g.kind === 'similar')).toBe(true)

      const similarGroup = before.find(g => g.kind === 'similar')!
      const after = analyzeDuplicateGroups(
        [s1, s2],
        [],
        undefined,
        { manualMultiPartMap: { [similarGroup.id]: ['sim-1', 'sim-2'] } },
      )
      expect(after).toHaveLength(0)
    })

    it('surfaces auto-detected same-folder episode group as suspected duplicate when in manualNotMultiPartKeys', () => {
      const e1 = makeVideo({ fid: 'ep-1', cid: 'folder-1', pickCode: 'pc1', sha1: 'e-s1', avNumber: 'SSIS-888', name: 'SSIS-888-EP01.mp4', size: 2_000_000_000, duration: 3600 })
      const e2 = makeVideo({ fid: 'ep-2', cid: 'folder-1', pickCode: 'pc2', sha1: 'e-s2', avNumber: 'SSIS-888', name: 'SSIS-888-EP02.mp4', size: 2_100_000_000, duration: 3600 })
      const entry = makeEntry('jav:SSIS888', [e1, e2], 'SSIS-888')

      const autoSkipped = analyzeDuplicateGroups([e1, e2], [entry])
      expect(autoSkipped).toHaveLength(0)

      const overridden = analyzeDuplicateGroups(
        [e1, e2],
        [entry],
        undefined,
        { manualNotMultiPartKeys: ['jav:SSIS888'] },
      )
      expect(overridden).toHaveLength(1)
      expect(overridden[0]?.suspectedMultiPart).toBe(false)
      expect(overridden[0]?.files.map(f => f.fid).sort()).toEqual(['ep-1', 'ep-2'])
    })
  })
})
