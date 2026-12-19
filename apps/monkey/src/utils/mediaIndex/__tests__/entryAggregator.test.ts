import type { IndexedVideo } from '../types'
import { describe, expect, it } from 'vitest'
import { aggregateLibraryEntries } from '../entryAggregator'

function makeVideo(overrides: Partial<IndexedVideo> & Pick<IndexedVideo, 'fid' | 'name'>): IndexedVideo {
  return {
    cid: 'folder-1',
    pickCode: `pc-${overrides.fid}`,
    avNumber: null,
    size: 1024 * 1024 * 500,
    duration: 2400,
    mtime: 1_700_000_000,
    ...overrides,
  }
}

describe('aggregateLibraryEntries 同目录相似前缀剧集聚合', () => {
  it('在院线模式下将同目录「三十而已1/2/10」聚合为单一剧集并按集数排序，不误合并同目录无关影片', () => {
    const entries = aggregateLibraryEntries(
      [
        makeVideo({ fid: '10', name: '三十而已10.mp4', libraryCategory: 'cinema' }),
        makeVideo({ fid: '2', name: '三十而已2.mp4', libraryCategory: 'cinema' }),
        makeVideo({ fid: '1', name: '三十而已1.mp4', libraryCategory: 'cinema' }),
        makeVideo({ fid: 'other', name: '星际穿越.2014.1080p.mkv', libraryCategory: 'cinema' }),
      ],
      new Map(),
      {},
    )

    const tvEntry = entries.find(item => item.mediaKey === 'tv:三十而已')
    expect(tvEntry).toBeDefined()
    expect(tvEntry?.kind).toBe('tv')
    expect(tvEntry?.files.map(file => file.fid)).toEqual(['1', '2', '10'])

    const movieEntry = entries.find(item => item.mediaKey === 'movie:星际穿越:2014')
    expect(movieEntry).toBeDefined()
    expect(movieEntry?.files).toHaveLength(1)
  })

  it('在非院线子文件夹中也能将「三十而已1/2」聚合为系列合集，且不合并同目录已识别番号文件', () => {
    const entries = aggregateLibraryEntries(
      [
        makeVideo({ fid: '1', name: '三十而已1.mp4', cid: 'sub-1' }),
        makeVideo({ fid: '2', name: '三十而已2.mp4', cid: 'sub-1' }),
        makeVideo({ fid: '3', name: 'SSIS-001.mp4', cid: 'sub-1' }),
      ],
      new Map(),
      {},
    )

    const series = entries.find(item => item.mediaKey === 'collection:series:三十而已')
    expect(series).toBeDefined()
    expect(series?.meta?.title).toBe('三十而已')
    expect(series?.files.map(file => file.fid)).toEqual(['1', '2'])
    expect(entries.find(item => item.mediaKey === 'jav:SSIS001')).toBeDefined()
  })

  it('防止过度合集：无关影片、不同年份续集、同号多版本、通用命名、AV番号与跨目录均不合并', () => {
    const entries = aggregateLibraryEntries(
      [
        // 无关影片
        makeVideo({ fid: 'a1', name: '阿凡达.mp4', cid: 'c1', libraryCategory: 'cinema' }),
        makeVideo({ fid: 'a2', name: '盗梦空间.mp4', cid: 'c1', libraryCategory: 'cinema' }),
        // 不同年份电影续集
        makeVideo({ fid: 's1', name: '流浪地球1.2019.mp4', cid: 'c2', libraryCategory: 'cinema' }),
        makeVideo({ fid: 's2', name: '流浪地球2.2023.mp4', cid: 'c2', libraryCategory: 'cinema' }),
        // 同编号多版本电影
        makeVideo({ fid: 'v1', name: '流浪地球2.1080p.mp4', cid: 'c3', libraryCategory: 'cinema' }),
        makeVideo({ fid: 'v2', name: '流浪地球2.4K.mp4', cid: 'c3', libraryCategory: 'cinema' }),
        // 通用数字命名
        makeVideo({ fid: 'g1', name: 'video1.mp4', cid: 'c4', libraryCategory: 'cinema' }),
        makeVideo({ fid: 'g2', name: 'video2.mp4', cid: 'c4', libraryCategory: 'cinema' }),
        // AV 番号
        makeVideo({ fid: 'j1', name: 'SSIS-001.mp4', cid: 'c5' }),
        makeVideo({ fid: 'j2', name: 'SSIS-002.mp4', cid: 'c5' }),
        // 跨目录
        makeVideo({ fid: 'd1', name: '三十而已1.mp4', cid: 'c6', libraryCategory: 'cinema' }),
        makeVideo({ fid: 'd2', name: '三十而已2.mp4', cid: 'c7', libraryCategory: 'cinema' }),
      ],
      new Map(),
      {},
    )

    const keys = entries.map(item => item.mediaKey)
    expect(keys).toContain('movie:阿凡达')
    expect(keys).toContain('movie:盗梦空间')
    expect(keys).toContain('movie:流浪地球1:2019')
    expect(keys).toContain('movie:流浪地球2:2023')
    expect(entries.find(item => item.mediaKey === 'movie:流浪地球2')?.files).toHaveLength(2)
    expect(keys).toContain('movie:video1')
    expect(keys).toContain('movie:video2')
    expect(keys).toContain('jav:SSIS001')
    expect(keys).toContain('jav:SSIS002')
    expect(keys).not.toContain('tv:三十而已')
  })
})

