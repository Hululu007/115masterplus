import type { JunkScannerDriveApi } from '../junkScanner'
import type { IndexedVideo } from '../types'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/utils/drive115Instance', () => ({
  drive115: {
    file: {
      getFilesWithFallback: vi.fn(),
      searchFiles: vi.fn(),
    },
  },
}))

const {
  AD_IMAGE_SEARCH_KEYWORDS,
  clampAdMaxDurationSec,
  clampAdMaxSizeMB,
  detectAdVideos,
  isAdImageFile,
  isAdLibraryEntry,
  isAdVideo,
  isArchiveFile,
  JUNK_EXTENSION_GROUPS,
  normalizeAdMatchMode,
  scanDriveEmptyFolders,
  scanDriveFolders,
  scanDriveJunkFiles,
} = await import('../junkScanner')

function makeVideo(overrides: Partial<IndexedVideo> = {}): IndexedVideo {
  return {
    fid: 'f1',
    cid: 'c1',
    pickCode: 'pc1',
    name: 'video.mp4',
    avNumber: null,
    size: 10 * 1024 * 1024,
    duration: 30,
    mtime: 1_700_000_000,
    ...overrides,
  }
}

describe('junkScanner', () => {
  it('exposes expected JUNK_EXTENSION_GROUPS', () => {
    expect(JUNK_EXTENSION_GROUPS.web).toEqual(['html', 'htm', 'mht', 'mhtml', 'url', 'lnk'])
    expect(JUNK_EXTENSION_GROUPS.textMagnet).toEqual(['txt', 'magnet', 'torrent', 'chm'])
    expect(JUNK_EXTENSION_GROUPS.executable).toEqual(['apk', 'exe', 'bat', 'cmd'])
  })

  describe('detectAdVideos', () => {
    it('detects short small videos and ad keyword videos while excluding starred by default', () => {
      const videos = [
        makeVideo({ fid: 'ad1', name: 'intro.mp4', duration: 25, size: 12 * 1024 * 1024 }),
        makeVideo({ fid: 'ad2', name: '澳门葡京最新地址.mp4', duration: 90, size: 20 * 1024 * 1024 }),
        makeVideo({ fid: 'starred', name: 'short.mp4', duration: 20, size: 5 * 1024 * 1024, starred: true }),
        makeVideo({ fid: 'normal', name: 'feature.mp4', duration: 3600, size: 2 * 1024 ** 3 }),
      ]

      const detected = detectAdVideos(videos)

      expect(detected.map(item => item.fid)).toEqual(['ad1', 'ad2'])
      expect(detected.every(item => item.category === 'adVideo' && item.isVideo)).toBe(true)

      const includingStarred = detectAdVideos(videos, { excludeStarred: false })
      expect(includingStarred.map(item => item.fid)).toEqual(['ad1', 'ad2', 'starred'])
    })

    it('supports single-video and library-entry ad predicates with mixed-file safety', () => {
      const adFile = makeVideo({ fid: 'ad', name: 'trailer.mp4', duration: 75, size: 15 * 1024 * 1024 })
      const realFile = makeVideo({ fid: 'real', name: 'SSIS-001.mp4', duration: 7200, size: 4 * 1024 ** 3 })
      const starredAd = makeVideo({ fid: 'star', name: 'promo.mp4', duration: 20, size: 5 * 1024 * 1024, starred: true })

      expect(isAdVideo(adFile, { maxDurationSec: 60, maxSizeMB: 50 })).toBe(false)
      expect(isAdVideo(adFile, { maxDurationSec: 90, maxSizeMB: 50 })).toBe(true)
      expect(isAdVideo(starredAd, { maxDurationSec: 90, maxSizeMB: 50, excludeStarred: true })).toBe(false)

      expect(isAdLibraryEntry({ files: [adFile] }, { maxDurationSec: 90, maxSizeMB: 50 })).toBe(true)
      expect(isAdLibraryEntry({ files: [adFile, realFile] }, { maxDurationSec: 90, maxSizeMB: 50 })).toBe(false)
      expect(isAdLibraryEntry({ files: [adFile, starredAd] }, { maxDurationSec: 90, maxSizeMB: 50 })).toBe(false)
      expect(isAdLibraryEntry({ files: [] }, { maxDurationSec: 90, maxSizeMB: 50 })).toBe(false)
    })

    it('supports AND vs OR matchMode and normalizes invalid matchMode values', () => {
      expect(normalizeAdMatchMode('or')).toBe('or')
      expect(normalizeAdMatchMode('and')).toBe('and')
      expect(normalizeAdMatchMode('invalid')).toBe('and')
      expect(normalizeAdMatchMode(undefined, 'or')).toBe('or')

      const shortButLarge = makeVideo({ fid: 'sbl', duration: 40, size: 120 * 1024 * 1024 })
      const longButSmall = makeVideo({ fid: 'lbs', duration: 600, size: 10 * 1024 * 1024 })
      const unknownDurationSmall = makeVideo({ fid: 'uds', duration: 0, size: 10 * 1024 * 1024 })

      expect(isAdVideo(shortButLarge, { maxDurationSec: 90, maxSizeMB: 50, matchMode: 'and' })).toBe(false)
      expect(isAdVideo(longButSmall, { maxDurationSec: 90, maxSizeMB: 50, matchMode: 'and' })).toBe(false)
      expect(isAdVideo(unknownDurationSmall, { maxDurationSec: 90, maxSizeMB: 50, matchMode: 'and' })).toBe(false)

      expect(isAdVideo(shortButLarge, { maxDurationSec: 90, maxSizeMB: 50, matchMode: 'or' })).toBe(true)
      expect(isAdVideo(longButSmall, { maxDurationSec: 90, maxSizeMB: 50, matchMode: 'or' })).toBe(true)
      expect(isAdVideo(unknownDurationSmall, { maxDurationSec: 90, maxSizeMB: 50, matchMode: 'or' })).toBe(true)
    })

    it('excludes .iso disc images and >500MB large files even in OR mode', () => {
      const shortIso = makeVideo({ fid: 'iso1', name: 'MKD-S39.ISO', duration: 82, size: 400 * 1024 * 1024 })
      const adKeywordIso = makeVideo({ fid: 'iso2', name: '澳门推广.iso', duration: 10, size: 5 * 1024 * 1024 })
      const multiGbShortVideo = makeVideo({ fid: 'big1', name: 'HNDS-024.mp4', duration: 6, size: 2.72 * 1024 ** 3 })
      const underLimitShort = makeVideo({ fid: 'ok1', name: 'trailer.mp4', duration: 30, size: 450 * 1024 * 1024 })

      for (const mode of ['and', 'or'] as const) {
        expect(isAdVideo(shortIso, { maxDurationSec: 600, maxSizeMB: 10, matchMode: mode })).toBe(false)
        expect(isAdVideo(adKeywordIso, { maxDurationSec: 600, maxSizeMB: 10, matchMode: mode })).toBe(false)
        expect(isAdVideo(multiGbShortVideo, { maxDurationSec: 600, maxSizeMB: 10, matchMode: mode })).toBe(false)
      }

      expect(isAdVideo(underLimitShort, { maxDurationSec: 600, maxSizeMB: 10, matchMode: 'or' })).toBe(true)
    })

    it('detects 22hy.cc game ad videos and their keyword variants without domain', () => {
      const screenshotAds = [
        '18禁游戏22HY.CC热门推荐 斗罗H版 三国志H版 星空天使1.mp4',
        '三国志H版HH.22HY.CC.mp4',
        '精爆騎姫! 收录美人！帝王恩宠！1.22HY.CC.mp4',
      ]
      const domainStrippedAds = [
        '18禁游戏热门推荐.mp4',
        '斗罗H版.mp4',
        '三国志H版HH.mp4',
        '星空天使1.mp4',
        '精爆騎姫! 帝王恩宠.mp4',
        '收录美人特辑.mp4',
      ]

      for (const name of [...screenshotAds, ...domainStrippedAds]) {
        const video = makeVideo({
          fid: `kw-${name}`,
          name,
          duration: 3600,
          size: 200 * 1024 * 1024,
        })
        expect(isAdVideo(video, { maxDurationSec: 60, maxSizeMB: 50, matchMode: 'and' })).toBe(false)
        expect(isAdVideo(video, { maxDurationSec: 60, maxSizeMB: 250, matchMode: 'and' })).toBe(true)
      }

      const normalFeature = makeVideo({
        fid: 'normal-feature',
        name: '押しに弱くてイヤだと言えない受付嬢とエロ整体師 葵.mp4',
        duration: 3600,
        size: 2 * 1024 ** 3,
      })
      expect(isAdVideo(normalFeature, { maxDurationSec: 60, maxSizeMB: 50, matchMode: 'and' })).toBe(false)
    })

    it('excludes confirmed non-ad short video naming patterns while still catching explicit ad keywords', () => {
      const nonAdShortVideos = [
        makeVideo({ fid: 'vid1', name: 'VID_20240713_021421_921.mp4', duration: 11, size: 1.99 * 1024 * 1024 }),
        makeVideo({ fid: 'v75', name: 'V (75).mp4', duration: 22, size: 1.99 * 1024 * 1024 }),
        makeVideo({ fid: 'cc1', name: '2048.cc-1782407800276373504-2024-04-22 21-55-28.mp4', duration: 28, size: 1.99 * 1024 * 1024 }),
        makeVideo({ fid: 'cc2', name: '2048.cc-mp4_ (208).mp4', duration: 36, size: 1.98 * 1024 * 1024 }),
      ]

      for (const video of nonAdShortVideos) {
        for (const mode of ['and', 'or'] as const)
          expect(isAdVideo(video, { maxDurationSec: 90, maxSizeMB: 50, matchMode: mode })).toBe(false)
      }

      const adWithPrefix = makeVideo({
        fid: 'cc-ad',
        name: '2048.cc-澳门推广.mp4',
        duration: 20,
        size: 2 * 1024 * 1024,
      })
      expect(isAdVideo(adWithPrefix, { maxDurationSec: 90, maxSizeMB: 50, matchMode: 'and' })).toBe(true)
    })

    it('clamps ad duration and size thresholds while rejecting invalid inputs', () => {
      expect(clampAdMaxDurationSec(undefined)).toBe(90)
      expect(clampAdMaxDurationSec('')).toBe(90)
      expect(clampAdMaxDurationSec('   ')).toBe(90)
      expect(clampAdMaxDurationSec(Number.NaN)).toBe(90)
      expect(clampAdMaxDurationSec(3)).toBe(10)
      expect(clampAdMaxDurationSec(9999)).toBe(600)
      expect(clampAdMaxDurationSec(45.6)).toBe(46)

      expect(clampAdMaxSizeMB(null)).toBe(50)
      expect(clampAdMaxSizeMB('')).toBe(50)
      expect(clampAdMaxSizeMB(Number.POSITIVE_INFINITY)).toBe(50)
      expect(clampAdMaxSizeMB(0)).toBe(1)
      expect(clampAdMaxSizeMB(800)).toBe(500)
      expect(clampAdMaxSizeMB(120.4)).toBe(120)
    })

    it('detects Simplified & Traditional junk video keywords and ad domains within maxSizeMB while respecting size upper limit', () => {
      const junkNames = [
        '社區最新情報.mp4',
        '社区最新情报.mp4',
        '台湾uu美少女直播 20年信誉保证服务全球.mp4',
        '激情隨時看 suu26.com.mp4',
        'UU直播 20年信誉保证拥有海量美女等你来选 suu37.com.mp4',
        '台灣UU線上美女聊天 suu27.com.mp4',
        'UU直播 20年信誉保证 真诚邀请你体验真实的裸聊suu33.com.mp4',
        '台妹子線上現場直播各式花式表演.mp4',
        '妹妹在精彩表演 ——--哥哥快来大饱眼福uuf39.com.mp4',
        '妹妹直播,可以指挥表演 A57X.mp4',
        'N房间的精彩直播 只有你想不到的刺激 UUS75.COM.mp4',
        '美女直播.mp4',
        '澳门银河赌场-注册免费送36元 可提款-.mp4',
        '澳門銀河賭場-註冊免費送36元 可提款-.mp4',
        '22HY.CC成人色情遊戲.mp4',
        '22hy.cc成人色情游戏.mp4',
        '澳门威尼斯人注册免费送48元.mp4',
        '美女荷官竟然被....vip1196.mp4',
        '星空天使YY.22HY.CC.mp4',
        '猎艳传奇CC.22HY.CC.mp4',
        'GM.GM85.CC小舞归来 斗罗大陆成人版1.mp4',
        'GM.GM85.CC小舞歸來 鬥羅大陸成人版1.mp4',
      ]

      const strictOptions = { maxDurationSec: 10, maxSizeMB: 50, matchMode: 'and' as const }
      const candidates = junkNames.map((name, idx) =>
        makeVideo({
          fid: `junk-${idx}`,
          name,
          duration: 3600,
          size: 30 * 1024 * 1024,
        }),
      )
      const oversizedKeywordVideo = makeVideo({
        fid: 'kw-oversized-80',
        name: '社區最新情報.mp4',
        duration: 3600,
        size: 80 * 1024 * 1024,
      })
      const hugeKeywordVideo = makeVideo({
        fid: 'kw-oversized-800',
        name: '社區最新情報.mp4',
        duration: 3600,
        size: 800 * 1024 * 1024,
      })
      const normalVideo = makeVideo({
        fid: 'normal-1',
        name: 'SSIS-001.mp4',
        duration: 3600,
        size: 800 * 1024 * 1024,
      })
      const starredJunk = makeVideo({
        fid: 'starred-junk',
        name: '社區最新情報.mp4',
        duration: 3600,
        size: 30 * 1024 * 1024,
        starred: true,
      })
      const isoJunk = makeVideo({
        fid: 'iso-junk',
        name: '澳門銀河賭場.iso',
        duration: 10,
        size: 5 * 1024 * 1024,
      })

      for (const candidate of candidates) {
        expect(isAdVideo(candidate, strictOptions)).toBe(true)
      }
      expect(isAdVideo(oversizedKeywordVideo, strictOptions)).toBe(false)
      expect(isAdVideo(oversizedKeywordVideo, { ...strictOptions, maxSizeMB: 100 })).toBe(true)
      expect(isAdVideo(hugeKeywordVideo, { ...strictOptions, maxSizeMB: 500 })).toBe(false)
      expect(isAdVideo(normalVideo, strictOptions)).toBe(false)
      expect(isAdVideo(starredJunk, strictOptions)).toBe(false)
      expect(isAdVideo(isoJunk, strictOptions)).toBe(false)

      const detected = detectAdVideos(
        [...candidates, oversizedKeywordVideo, hugeKeywordVideo, normalVideo, starredJunk, isoJunk],
        strictOptions,
      )
      expect(detected).toHaveLength(junkNames.length)
      expect(detected.every(item => item.reason === '文件名含推广/广告关键词')).toBe(true)
    })
  })

  describe('scanDriveJunkFiles', () => {
    it('scans suffixes and optional magnet search, deduplicates by fid, and reports progress', async () => {
      const getFilesWithFallback = vi.fn().mockResolvedValue({ state: true, data: [] })

      const searchFiles = vi.fn().mockImplementation(async (params: { suffix?: string, search_value?: string }) => {
        if (params.search_value === 'magnet') {
          return {
            state: true,
            data: [
              { fc: 1, fid: 'j1', pid: 'c1', pc: 'pc1', n: 'promo.html', s: 1024, t: 100, tu: 200, ico: 'html', iv: 0, play_long: 0 },
              { fc: 1, fid: 'j3', pid: 'c3', pc: 'pc3', n: 'magnet_links.txt', s: 512, t: 100, tu: 400, ico: 'txt', iv: 0, play_long: 0 },
            ],
          }
        }
        if (params.suffix === 'html') {
          return {
            state: true,
            data: [
              { fc: '1', fid: 'j1', pid: 'c1', pc: 'pc1', n: 'promo.html', s: 1024, t: 100, tu: 200, ico: 'html', iv: 0, play_long: 0 },
              { fid: 'noise1', pid: 'c1', pc: 'pcn', n: 'html_guide.mp4', s: 1024, t: 100, tu: 200, ico: 'mp4', iv: 1, play_long: 60 },
              { fc: 0, cid: 'dir1', n: 'folder', pid: 'c1', s: 0, t: 100, tu: 100, ico: '', iv: 0, play_long: 0 },
            ],
          }
        }
        return {
          state: true,
          data: [
            { fc: 1, fid: 'j2', pid: 'c2', pc: 'pc2', n: 'setup.exe', s: 2048, t: 100, tu: 300, ico: 'exe', iv: 0, play_long: 0 },
          ],
        }
      })

      const driveApi = { getFilesWithFallback, searchFiles } as unknown as JunkScannerDriveApi
      const progressCalls: Array<{ scannedSuffixes: number, totalSuffixes: number, currentLabel: string, found: number }> = []

      const results = await scanDriveJunkFiles({
        rootCid: '0',
        suffixes: ['.html', 'exe'],
        includeMagnetSearch: true,
        pageDelayMs: 0,
        onProgress: p => progressCalls.push(p),
        driveApi,
      })

      expect(results.map(r => r.fid)).toEqual(['j1', 'j2', 'j3'])
      expect(searchFiles).toHaveBeenCalledWith(
        expect.objectContaining({
          suffix: 'html',
          search_value: '.html',
          fc: 2,
        }),
        undefined,
      )
      expect(results[0].category).toBe('web')
      expect(results[1].category).toBe('executable')
      expect(results[2].category).toBe('textMagnet')
      expect(progressCalls).toHaveLength(3)
      expect(progressCalls[2]).toEqual({
        scannedSuffixes: 3,
        totalSuffixes: 3,
        currentLabel: 'magnet 搜索',
        found: 3,
      })
    })

    it('falls back to getFilesWithFallback when searchFiles throws or returns empty and skips isolated suffix failures', async () => {
      const searchFiles = vi.fn().mockImplementation(async (params: { suffix?: string }) => {
        if (params.suffix === 'html')
          throw new Error('Unexpected token \'<\', "<!doctypeh"... is not valid JSON')
        throw new Error('search failed for exe')
      })

      const getFilesWithFallback = vi.fn().mockImplementation(async (params: { suffix?: string }) => {
        if (params.suffix === 'html') {
          return {
            state: true,
            data: [
              { fc: 1, fid: 'fallback1', pid: 'c1', pc: 'pc1', n: 'fallback.html', s: 512, t: 100, tu: 200, ico: 'html', iv: 0, play_long: 0 },
            ],
          }
        }
        throw new Error('temporary network error')
      })

      const driveApi = { getFilesWithFallback, searchFiles } as unknown as JunkScannerDriveApi
      const results = await scanDriveJunkFiles({
        rootCid: '0',
        suffixes: ['html', 'exe'],
        includeMagnetSearch: false,
        pageDelayMs: 0,
        driveApi,
      })

      expect(results.map(r => r.fid)).toEqual(['fallback1'])
      expect(getFilesWithFallback).toHaveBeenCalledWith(
        expect.objectContaining({
          suffix: 'html',
          o: 'user_ptime',
          asc: 0,
          custom_order: 1,
        }),
        undefined,
      )
    })

    it('aborts immediately when signal is already aborted', async () => {
      const controller = new AbortController()
      controller.abort(new DOMException('cancelled', 'AbortError'))

      const driveApi = {
        getFilesWithFallback: vi.fn(),
        searchFiles: vi.fn(),
      } as unknown as JunkScannerDriveApi

      await expect(scanDriveJunkFiles({
        suffixes: ['html'],
        signal: controller.signal,
        pageDelayMs: 0,
        driveApi,
      })).rejects.toThrow('cancelled')
    })

    it('streams page batches via onBatch so partial results survive mid-scan abort', async () => {
      const controller = new AbortController()
      const page1 = Array.from({ length: 200 }, (_, i) => ({
        fc: 1,
        fid: `h-${i}`,
        pid: 'c1',
        pc: `pc-${i}`,
        n: `promo-${i}.html`,
        s: 128,
        t: 100,
        tu: 200,
        ico: 'html',
        iv: 0,
        play_long: 0,
      }))

      const searchFiles = vi.fn().mockImplementation(async (params: { offset?: number }) => {
        if (params.offset === 0)
          return { state: true, data: page1 }
        controller.abort(new DOMException('user stopped', 'AbortError'))
        throw new DOMException('user stopped', 'AbortError')
      })

      const driveApi = {
        getFilesWithFallback: vi.fn(),
        searchFiles,
      } as unknown as JunkScannerDriveApi

      const streamed: string[] = []
      await expect(scanDriveJunkFiles({
        suffixes: ['html'],
        signal: controller.signal,
        pageDelayMs: 0,
        onBatch: added => streamed.push(...added.map(item => item.fid)),
        driveApi,
      })).rejects.toThrow('user stopped')

      expect(streamed).toHaveLength(200)
      expect(streamed[0]).toBe('h-0')
      expect(streamed[199]).toBe('h-199')
    })

    it('stops pagination when API repeats the same fids across pages', async () => {
      const repeatedPage = Array.from({ length: 200 }, (_, i) => ({
        fc: 1,
        fid: `dup-${i}`,
        pid: 'c1',
        pc: `pc-${i}`,
        n: `dup-${i}.txt`,
        s: 64,
        t: 100,
        tu: 200,
        ico: 'txt',
        iv: 0,
        play_long: 0,
      }))

      const searchFiles = vi.fn().mockResolvedValue({ state: true, data: repeatedPage })
      const driveApi = {
        getFilesWithFallback: vi.fn(),
        searchFiles,
      } as unknown as JunkScannerDriveApi

      const results = await scanDriveJunkFiles({
        suffixes: ['txt'],
        pageDelayMs: 0,
        driveApi,
      })

      expect(results).toHaveLength(200)
      expect(searchFiles).toHaveBeenCalledTimes(2)
    })
  })

  describe('scanDriveEmptyFolders', () => {
    it('detects empty nested folders while skipping protected, non-empty, root, and unreadable folders', async () => {
      const getFilesWithFallback = vi.fn().mockImplementation(async ({ cid }: { cid: string }) => {
        if (cid === '0') {
          return {
            state: true,
            count: 4,
            data: [
              { fc: 0, cid: 'dir-empty', n: '空文件夹A', tu: 100 },
              { fc: 0, cid: 'dir-protected', n: '云下载', tu: 101 },
              { fc: 0, cid: 'dir-nonempty', n: '作品目录', tu: 102 },
              { fc: 0, cid: 'dir-unreadable', n: '受限目录', tu: 103 },
            ],
          }
        }
        if (cid === 'dir-empty')
          return { state: true, count: 0, data: [] }
        if (cid === 'dir-protected')
          return { state: true, count: 0, data: [] }
        if (cid === 'dir-nonempty') {
          return {
            state: true,
            count: 2,
            data: [
              { fc: 1, fid: 'f1', cid: 'dir-nonempty', n: 'movie.mp4', s: 1024 },
              { fc: 0, cid: 'dir-sub-empty', n: '子空目录', tu: 200 },
            ],
          }
        }
        if (cid === 'dir-sub-empty')
          return { state: true, count: 0, data: [] }
        if (cid === 'dir-unreadable')
          return { state: false, data: [] }
        return { state: true, count: 0, data: [] }
      })

      const driveApi = {
        getFilesWithFallback,
        searchFiles: vi.fn().mockResolvedValue({ state: true, data: [] }),
      } as unknown as JunkScannerDriveApi

      const results = await scanDriveJunkFiles({
        suffixes: [],
        includeEmptyFolders: true,
        pageDelayMs: 0,
        driveApi,
      })

      expect(results).toEqual([
        {
          fid: 'dir-empty',
          cid: '0',
          name: '空文件夹A',
          size: 0,
          mtime: 100,
          suffix: '',
          category: 'emptyFolder',
          reason: '空文件夹（无任何文件或子目录）',
          isVideo: false,
          isFolder: true,
        },
        {
          fid: 'dir-sub-empty',
          cid: 'dir-nonempty',
          name: '子空目录',
          size: 0,
          mtime: 200,
          suffix: '',
          category: 'emptyFolder',
          reason: '空文件夹（无任何文件或子目录）',
          isVideo: false,
          isFolder: true,
        },
      ])

      const directResults = await scanDriveEmptyFolders({
        rootCids: ['dir-empty'],
        pageDelayMs: 0,
        driveApi,
      })
      expect(directResults).toEqual([])
    })
  })

  describe('adImage detection', () => {
    it('matches promo image examples and rejects normal images and videos', () => {
      expect(isAdImageFile('★★★爱姬远征-免费18禁手游-扫码安装.jpg')).toBe(true)
      expect(isAdImageFile('★★★欲神幻想-免费18禁手游-扫码安装.jpg')).toBe(true)
      expect(isAdImageFile('★★★櫻境物語-免费18禁手游-扫码安装.png')).toBe(true)
      expect(isAdImageFile('★★★天下布魔-免费18禁手游-扫码安装.PNG')).toBe(true)
      expect(isAdImageFile('★★★工口.R18-成人遊戲-免费18禁手游-扫码安装.png')).toBe(true)
      expect(isAdImageFile('★★★三国志侵略版-免费18禁手游-扫码安装.png')).toBe(true)
      expect(isAdImageFile('最新地址防走丢.webp')).toBe(true)
      expect(isAdImageFile('promo-banner-扫码安装.jpeg', 'JPEG')).toBe(true)

      expect(isAdImageFile('poster.jpg')).toBe(false)
      expect(isAdImageFile('fanart.png')).toBe(false)
      expect(isAdImageFile('IMG_20261213.JPG')).toBe(false)
      expect(isAdImageFile('cover.webp')).toBe(false)
      expect(isAdImageFile('★★★櫻境物語-免费18禁手游.mp4')).toBe(false)
    })

    it('matches screenshot promo mp4 files via ad keyword rules', () => {
      expect(isAdVideo(makeVideo({ name: '★★★櫻境物語-免费18禁手游.mp4', duration: 97, size: 30 * 1024 * 1024 }))).toBe(true)
      expect(isAdVideo(makeVideo({ name: '★★★放置傳說 - 入侵女兒國-免费18禁手游.mp4', duration: 42, size: 20 * 1024 * 1024 }))).toBe(true)
      expect(isAdVideo(makeVideo({ name: '★★★女皇調教手冊-免费18禁手游.mp4', duration: 40, size: 20 * 1024 * 1024 }))).toBe(true)
      expect(isAdVideo(makeVideo({ name: '★★★命运女神指定-免费18禁手游.mp4', duration: 29, size: 15 * 1024 * 1024 }))).toBe(true)
    })

    it('always marks HARD_JUNK_VIDEO_NAMES as junk regardless of size, duration, star, or whitelist', async () => {
      const { isHardJunkLibraryEntry } = await import('../adVideoDetect')
      const hardJunk = makeVideo({
        fid: 'f-hard-1',
        cid: 'c-hard-1',
        name: '台湾uu美少女直播 20年信誉保证服务全球.mp4',
        duration: 3600,
        size: 120 * 1024 * 1024,
        starred: true,
      })
      const strictOpts = {
        maxDurationSec: 10,
        maxSizeMB: 2,
        matchMode: 'and' as const,
        excludeStarred: true,
        excludedFids: new Set(['f-hard-1']),
        excludedCids: new Set(['c-hard-1']),
      }
      expect(isAdVideo(hardJunk, strictOpts)).toBe(true)
      const detected = detectAdVideos([hardJunk], strictOpts)
      expect(detected).toHaveLength(1)
      expect(detected[0].reason).toBe('命中硬性垃圾黑名单')
      expect(isHardJunkLibraryEntry({ files: [hardJunk as any] })).toBe(true)

      const spacedNames = [
        '新 片 首 發 每 天 更 新 同 步 日 韓.mp4',
        '新片首发每天更新同步日韩.mp4',
        '有 趣 的 臺 灣 妹 妹 直 播.mp4',
        '有趣的台湾妹妹直播.mp4',
      ]
      for (const name of spacedNames) {
        expect(isAdVideo(makeVideo({ name, duration: 3600, size: 120 * 1024 * 1024 }), strictOpts)).toBe(true)
      }
    })

    it('scans ad images by keyword, filters non-ad items, dedupes by fid, and respects whitelist', async () => {
      const searchFiles = vi.fn().mockImplementation(async (params: { search_value?: string }) => {
        if (params.search_value === '★★★') {
          return {
            state: true,
            data: [
              { fc: 1, fid: 'img1', pid: 'c1', pc: 'p1', n: '★★★爱姬远征-免费18禁手游-扫码安装.jpg', s: 12000, t: 100, tu: 200, ico: 'jpg', iv: 0 },
              { fc: 1, fid: 'img2', pid: 'c1', pc: 'p2', n: '★★★天下布魔-免费18禁手游-扫码安装.PNG', s: 15000, t: 100, tu: 201, ico: 'PNG', iv: 0 },
              { fc: 1, fid: 'img-skip', pid: 'c1', pc: 'p3', n: '★★★奇蹟少女-免费18禁手游-扫码安装.jpg', s: 11000, t: 100, tu: 202, ico: 'jpg', iv: 0 },
              { fc: 1, fid: 'img-dir-skip', pid: 'cid-white', pc: 'p4', n: '★★★星隕計畫-免费18禁手游-扫码安装.jpg', s: 11000, t: 100, tu: 203, ico: 'jpg', iv: 0 },
              { fc: 1, fid: 'vid1', pid: 'c1', pc: 'p5', n: '★★★櫻境物語-免费18禁手游.mp4', s: 900000, t: 100, tu: 204, ico: 'mp4', iv: 1 },
            ],
          }
        }
        if (params.search_value === '扫码') {
          return {
            state: true,
            data: [
              { fc: 1, fid: 'img1', pid: 'c1', pc: 'p1', n: '★★★爱姬远征-免费18禁手游-扫码安装.jpg', s: 12000, t: 100, tu: 200, ico: 'jpg', iv: 0 },
              { fc: 1, fid: 'img3', pid: 'c2', pc: 'p6', n: '★★★工口.R18-成人遊戲-免费18禁手游-扫码安装.png', s: 18000, t: 100, tu: 205, ico: 'png', iv: 0 },
              { fc: 1, fid: 'normal-img', pid: 'c2', pc: 'p7', n: 'poster.jpg', s: 80000, t: 100, tu: 206, ico: 'jpg', iv: 0 },
            ],
          }
        }
        return { state: true, data: [] }
      })

      const driveApi = {
        getFilesWithFallback: vi.fn(),
        searchFiles,
      } as unknown as JunkScannerDriveApi

      const results = await scanDriveJunkFiles({
        rootCid: '0',
        suffixes: [],
        includeAdImages: true,
        excludedFids: new Set(['img-skip']),
        excludedCids: new Set(['cid-white']),
        pageDelayMs: 0,
        driveApi,
      })

      expect(searchFiles).toHaveBeenCalledTimes(AD_IMAGE_SEARCH_KEYWORDS.length)
      expect(results.map(item => item.fid)).toEqual(['img1', 'img2', 'img3'])
      expect(results.every(item => item.category === 'adImage')).toBe(true)
    })
  })

  describe('scanDriveFolders (垃圾文件夹与压缩包提醒)', () => {
    it('identifies archive extensions including split archives', () => {
      expect(isArchiveFile('backup.zip')).toBe(true)
      expect(isArchiveFile('pack.7z.001')).toBe(true)
      expect(isArchiveFile('data.part1.rar')).toBe(true)
      expect(isArchiveFile('vol.z01')).toBe(true)
      expect(isArchiveFile('vol.r00')).toBe(true)
      expect(isArchiveFile('cover.jpg')).toBe(false)
      expect(isArchiveFile('movie.mp4')).toBe(false)
    })

    it('detects non-video folders, flags archives, reports only top-most junk folder, and skips folders with video or unreadable subdirs', async () => {
      const getFilesWithFallback = vi.fn().mockImplementation(async ({ cid }: { cid: string }) => {
        if (cid === '0') {
          return {
            state: true,
            count: 5,
            data: [
              { fc: 0, cid: 'dir-junk', n: '纯广告目录', tu: 100 },
              { fc: 0, cid: 'dir-archive', n: '含压缩包目录', tu: 101 },
              { fc: 0, cid: 'dir-has-video', n: '有视频父目录', tu: 102 },
              { fc: 0, cid: 'dir-empty', n: '纯空目录', tu: 103 },
              { fc: 0, cid: 'dir-parent-unreadable', n: '含不可读子目录', tu: 104 },
            ],
          }
        }
        if (cid === 'dir-junk') {
          return {
            state: true,
            count: 4,
            data: [
              { fc: 1, fid: 'j1', cid: 'dir-junk', n: 'readme.txt', s: 100 },
              { fc: 1, fid: 'j2', cid: 'dir-junk', n: 'promo.html', s: 200 },
              { fc: 1, fid: 'j3', cid: 'dir-junk', n: 'poster.jpg', s: 300 },
              { fc: 0, cid: 'dir-junk-child', n: '子目录', tu: 110 },
            ],
          }
        }
        if (cid === 'dir-junk-child') {
          return {
            state: true,
            count: 1,
            data: [
              { fc: 1, fid: 'jc1', cid: 'dir-junk-child', n: 'link.url', s: 50 },
            ],
          }
        }
        if (cid === 'dir-archive') {
          return {
            state: true,
            count: 3,
            data: [
              { fc: 1, fid: 'a1', cid: 'dir-archive', n: 'cover.jpg', s: 500 },
              { fc: 1, fid: 'a2', cid: 'dir-archive', n: 'bundle.zip', s: 4000 },
              { fc: 1, fid: 'a3', cid: 'dir-archive', n: 'part.7z.001', s: 6000 },
            ],
          }
        }
        if (cid === 'dir-has-video') {
          return {
            state: true,
            count: 2,
            data: [
              { fc: 1, fid: 'hv1', cid: 'dir-has-video', n: 'info.txt', s: 100 },
              { fc: 0, cid: 'dir-video-child', n: '正片', tu: 120 },
            ],
          }
        }
        if (cid === 'dir-video-child') {
          return {
            state: true,
            count: 1,
            data: [
              { fc: 1, fid: 'vc1', cid: 'dir-video-child', n: 'movie.iso', s: 9000 },
            ],
          }
        }
        if (cid === 'dir-empty')
          return { state: true, count: 0, data: [] }
        if (cid === 'dir-parent-unreadable') {
          return {
            state: true,
            count: 2,
            data: [
              { fc: 1, fid: 'pu1', cid: 'dir-parent-unreadable', n: 'note.txt', s: 10 },
              { fc: 0, cid: 'dir-bad-child', n: '无权限子目录', tu: 130 },
            ],
          }
        }
        if (cid === 'dir-bad-child')
          return { state: false, data: [] }
        return { state: true, count: 0, data: [] }
      })

      const driveApi = {
        getFilesWithFallback,
        searchFiles: vi.fn(),
      } as unknown as JunkScannerDriveApi

      const results = await scanDriveFolders({
        rootCids: ['0'],
        includeEmptyFolders: true,
        includeJunkFolders: true,
        pageDelayMs: 0,
        driveApi,
      })

      const emptyItems = results.filter(item => item.category === 'emptyFolder')
      const junkItems = results.filter(item => item.category === 'junkFolder')

      expect(emptyItems.map(i => i.fid)).toEqual(['dir-empty'])
      expect(junkItems.map(i => i.fid)).toEqual(['dir-junk', 'dir-archive'])

      const plainJunk = junkItems.find(i => i.fid === 'dir-junk')!
      expect(plainJunk.fileCount).toBe(4)
      expect(plainJunk.size).toBe(650)
      expect(plainJunk.hasArchive).toBeUndefined()

      const archiveJunk = junkItems.find(i => i.fid === 'dir-archive')!
      expect(archiveJunk.hasArchive).toBe(true)
      expect(archiveJunk.archiveCount).toBe(2)
      expect(archiveJunk.fileCount).toBe(3)
      expect(archiveJunk.size).toBe(10500)
      expect(archiveJunk.reason).toContain('含 2 个压缩包')
    })
  })
})
