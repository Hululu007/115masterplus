// @vitest-environment jsdom
import type { UnifiedMediaMeta } from '../types'
import type { IndexedVideo } from '@/utils/superSearch'
import { describe, expect, it } from 'vitest'
import {
  appendFidsToManualCollection,
  createManualCollectionRecord,
  dissolveManualCollectionRecord,
  parseCollectionMediaKey,
  removeFidsFromManualCollection,
} from '../collectionStore'
import { analyzeDuplicateGroups } from '../deduplicator'
import { aggregateLibraryEntries, buildLibraryIndex } from '../libraryAggregator'

function makeVideo(overrides: Partial<IndexedVideo> & { fid: string, cid: string, name: string }): IndexedVideo {
  return {
    pickCode: `pc-${overrides.fid}`,
    avNumber: null,
    size: 500 * 1024 * 1024,
    duration: 1800,
    mtime: 1_700_000_000,
    ...overrides,
  }
}

describe('libraryAggregator auto collection', () => {
  it('aggregates >= 2 unnumbered non-cinema videos in the same folder into a collection', () => {
    const videos = [
      makeVideo({ fid: '1', cid: 'dir-100', name: 'part1.mp4', mtime: 100 }),
      makeVideo({ fid: '2', cid: 'dir-100', name: 'part2.mp4', mtime: 200 }),
    ]

    const entries = aggregateLibraryEntries(videos, new Map(), {}, {
      folderNameLookup: cid => (cid === 'dir-100' ? '旅行Vlog合集' : undefined),
    })

    expect(entries).toHaveLength(1)
    expect(entries[0].mediaKey).toBe('collection:dir-100')
    expect(entries[0].kind).toBe('collection')
    expect(entries[0].meta?.title).toBe('旅行Vlog合集')
    expect(entries[0].files).toHaveLength(2)
  })

  it('does not aggregate if any video in the folder has an avNumber', () => {
    const videos = [
      makeVideo({ fid: '1', cid: 'dir-200', name: 'SSIS-001.mp4', avNumber: 'SSIS-001' }),
      makeVideo({ fid: '2', cid: 'dir-200', name: 'bonus.mp4' }),
    ]

    const entries = aggregateLibraryEntries(videos, new Map(), {})
    expect(entries.map(e => e.mediaKey).sort()).toEqual(['file:2', 'jav:SSIS001'])
  })

  it('does not aggregate single unnumbered video, root cid, excludedRootCids, protected folders, cinema, or ungrouped cids', () => {
    const videos = [
      makeVideo({ fid: '1', cid: 'dir-single', name: 'solo.mp4' }),
      makeVideo({ fid: '2', cid: '0', name: 'root1.mp4' }),
      makeVideo({ fid: '3', cid: '0', name: 'root2.mp4' }),
      makeVideo({ fid: '4', cid: 'dir-root', name: 'scanroot1.mp4' }),
      makeVideo({ fid: '5', cid: 'dir-root', name: 'scanroot2.mp4' }),
      makeVideo({ fid: '6', cid: 'dir-protected', name: 'dl1.mp4' }),
      makeVideo({ fid: '7', cid: 'dir-protected', name: 'dl2.mp4' }),
      makeVideo({ fid: '8', cid: 'dir-cinema', name: 'Movie.2024.mp4', libraryCategory: 'cinema' }),
      makeVideo({ fid: '9', cid: 'dir-cinema', name: 'Movie2.2024.mp4', libraryCategory: 'cinema' }),
      makeVideo({ fid: '10', cid: 'dir-ungrouped', name: 'u1.mp4' }),
      makeVideo({ fid: '11', cid: 'dir-ungrouped', name: 'u2.mp4' }),
    ]

    const entries = aggregateLibraryEntries(videos, new Map(), {}, {
      excludedRootCids: new Set(['dir-root']),
      ungroupedCids: new Set(['dir-ungrouped']),
      folderNameLookup: cid => (cid === 'dir-protected' ? '云下载' : undefined),
    })

    expect(entries.some(e => e.kind === 'collection')).toBe(false)
  })

  it('applies custom collection metadata and excludes collections from avNumber duplicate groups', () => {
    const videos = [
      makeVideo({ fid: '1', cid: 'dir-custom', name: 'clip-a.mp4', sha1: 'aaa' }),
      makeVideo({ fid: '2', cid: 'dir-custom', name: 'clip-b.mp4', sha1: 'bbb' }),
    ]

    const entries = aggregateLibraryEntries(videos, new Map(), {}, {
      customCollections: {
        'dir-custom': {
          cid: 'dir-custom',
          title: '自定义标题',
          overview: '简介内容',
          genres: ['旅行', '精选'],
          actors: ['摄影师A'],
          updatedAt: 999,
        },
      },
    })

    expect(entries[0].meta?.title).toBe('自定义标题')
    expect(entries[0].meta?.overview).toBe('简介内容')
    expect(entries[0].meta?.genres).toEqual(['旅行', '精选'])
    expect(entries[0].meta?.actors.map(a => a.name)).toEqual(['摄影师A'])

    const dupGroups = analyzeDuplicateGroups(videos, entries)
    expect(dupGroups).toHaveLength(0)
  })

  it('isolates all works, cinema, and custom sections by view', () => {
    const videos = [
      makeVideo({ fid: '1', cid: 'dir-av', name: 'SSIS-001.mp4', avNumber: 'SSIS-001' }),
      makeVideo({ fid: '2', cid: 'dir-cin', name: 'Dune.2021.1080p.mp4', libraryCategory: 'cinema' }),
      makeVideo({ fid: '3', cid: 'dir-sec', name: 'Doc1.mp4', sectionId: 'sec_doc', customScrapeMode: 'folder_collection' }),
      makeVideo({ fid: '4', cid: 'dir-sec', name: 'Doc2.mp4', sectionId: 'sec_doc', customScrapeMode: 'folder_collection' }),
      makeVideo({ fid: '5', cid: 'dir-raw', name: 'Personal.mp4', sectionId: 'sec_raw', customScrapeMode: 'none' }),
    ]

    const entries = aggregateLibraryEntries(videos, new Map(), {})
    const index = buildLibraryIndex(entries)
    const baseFilter = {
      keyword: '',
      scrapeStatus: 'all' as const,
      onlyStarred: false,
      onlyMarked: false,
      sortBy: 'mtime' as const,
      sortAsc: false,
    }

    expect(index.query({ ...baseFilter, view: 'all' }).map(e => e.mediaKey)).toEqual(['jav:SSIS001'])
    expect(index.query({ ...baseFilter, view: 'cinema' }).map(e => e.mediaKey)).toEqual(['movie:dune:2021'])
    expect(index.query({ ...baseFilter, view: 'section:sec_doc' }).map(e => e.mediaKey)).toEqual(['collection:dir-sec'])
    expect(index.query({ ...baseFilter, view: 'section:sec_raw' }).map(e => e.mediaKey)).toEqual(['sec:sec_raw:file:5'])
  })

  it('supports manualAvBindings on unnumbered and misidentified files and restores when cleared', () => {
    const videos = [
      makeVideo({ fid: '10', cid: 'dir-1', name: 'mystery-video.mp4' }),
      makeVideo({ fid: '20', cid: 'dir-2', name: 'WRONG-001.mp4', avNumber: 'WRONG-001' }),
    ]

    const makeMeta = (mediaKey: string, externalId: string, title: string): UnifiedMediaMeta => ({
      mediaKey,
      kind: 'jav',
      externalId,
      title,
      directors: [],
      actors: [],
      genres: [],
      source: 'JavBus',
      updatedAt: 1000,
    })

    const metaMap = new Map<string, UnifiedMediaMeta>([
      ['jav:SSIS001', makeMeta('jav:SSIS001', 'SSIS-001', '正确作品一')],
      ['jav:WRONG001', makeMeta('jav:WRONG001', 'WRONG-001', '误识别旧缓存')],
      ['jav:ABP100', makeMeta('jav:ABP100', 'ABP-100', '正确作品二')],
    ])

    const boundEntries = aggregateLibraryEntries(videos, metaMap, {}, {
      manualAvBindings: {
        'file:10': 'SSIS-001',
        'jav:WRONG001': 'abp-100',
      },
    })

    const fileEntry = boundEntries.find(e => e.mediaKey === 'file:10')
    expect(fileEntry?.kind).toBe('jav')
    expect(fileEntry?.externalId).toBe('SSIS-001')
    expect(fileEntry?.meta?.title).toBe('正确作品一')
    expect(fileEntry?.meta?.mediaKey).toBe('file:10')

    const correctedEntry = boundEntries.find(e => e.mediaKey === 'jav:WRONG001')
    expect(correctedEntry?.kind).toBe('jav')
    expect(correctedEntry?.externalId).toBe('ABP-100')
    expect(correctedEntry?.meta?.title).toBe('正确作品二')
    expect(correctedEntry?.meta?.mediaKey).toBe('jav:WRONG001')

    const restoredEntries = aggregateLibraryEntries(videos, metaMap, {})
    const restoredFile = restoredEntries.find(e => e.mediaKey === 'file:10')
    expect(restoredFile?.kind).toBe('unknown')
    expect(restoredFile?.externalId).toBeUndefined()
    expect(restoredFile?.meta).toBeNull()

    const restoredWrong = restoredEntries.find(e => e.mediaKey === 'jav:WRONG001')
    expect(restoredWrong?.externalId).toBe('WRONG-001')
    expect(restoredWrong?.meta?.title).toBe('误识别旧缓存')
  })

  it('recognizes LTX demosaiced videos and supports onlyLtx filtering', async () => {
    const { aggregateLibraryEntries, buildLibraryIndex } = await import('../libraryAggregator')
    const { isLtxFileName } = await import('../deduplicator')

    expect(isLtxFileName('www.98T.la@IPX-811_LTX_restored.mp4')).toBe(true)
    expect(isLtxFileName('SSIS-001.LTX.mp4')).toBe(true)
    expect(isLtxFileName('SSIS-001-LTXv2.mp4')).toBe(true)
    expect(isLtxFileName('SSIS-001.mp4')).toBe(false)

    const entries = aggregateLibraryEntries([
      makeVideo({ fid: 'f1', cid: 'dir1', avNumber: 'IPX-811', name: 'IPX-811_LTX_restored.mp4' }),
      makeVideo({ fid: 'f2', cid: 'dir1', avNumber: 'SSIS-001', name: 'SSIS-001.mp4' }),
    ], new Map(), {})

    expect(entries.find(e => e.mediaKey === 'jav:IPX811')?.isLtx).toBe(true)
    expect(entries.find(e => e.mediaKey === 'jav:SSIS001')?.isLtx).toBeUndefined()

    const index = buildLibraryIndex(entries)
    const filtered = index.query({
      view: 'all',
      keyword: '',
      scrapeStatus: 'all',
      onlyStarred: false,
      onlyMarked: false,
      onlyLtx: true,
      sortBy: 'mtime',
      sortAsc: false,
    })

    expect(filtered.map(e => e.mediaKey)).toEqual(['jav:IPX811'])
  })

  it('detects 5-tier uncensored/cracked sources (ltx, lada, native, cracked, censored) with studio-vs-filename/label conflict rules', async () => {
    const { aggregateLibraryEntries, buildLibraryIndex } = await import('../libraryAggregator')

    const entries = aggregateLibraryEntries([
      makeVideo({ fid: 'u1', cid: 'd1', avNumber: 'IPX-811', name: 'IPX-811_LTX_restored.mp4' }),
      makeVideo({ fid: 'u2', cid: 'd1', avNumber: 'SSIS-002', name: 'SSIS-002_LADA.mp4' }),
      makeVideo({ fid: 'u2b', cid: 'd1', avNumber: 'SSIS-003', name: 'SSIS-003_restored.mp4' }),
      makeVideo({ fid: 'u3', cid: 'd1', avNumber: 'FC2-PPV-1234567', name: 'FC2-PPV-1234567.mp4' }),
      makeVideo({ fid: 'u3b', cid: 'd1', avNumber: 'FC2-PPV-7654321', name: 'FC2-PPV-7654321-UC.mp4' }),
      makeVideo({ fid: 'u4', cid: 'd1', avNumber: 'ABP-100', name: 'ABP-100-去码破坏版.mp4' }),
      makeVideo({ fid: 'u5', cid: 'd1', avNumber: 'MIDV-100', name: 'MIDV-100-无码破解.mp4' }),
      makeVideo({ fid: 'u5b', cid: 'd1', avNumber: 'MIDV-101', name: 'MIDV-101-无码流出.mp4' }),
      makeVideo({ fid: 'u6', cid: 'd1', avNumber: 'STARS-100', name: 'STARS-100-UC.mp4' }),
      makeVideo({ fid: 'u7', cid: 'd1', avNumber: 'MIDE-100', name: 'MIDE-100.mp4', labels: [{ id: 't1', name: '无码收藏' }] }),
      makeVideo({ fid: 'c1', cid: 'd1', avNumber: 'JUQ-100', name: 'JUQ-100.mp4' }),
      makeVideo({ fid: 'm1', cid: 'd2', libraryCategory: 'cinema', name: 'The Godfather Restored.mkv' }),
    ], new Map(), {})

    expect(entries.find(e => e.mediaKey === 'jav:IPX811')?.uncensoredKind).toBe('ltx')
    expect(entries.find(e => e.mediaKey === 'jav:SSIS002')?.uncensoredKind).toBe('lada')
    expect(entries.find(e => e.mediaKey === 'jav:SSIS003')?.uncensoredKind).toBe('lada')
    expect(entries.find(e => e.mediaKey === 'jav:FC2PPV1234567')?.uncensoredKind).toBe('native')
    expect(entries.find(e => e.mediaKey === 'jav:FC2PPV7654321')?.uncensoredKind).toBe('native')
    expect(entries.find(e => e.mediaKey === 'jav:ABP100')?.uncensoredKind).toBe('cracked')
    expect(entries.find(e => e.mediaKey === 'jav:MIDV100')?.uncensoredKind).toBe('cracked')
    expect(entries.find(e => e.mediaKey === 'jav:MIDV101')?.uncensoredKind).toBe('cracked')
    expect(entries.find(e => e.mediaKey === 'jav:STARS100')?.uncensoredKind).toBe('cracked')
    expect(entries.find(e => e.mediaKey === 'jav:MIDE100')?.uncensoredKind).toBe('cracked')
    expect(entries.find(e => e.mediaKey === 'jav:JUQ100')?.uncensoredKind).toBeUndefined()
    expect(entries.find(e => e.kind === 'movie')?.uncensoredKind).toBeUndefined()

    const index = buildLibraryIndex(entries)
    const filtered = index.query({
      view: 'all',
      keyword: '',
      scrapeStatus: 'all',
      onlyStarred: false,
      onlyMarked: false,
      onlyUncensored: true,
      sortBy: 'mtime',
      sortAsc: false,
    })

    expect(filtered).toHaveLength(10)
    expect(filtered.some(e => e.mediaKey === 'jav:JUQ100')).toBe(false)

    expect(index.byUncensored.get('ltx')?.has('jav:IPX811')).toBe(true)
    expect(index.byUncensored.get('native')?.has('jav:FC2PPV1234567')).toBe(true)
    expect(index.byUncensored.get('native')?.has('jav:FC2PPV7654321')).toBe(true)
    expect(index.byUncensored.get('cracked')?.has('jav:MIDE100')).toBe(true)

    const byKind = index.query({
      view: 'all',
      keyword: '',
      scrapeStatus: 'all',
      onlyStarred: false,
      onlyMarked: false,
      uncensoredKind: 'ltx',
      sortBy: 'mtime',
      sortAsc: false,
    })
    expect(byKind.map(e => e.mediaKey)).toEqual(['jav:IPX811'])

    const byKeywordUncensored = index.query({
      view: 'all',
      keyword: '无码',
      scrapeStatus: 'all',
      onlyStarred: false,
      onlyMarked: false,
      sortBy: 'mtime',
      sortAsc: false,
    })
    expect(byKeywordUncensored).toHaveLength(10)

    const byKeywordLtx = index.query({
      view: 'all',
      keyword: 'ltx',
      scrapeStatus: 'all',
      onlyStarred: false,
      onlyMarked: false,
      sortBy: 'mtime',
      sortAsc: false,
    })
    expect(byKeywordLtx.map(e => e.mediaKey)).toEqual(['jav:IPX811'])
  })

  it('classifies drive label containing 流出 as native uncensored without overriding ltx/lada', async () => {
    const { aggregateLibraryEntries } = await import('../libraryAggregator')

    const entries = aggregateLibraryEntries([
      makeVideo({ fid: 'lk1', cid: 'd1', avNumber: 'SSIS-801', name: 'SSIS-801.mp4', labels: [{ id: 'l1', name: '流出' }] }),
      makeVideo({ fid: 'lk2', cid: 'd1', avNumber: 'SSIS-802', name: 'SSIS-802-UC.mp4', labels: [{ id: 'l2', name: '无码流出' }] }),
      makeVideo({ fid: 'lk3', cid: 'd1', avNumber: 'SSIS-803', name: 'SSIS-803_LTX.mp4', labels: [{ id: 'l1', name: '流出' }] }),
    ], new Map(), {})

    expect(entries.find(e => e.mediaKey === 'jav:SSIS801')?.uncensoredKind).toBe('native')
    expect(entries.find(e => e.mediaKey === 'jav:SSIS802')?.uncensoredKind).toBe('native')
    expect(entries.find(e => e.mediaKey === 'jav:SSIS803')?.uncensoredKind).toBe('ltx')
  })

  it('matches mediaNotes and actorNotes in library keyword search', async () => {
    const { aggregateLibraryEntries, buildLibraryIndex } = await import('../libraryAggregator')

    const entries = aggregateLibraryEntries([
      makeVideo({ fid: 'n1', cid: 'd1', avNumber: 'SSIS-900', name: 'SSIS-900.mp4' }),
    ], new Map([
      ['jav:SSIS900', {
        mediaKey: 'jav:SSIS900',
        kind: 'jav',
        externalId: 'SSIS-900',
        title: '测试影片',
        actors: [{ name: '三上悠亚' }],
        genres: [],
        directors: [],
        source: 'javbus',
        updatedAt: Date.now(),
      }],
    ]), {})

    const index = buildLibraryIndex(entries)
    const byMediaNote = index.query({
      view: 'all',
      keyword: '经典二刷',
      scrapeStatus: 'all',
      onlyStarred: false,
      onlyMarked: false,
      sortBy: 'mtime',
      sortAsc: false,
    }, {
      mediaNotes: { 'jav:SSIS900': '经典二刷收藏' },
    })
    expect(byMediaNote.map(e => e.mediaKey)).toEqual(['jav:SSIS900'])

    const byActorNote = index.query({
      view: 'all',
      keyword: '鬼头桃菜',
      scrapeStatus: 'all',
      onlyStarred: false,
      onlyMarked: false,
      sortBy: 'mtime',
      sortAsc: false,
    }, {
      actorNotes: { 三上悠亚: '曾用名：鬼头桃菜' },
    })
    expect(byActorNote.map(e => e.mediaKey)).toEqual(['jav:SSIS900'])
  })

  it('将多集剧集（含历史残留 avNumber）按剧集名聚合为单个合集卡片并按季集排序', () => {
    const videos: IndexedVideo[] = [
      makeVideo({
        fid: 'sh2',
        pickCode: 'psh2',
        cid: 'c_shameless',
        name: '无耻家庭.shameless.us.s04e04.中英字幕.hr-hdtv.ac3.1024x576.x264.mkv',
        avNumber: 'US-04',
        mtime: 100,
      }),
      makeVideo({
        fid: 'sh1',
        pickCode: 'psh1',
        cid: 'c_shameless',
        name: '无耻家庭.shameless.us.s01e02.Chi_Eng.BD-HR.AC3.1024x576.x264-YYeTs人人影视.mkv',
        avNumber: 'US-01',
        mtime: 200,
      }),
      makeVideo({
        fid: 'bb2',
        pickCode: 'pbb2',
        cid: 'c_bb_s2',
        name: '绝命毒师.第二季.2009.EP02.BD1080P.X264.AAC.English.CHS-ENG.BDYS.mp4',
        avNumber: 'EP-02',
        mtime: 300,
      }),
      makeVideo({
        fid: 'bb1',
        pickCode: 'pbb1',
        cid: 'c_bb_s1',
        name: '绝命毒师.第一季.2008.EP05.BD1080P.X264.AAC.English.CHS-ENG.BDYS.mp4',
        avNumber: 'EP-05',
        mtime: 400,
      }),
    ]

    const entries = aggregateLibraryEntries(videos, new Map(), {})
    expect(entries).toHaveLength(2)

    const shameless = entries.find(e => e.meta?.title === '无耻家庭')
    const breakingBad = entries.find(e => e.meta?.title === '绝命毒师')
    expect(shameless?.kind).toBe('collection')
    expect(shameless?.mediaKey).toBe('collection:series:无耻家庭')
    expect(shameless?.files.map(f => f.fid)).toEqual(['sh1', 'sh2'])

    expect(breakingBad?.kind).toBe('collection')
    expect(breakingBad?.mediaKey).toBe('collection:series:绝命毒师')
    expect(breakingBad?.files.map(f => f.fid)).toEqual(['bb1', 'bb2'])
  })

  it('sorts jav entries by AV number with natural numeric order when sortBy=title, while sorting cinema by title', () => {
    const videos = [
      makeVideo({ fid: 'j1', cid: 'd1', name: 'SSIS-001.mp4', avNumber: 'SSIS-001', mtime: 100 }),
      makeVideo({ fid: 'j2', cid: 'd1', name: 'ABP-10.mp4', avNumber: 'ABP-10', mtime: 200 }),
      makeVideo({ fid: 'j3', cid: 'd1', name: 'ABP-2.mp4', avNumber: 'ABP-2', mtime: 300 }),
      makeVideo({ fid: 'm1', cid: 'd2', libraryCategory: 'cinema', name: 'Z.2024.mp4', mtime: 400 }),
      makeVideo({ fid: 'm2', cid: 'd2', libraryCategory: 'cinema', name: 'A.2024.mp4', mtime: 500 }),
    ]
    const metaMap = new Map([
      ['jav:SSIS001', { mediaKey: 'jav:SSIS001', kind: 'jav' as const, externalId: 'SSIS-001', title: '啊开头标题', directors: [], actors: [], genres: [], source: 'test', updatedAt: 1 }],
      ['jav:ABP010', { mediaKey: 'jav:ABP010', kind: 'jav' as const, externalId: 'ABP-10', title: '中开头标题', directors: [], actors: [], genres: [], source: 'test', updatedAt: 1 }],
      ['jav:ABP002', { mediaKey: 'jav:ABP002', kind: 'jav' as const, externalId: 'ABP-2', title: '末开头标题', directors: [], actors: [], genres: [], source: 'test', updatedAt: 1 }],
      ['movie:z:2024', { mediaKey: 'movie:z:2024', kind: 'movie' as const, externalId: 'tmdb:movie:1', title: '阿凡达', directors: [], actors: [], genres: [], source: 'tmdb', updatedAt: 1 }],
      ['movie:a:2024', { mediaKey: 'movie:a:2024', kind: 'movie' as const, externalId: 'tmdb:movie:999', title: '沙丘', directors: [], actors: [], genres: [], source: 'tmdb', updatedAt: 1 }],
    ])

    const entries = aggregateLibraryEntries(videos, metaMap, {})
    const index = buildLibraryIndex(entries)

    const javSorted = index.query({
      view: 'all',
      keyword: '',
      scrapeStatus: 'all',
      onlyStarred: false,
      onlyMarked: false,
      onlyLtx: false,
      onlyUncensored: false,
      sortBy: 'title',
      sortAsc: true,
    })
    expect(javSorted.map(e => e.externalId)).toEqual(['ABP-2', 'ABP-10', 'SSIS-001'])

    const cinemaSorted = index.query({
      view: 'cinema',
      keyword: '',
      scrapeStatus: 'all',
      onlyStarred: false,
      onlyMarked: false,
      onlyLtx: false,
      onlyUncensored: false,
      sortBy: 'title',
      sortAsc: true,
    })
    expect(cinemaSorted.map(e => e.meta?.title)).toEqual(['阿凡达', '沙丘'])
  })

  it('invalidates query cache when excludeKeys sets have equal size but different contents', () => {
    const videos = [
      makeVideo({ fid: 'e1', cid: 'd1', name: 'SSIS-001.mp4', avNumber: 'SSIS-001', mtime: 100 }),
      makeVideo({ fid: 'e2', cid: 'd1', name: 'SSIS-002.mp4', avNumber: 'SSIS-002', mtime: 200 }),
      makeVideo({ fid: 'e3', cid: 'd1', name: 'SSIS-003.mp4', avNumber: 'SSIS-003', mtime: 300 }),
    ]
    const entries = aggregateLibraryEntries(videos, new Map(), {})
    const index = buildLibraryIndex(entries)
    const baseFilter = {
      view: 'all' as const,
      keyword: '',
      scrapeStatus: 'all' as const,
      onlyStarred: false,
      onlyMarked: false,
      sortBy: 'mtime' as const,
      sortAsc: false,
    }

    const resA = index.query(baseFilter, { excludeKeys: new Set(['jav:SSIS001']) })
    expect(resA.map(e => e.mediaKey)).toEqual(['jav:SSIS003', 'jav:SSIS002'])

    const resB = index.query(baseFilter, { excludeKeys: new Set(['jav:SSIS003']) })
    expect(resB.map(e => e.mediaKey)).toEqual(['jav:SSIS002', 'jav:SSIS001'])
  })

  it('extracts standalone Tokyo-Hot n0734 from filename or folder name when avNumber is null', () => {
    const videos = [
      makeVideo({ fid: 'th1', cid: 'd-th1', name: 'n0734_rei_kawashima_to_na.mp4', avNumber: null }),
      makeVideo({ fid: 'th2', cid: 'd-th2', name: 'video.mp4', avNumber: null }),
    ]

    const entries = aggregateLibraryEntries(videos, new Map(), {}, {
      folderNameLookup: cid => (cid === 'd-th2' ? 'Tokyo Hot n0734 東京熱絶' : undefined),
    })

    expect(entries).toHaveLength(1)
    expect(entries[0]?.mediaKey).toBe('jav:N734')
    expect(entries[0]?.kind).toBe('jav')
    expect(entries[0]?.files).toHaveLength(2)
  })

  it('patchEntry updates entryMap, entries, and invalidates queryCache without full rebuild', () => {
    const videos = [
      makeVideo({ fid: 'p1', cid: 'd1', name: 'SSIS-101.mp4', avNumber: 'SSIS-101', mtime: 100 }),
      makeVideo({ fid: 'p2', cid: 'd2', name: 'SSIS-102.mp4', avNumber: 'SSIS-102', mtime: 200 }),
    ]
    const entries = aggregateLibraryEntries(videos, new Map(), {})
    const index = buildLibraryIndex(entries)

    const filter = {
      view: 'all' as const,
      keyword: '',
      scrapeStatus: 'unscraped' as const,
      onlyStarred: false,
      onlyMarked: false,
      sortBy: 'mtime' as const,
      sortAsc: false,
    }
    expect(index.query(filter).map(e => e.mediaKey)).toEqual(['jav:SSIS102', 'jav:SSIS101'])

    const existing = index.entryMap.get('jav:SSIS101')!
    const patchedMeta: UnifiedMediaMeta = {
      mediaKey: 'jav:SSIS101',
      kind: 'jav',
      externalId: 'SSIS-101',
      title: 'Updated Title',
      directors: [],
      actors: [],
      genres: [],
      source: 'jav',
      updatedAt: 500,
    }
    const ok = index.patchEntry({ ...existing, meta: patchedMeta })
    expect(ok).toBe(true)
    expect(index.entryMap.get('jav:SSIS101')?.meta?.title).toBe('Updated Title')
    expect(index.query(filter).map(e => e.mediaKey)).toEqual(['jav:SSIS102'])
    expect(index.patchEntry({ ...existing, mediaKey: 'jav:NONEXISTENT' })).toBe(false)
  })

  it('indexes cinema actors separately from AV actorStats and filters cinema view by actor', () => {
    const videos = [
      makeVideo({ fid: 'c1', cid: 'd-c1', libraryCategory: 'cinema', name: '海街日记.2015.mp4', mtime: 300 }),
      makeVideo({ fid: 'c2', cid: 'd-c2', libraryCategory: 'cinema', name: '你的名字.2016.mp4', mtime: 200 }),
      makeVideo({ fid: 'j1', cid: 'd-j1', name: 'SSIS-777.mp4', avNumber: 'SSIS-777', mtime: 100 }),
    ]
    const metaMap = new Map<string, UnifiedMediaMeta>([
      [
        'movie:海街日记:2015',
        {
          mediaKey: 'movie:海街日记:2015',
          kind: 'movie',
          externalId: 'tmdb:300',
          title: '海街日记',
          directors: [],
          actors: [{ name: '长泽雅美' }],
          genres: [],
          source: 'tmdb',
          updatedAt: 1,
        },
      ],
      [
        'movie:你的名字:2016',
        {
          mediaKey: 'movie:你的名字:2016',
          kind: 'movie',
          externalId: 'tmdb:301',
          title: '你的名字',
          directors: [],
          actors: [{ name: '神木隆之介' }],
          genres: [],
          source: 'tmdb',
          updatedAt: 1,
        },
      ],
      [
        'jav:SSIS777',
        {
          mediaKey: 'jav:SSIS777',
          kind: 'jav',
          externalId: 'SSIS-777',
          title: '番号作品',
          directors: [],
          actors: [{ name: '长泽雅美' }],
          genres: [],
          source: 'jav',
          updatedAt: 1,
        },
      ],
    ])

    const entries = aggregateLibraryEntries(videos, metaMap, {})
    const index = buildLibraryIndex(entries)
    expect(index.actorStats.find(stat => stat.name === '长泽雅美')?.count).toBe(1)

    const cinemaMatched = index.query({
      view: 'cinema',
      keyword: '',
      actor: '长泽雅美',
      scrapeStatus: 'all',
      onlyStarred: false,
      onlyMarked: false,
      sortBy: 'mtime',
      sortAsc: false,
    })
    expect(cinemaMatched.map(e => e.meta?.title)).toEqual(['海街日记'])

    const javMatched = index.query({
      view: 'all',
      keyword: '',
      actor: '长泽雅美',
      scrapeStatus: 'all',
      onlyStarred: false,
      onlyMarked: false,
      sortBy: 'mtime',
      sortAsc: false,
    })
    expect(javMatched.map(e => e.mediaKey)).toEqual(['jav:SSIS777'])
  })

  it('aggregates manual collections across folders for jav and cinema with cover/tag inheritance and reversible removal', () => {
    const videos = [
      makeVideo({ fid: 'j1', cid: 'd-1', name: 'SSIS-001.mp4', avNumber: 'SSIS-001', mtime: 100 }),
      makeVideo({ fid: 'j2', cid: 'd-2', name: 'ABP-002.mp4', avNumber: 'ABP-002', mtime: 200 }),
      makeVideo({ fid: 'c1', cid: 'd-3', libraryCategory: 'cinema', name: '电影甲.2023.mp4', mtime: 300 }),
      makeVideo({ fid: 'c2', cid: 'd-4', libraryCategory: 'cinema', name: '电影乙.2024.mp4', mtime: 400 }),
    ]
    const metaMap = new Map<string, UnifiedMediaMeta>([
      [
        'jav:SSIS001',
        {
          mediaKey: 'jav:SSIS001',
          kind: 'jav',
          externalId: 'SSIS-001',
          title: '作品甲',
          coverUrl: 'https://img.example/j1.jpg',
          directors: [],
          actors: [{ name: '演员甲' }],
          genres: ['单体作品'],
          source: 'jav',
          updatedAt: 1,
        },
      ],
      [
        'jav:ABP002',
        {
          mediaKey: 'jav:ABP002',
          kind: 'jav',
          externalId: 'ABP-002',
          title: '作品乙',
          coverUrl: 'https://img.example/j2.jpg',
          directors: [],
          actors: [{ name: '演员乙' }],
          genres: ['剧情'],
          source: 'jav',
          updatedAt: 2,
        },
      ],
      [
        'movie:电影甲:2023',
        {
          mediaKey: 'movie:电影甲:2023',
          kind: 'movie',
          externalId: 'tmdb:1',
          title: '电影甲',
          coverUrl: 'https://img.example/c1.jpg',
          directors: [],
          actors: [{ name: '影星甲' }],
          genres: ['科幻'],
          source: 'tmdb',
          updatedAt: 3,
        },
      ],
    ])

    const { collections: afterJav, created: javCol } = createManualCollectionRecord(
      [],
      { title: '我的番号合集', scope: 'jav', fids: ['j2', 'j1'] },
      1000,
    )
    const { collections: allManual, created: cinemaCol } = createManualCollectionRecord(
      afterJav,
      { title: '院线二连', scope: 'cinema', fids: ['c1', 'c2'] },
      2000,
    )
    expect(javCol).not.toBeNull()
    expect(cinemaCol).not.toBeNull()

    const parsedJav = parseCollectionMediaKey(`collection:manual:${javCol!.id}`)
    expect(parsedJav).toEqual({ kind: 'manual', id: javCol!.id })

    const entries = aggregateLibraryEntries(videos, metaMap, {}, { manualCollections: allManual })
    expect(entries).toHaveLength(2)

    const javEntry = entries.find(e => e.mediaKey === `collection:manual:${javCol!.id}`)
    expect(javEntry?.kind).toBe('collection')
    expect(javEntry?.collectionScope).toBe('jav')
    expect(javEntry?.files.map(f => f.fid)).toEqual(['j2', 'j1'])
    expect(javEntry?.meta?.coverUrl).toBe('https://img.example/j2.jpg')
    expect(javEntry?.meta?.genres).toEqual(['剧情', '单体作品'])
    expect(javEntry?.meta?.actors.map(a => a.name)).toEqual(['演员乙', '演员甲'])

    const cinemaEntry = entries.find(e => e.mediaKey === `collection:manual:${cinemaCol!.id}`)
    expect(cinemaEntry?.kind).toBe('collection')
    expect(cinemaEntry?.collectionScope).toBe('cinema')
    expect(cinemaEntry?.meta?.coverUrl).toBe('https://img.example/c1.jpg')

    const index = buildLibraryIndex(entries)
    const baseFilter = {
      keyword: '',
      scrapeStatus: 'all' as const,
      onlyStarred: false,
      onlyMarked: false,
      sortBy: 'mtime' as const,
      sortAsc: false,
    }
    expect(index.query({ ...baseFilter, view: 'all' }).map(e => e.mediaKey)).toEqual([javEntry!.mediaKey])
    expect(index.query({ ...baseFilter, view: 'cinema' }).map(e => e.mediaKey)).toEqual([cinemaEntry!.mediaKey])

    const afterAppend = appendFidsToManualCollection(allManual, javCol!.id, ['j1'], 2500)
    expect(afterAppend.find(c => c.id === javCol!.id)?.fids).toEqual(['j2', 'j1'])

    const afterRemove = removeFidsFromManualCollection(afterAppend, javCol!.id, ['j2'], 3000)
    expect(afterRemove.find(c => c.id === javCol!.id)?.fids).toEqual(['j1'])

    const afterDissolve = dissolveManualCollectionRecord(afterRemove, javCol!.id)
    const restoredEntries = aggregateLibraryEntries(videos, metaMap, {}, { manualCollections: afterDissolve })
    expect(restoredEntries.some(e => e.mediaKey === 'jav:SSIS001')).toBe(true)
    expect(restoredEntries.some(e => e.mediaKey === 'jav:ABP002')).toBe(true)
  })

  it('populates workTitleByMediaKey from actorWorks and matches reverse-fetched titles in keyword search', () => {
    const videos = [
      makeVideo({ fid: 'u1', cid: 'd1', name: 'SSIS-777.mp4', avNumber: 'SSIS-777', mtime: 100 }),
      makeVideo({ fid: 'u2', cid: 'd1', name: 'SSIS-888.mp4', avNumber: 'SSIS-888', mtime: 200 }),
    ]
    const entries = aggregateLibraryEntries(videos, new Map(), {})
    const index = buildLibraryIndex(entries, [
      {
        actorKey: '河北彩花',
        name: '河北彩花',
        aliases: [],
        source: 'javbus',
        profileUrl: 'https://www.javbus.com/star/9ab',
        avNumbers: ['SSIS777'],
        workTitles: {
          SSIS777: '未刮削反查先行标题',
        },
        fetchedPages: 1,
        hasMore: false,
        cachedAt: 1000,
      },
    ])

    expect(index.workTitleByMediaKey.get('jav:SSIS777')).toBe('未刮削反查先行标题')
    expect(index.workTitleByMediaKey.has('jav:SSIS888')).toBe(false)

    const matchedByTitle = index.query({
      view: 'all',
      keyword: '先行标题',
      scrapeStatus: 'unscraped',
      onlyStarred: false,
      onlyMarked: false,
      sortBy: 'mtime',
      sortAsc: false,
    })
    expect(matchedByTitle.map(e => e.mediaKey)).toEqual(['jav:SSIS777'])
  })

  it('filters entries by recentDays (7 or 30 days) in both jav and cinema views', () => {
    const nowSec = Math.floor(Date.now() / 1000)
    const videos = [
      makeVideo({ fid: 'r1', cid: 'd1', name: 'SSIS-001.mp4', avNumber: 'SSIS-001', mtime: nowSec - 2 * 86400 }),
      makeVideo({ fid: 'r2', cid: 'd1', name: 'SSIS-002.mp4', avNumber: 'SSIS-002', mtime: nowSec - 15 * 86400 }),
      makeVideo({ fid: 'r3', cid: 'd1', name: 'SSIS-003.mp4', avNumber: 'SSIS-003', mtime: nowSec - 45 * 86400 }),
      makeVideo({ fid: 'rc1', cid: 'd2', libraryCategory: 'cinema', name: 'MovieA.2024.mp4', mtime: nowSec - 3 * 86400 }),
      makeVideo({ fid: 'rc2', cid: 'd2', libraryCategory: 'cinema', name: 'MovieB.2024.mp4', mtime: nowSec - 20 * 86400 }),
    ]
    const entries = aggregateLibraryEntries(videos, new Map(), {})
    const index = buildLibraryIndex(entries)
    const baseFilter = {
      keyword: '',
      scrapeStatus: 'all' as const,
      onlyStarred: false,
      onlyMarked: false,
      sortBy: 'mtime' as const,
      sortAsc: false,
    }

    expect(index.query({ ...baseFilter, view: 'all', recentDays: 7 }).map(e => e.externalId)).toEqual(['SSIS-001'])
    expect(index.query({ ...baseFilter, view: 'all', recentDays: 30 }).map(e => e.externalId)).toEqual(['SSIS-001', 'SSIS-002'])
    expect(index.query({ ...baseFilter, view: 'cinema', recentDays: 7 }).map(e => e.files[0]?.fid)).toEqual(['rc1'])
    expect(index.query({ ...baseFilter, view: 'cinema', recentDays: 30 }).map(e => e.files[0]?.fid)).toEqual(['rc1', 'rc2'])
  })

  it('queries cross-library playlist entries in playlistOrder and supports cross-scope actor filtering', () => {
    const videos = [
      makeVideo({ fid: 'p1', cid: 'd1', name: 'SSIS-001.mp4', avNumber: 'SSIS-001', mtime: 100 }),
      makeVideo({ fid: 'p2', cid: 'd2', libraryCategory: 'cinema', name: 'Dune.2021.mp4', mtime: 200 }),
      makeVideo({ fid: 'p3', cid: 'd3', name: 'SSIS-002.mp4', avNumber: 'SSIS-002', mtime: 300 }),
    ]
    const buildMeta = (mediaKey: string, partial: Partial<UnifiedMediaMeta>): UnifiedMediaMeta => ({
      mediaKey,
      kind: 'jav',
      externalId: mediaKey,
      title: mediaKey,
      directors: [],
      actors: [],
      genres: [],
      source: 'test',
      updatedAt: 100,
      ...partial,
    })
    const entries = aggregateLibraryEntries(videos, new Map([
      ['jav:SSIS001', buildMeta('jav:SSIS001', { title: 'AV作品', externalId: 'SSIS-001', actors: [{ name: '三上悠亚' }] })],
    ]), {})
    const cinemaEntry = entries.find(e => e.files.some(f => f.fid === 'p2'))!
    const cinemaMeta = buildMeta(cinemaEntry.mediaKey, { kind: 'movie', title: '沙丘', actors: [{ name: '提莫西·查拉梅' }] })
    const entriesWithMeta = aggregateLibraryEntries(videos, new Map([
      ['jav:SSIS001', buildMeta('jav:SSIS001', { title: 'AV作品', externalId: 'SSIS-001', actors: [{ name: '三上悠亚' }] })],
      [cinemaEntry.mediaKey, cinemaMeta],
    ]), {})
    const index = buildLibraryIndex(entriesWithMeta)

    const includeKeys = new Set([cinemaEntry.mediaKey, 'jav:SSIS001'])
    const playlistOrderMap = new Map([
      [cinemaEntry.mediaKey, 0],
      ['jav:SSIS001', 1],
    ])

    const baseFilter = {
      view: 'playlist:pl_1' as const,
      keyword: '',
      scrapeStatus: 'all' as const,
      onlyStarred: false,
      onlyMarked: false,
      sortBy: 'playlistOrder' as const,
      sortAsc: false,
    }

    expect(
      index.query(baseFilter, { includeKeys, playlistOrderMap }).map(e => e.mediaKey),
    ).toEqual([cinemaEntry.mediaKey, 'jav:SSIS001'])

    expect(
      index.query({ ...baseFilter, sortAsc: true }, { includeKeys, playlistOrderMap }).map(e => e.mediaKey),
    ).toEqual(['jav:SSIS001', cinemaEntry.mediaKey])

    expect(
      index.query({ ...baseFilter, actor: '提莫西·查拉梅' }, { includeKeys, playlistOrderMap }).map(e => e.mediaKey),
    ).toEqual([cinemaEntry.mediaKey])

    expect(
      index.query({ ...baseFilter, actor: '三上悠亚' }, { includeKeys, playlistOrderMap }).map(e => e.mediaKey),
    ).toEqual(['jav:SSIS001'])
  })
})