describe('aggregateLibraryEntries 嵌套通用子目录合集归拢', () => {
  it('将「《合集名》 / 视频」与「《合集名》 / 视频 / 视频」下的无番号视频归拢为同一合集并使用外层目录名', () => {
    const collectionName = '《高端 泄密》 推特流量爆表女神御姐 「特莱莎LYAINEVAN」 大胆私密露脸自拍视图集 观赏性撸点极高57P+64V'
    const folderPaths = {
      'vid-1': {
        name: '视频',
        fullPath: `根目录 / ${collectionName} / 视频`,
        ancestorCids: ['0', 'col-1', 'vid-1'],
      },
      'vid-2': {
        name: '视频',
        fullPath: `根目录 / ${collectionName} / 视频 / 视频`,
        ancestorCids: ['0', 'col-1', 'vid-1', 'vid-2'],
      },
    }

    const entries = aggregateLibraryEntries(
      [
        makeVideo({ fid: 'f1', name: 'jav20s8.com -googlewk.com (9).MP4', cid: 'vid-1' }),
        makeVideo({ fid: 'f2', name: 'jav20s8.com -googlewk.com (9).MOV', cid: 'vid-1' }),
        makeVideo({ fid: 'f3', name: 'jav20s8.com -googlewk.com (8).MP4', cid: 'vid-2' }),
        makeVideo({ fid: 'f4', name: 'jav20s8.com -googlewk.com (50).MOV', cid: 'vid-2' }),
      ],
      new Map(),
      {},
      {
        folderNameLookup: cid => folderPaths[cid as keyof typeof folderPaths]?.name,
        folderPathLookup: cid => folderPaths[cid as keyof typeof folderPaths],
      },
    )

    expect(entries).toHaveLength(1)
    expect(entries[0]?.mediaKey).toBe('collection:col-1')
    expect(entries[0]?.kind).toBe('collection')
    expect(entries[0]?.meta?.title).toBe(collectionName)
    expect(entries[0]?.files.map(file => file.fid).sort()).toEqual(['f1', 'f2', 'f3', 'f4'])
  })

  it('系统根目录或云下载下的「视频」目录不会误聚合成合集', () => {
    const folderPaths = {
      'root-video': {
        name: '视频',
        fullPath: '根目录 / 视频',
        ancestorCids: ['0', 'root-video'],
      },
      'dl-video': {
        name: '视频',
        fullPath: '根目录 / 云下载 / 视频',
        ancestorCids: ['0', 'dl', 'dl-video'],
      },
    }

    const entries = aggregateLibraryEntries(
      [
        makeVideo({ fid: 'r1', name: 'clip-a.mp4', cid: 'root-video' }),
        makeVideo({ fid: 'r2', name: 'clip-b.mp4', cid: 'root-video' }),
        makeVideo({ fid: 'd1', name: 'clip-c.mp4', cid: 'dl-video' }),
        makeVideo({ fid: 'd2', name: 'clip-d.mp4', cid: 'dl-video' }),
      ],
      new Map(),
      {},
      {
        folderNameLookup: cid => folderPaths[cid as keyof typeof folderPaths]?.name,
        folderPathLookup: cid => folderPaths[cid as keyof typeof folderPaths],
      },
    )

    expect(entries).toHaveLength(4)
    expect(entries.every(item => item.kind !== 'collection')).toBe(true)
  })

  it('将外层合集目录加入 ungroupedCids 后会拆分为独立视频', () => {
    const folderPaths = {
      'vid-1': {
        name: '视频',
        fullPath: '根目录 / 某合集 / 视频',
        ancestorCids: ['0', 'col-1', 'vid-1'],
      },
    }

    const entries = aggregateLibraryEntries(
      [
        makeVideo({ fid: 'f1', name: 'jav20s8.com -googlewk.com (9).MP4', cid: 'vid-1' }),
        makeVideo({ fid: 'f2', name: 'jav20s8.com -googlewk.com (8).MP4', cid: 'vid-1' }),
      ],
      new Map(),
      {},
      {
        ungroupedCids: new Set(['col-1']),
        folderNameLookup: cid => folderPaths[cid as keyof typeof folderPaths]?.name,
        folderPathLookup: cid => folderPaths[cid as keyof typeof folderPaths],
      },
    )

    expect(entries).toHaveLength(2)
    expect(entries.every(item => item.kind !== 'collection')).toBe(true)
  })
})

describe('aggregateLibraryEntries 文件夹规则与标签向下继承', () => {
  it('applies folderRules ignore & forced collection with metadata, and inherits ancestor folderLabels', () => {
    const folderPaths = {
      ignoredRoot: { name: '待忽略目录', ancestorCids: ['0', 'ignoredRoot'] },
      ignoredChild: { name: '子目录', ancestorCids: ['0', 'ignoredRoot', 'ignoredChild'] },
      colRoot: { name: '混杂合集', ancestorCids: ['0', 'colRoot'] },
      avRoot: { name: '流出精选', ancestorCids: ['0', 'avRoot'] },
      avSub: { name: '单部目录', ancestorCids: ['0', 'avRoot', 'avSub'] },
    }

    const entries = aggregateLibraryEntries(
      [
        makeVideo({ fid: 'ign-1', name: 'SSIS-001.mp4', cid: 'ignoredChild' }),
        makeVideo({ fid: 'col-1', name: '花絮A.mp4', cid: 'colRoot' }),
        makeVideo({ fid: 'col-2', name: 'SSIS-002.mp4', avNumber: 'SSIS-002', cid: 'colRoot' }),
        makeVideo({ fid: 'av-1', name: 'ABP-100.mp4', avNumber: 'ABP-100', cid: 'avSub' }),
      ],
      new Map(),
      {},
      {
        folderNameLookup: cid => folderPaths[cid as keyof typeof folderPaths]?.name,
        folderPathLookup: cid => folderPaths[cid as keyof typeof folderPaths],
        folderRules: {
          ignoredRoot: { mode: 'ignore' },
          colRoot: { mode: 'collection', title: '强归拢合集', overview: '备注简介', actor: '城先梨乃' },
        },
        folderLabels: {
          avRoot: [{ id: 'lbl-leaked', name: '流出' }],
          avSub: [{ id: 'lbl-4k', name: '4K' }],
        },
      },
    )

    expect(entries.some(e => e.files.some(f => f.fid === 'ign-1'))).toBe(false)

    const colEntry = entries.find(e => e.mediaKey === 'collection:colRoot')
    expect(colEntry).toBeDefined()
    expect(colEntry?.files.map(f => f.fid).sort()).toEqual(['col-1', 'col-2'])
    expect(colEntry?.meta?.title).toBe('强归拢合集')
    expect(colEntry?.meta?.overview).toBe('备注简介')
    expect(colEntry?.meta?.actors.map(a => a.name)).toContain('城先梨乃')

    const avEntry = entries.find(e => e.files.some(f => f.fid === 'av-1'))
    expect(avEntry).toBeDefined()
    expect(avEntry?.driveLabels.map(l => l.name)).toEqual(['流出', '4K'])
    expect(avEntry?.uncensoredKind).toBe('native')
  })
})
