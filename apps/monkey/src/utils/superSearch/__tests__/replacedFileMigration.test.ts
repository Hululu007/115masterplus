// @vitest-environment jsdom
import type { IndexedVideo } from '../types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MANUAL_COLLECTIONS_STORAGE_KEY } from '@/utils/mediaIndex/collectionStore'
import { MANUAL_ENTRY_ACTORS_STORAGE_KEY } from '@/utils/mediaIndex/manualEntryActorsStore'
import { MANUAL_AV_BINDINGS_STORAGE_KEY } from '@/utils/mediaIndex/manualMatchStore'
import { MEDIA_PLAYLISTS_STORAGE_KEY } from '@/utils/mediaIndex/playlistStore'
import { WATCH_HISTORY_STORAGE_KEY } from '@/utils/mediaIndex/watchHistoryStore'
import {
  applyPreservedMtimes,
  detectInPlaceReplacements,
  loadPreservedMtimeMap,
  migrateLocalDataForReplacedFiles,
  parseLedgerMigrationPairs,
  PRESERVED_MTIME_STORAGE_KEY,
} from '../replacedFileMigration'

function makeVideo(overrides: Partial<IndexedVideo> = {}): IndexedVideo {
  return {
    fid: '100',
    cid: 'dir1',
    pickCode: 'pc100',
    name: 'video.mp4',
    avNumber: null,
    size: 5_000_000_000,
    duration: 3600,
    mtime: 1_700_000_000,
    ...overrides,
  }
}

describe('replacedFileMigration', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('detectInPlaceReplacements 在 full 与 incremental 模式下识别同目录同名替换', () => {
    const prev = [
      makeVideo({ fid: 'old1', cid: 'c1', name: 'Karla.mp4', size: 4e9, duration: 3600, mtime: 1000 }),
      makeVideo({ fid: 'keep1', cid: 'c1', name: 'Keep.mp4', size: 1e9, duration: 1800, mtime: 900 }),
    ]
    const next = [
      makeVideo({ fid: 'new1', cid: 'c1', name: 'Karla.mp4', size: 1.5e9, duration: 3601, mtime: 5000 }),
      makeVideo({ fid: 'keep1', cid: 'c1', name: 'Keep.mp4', size: 1e9, duration: 1800, mtime: 900 }),
    ]

    const fullPairs = detectInPlaceReplacements(prev, next, { mode: 'full' })
    expect(fullPairs).toEqual([
      {
        oldFid: 'old1',
        newFid: 'new1',
        cid: 'c1',
        name: 'Karla.mp4',
        preservedMtime: 1000,
        oldPickCode: 'pc100',
        newPickCode: 'pc100',
      },
    ])

    const incPairs = detectInPlaceReplacements(prev, next, {
      mode: 'incremental',
      fetchedFids: new Set(['new1']),
    })
    expect(incPairs).toHaveLength(1)
    expect(incPairs[0]!.oldFid).toBe('old1')
    expect(incPairs[0]!.newFid).toBe('new1')
  })

  it('detectInPlaceReplacements 时长相差超过 5s 或存在同名歧义时不误判', () => {
    const prev = [
      makeVideo({ fid: 'old1', cid: 'c1', name: 'dup.mp4', duration: 3600, mtime: 1000 }),
      makeVideo({ fid: 'old2', cid: 'c1', name: 'diff.mp4', duration: 3600, mtime: 1000 }),
    ]
    const next = [
      makeVideo({ fid: 'new1', cid: 'c1', name: 'dup.mp4', duration: 3600, mtime: 5000 }),
      makeVideo({ fid: 'new2', cid: 'c1', name: 'dup.mp4', duration: 3600, mtime: 5001 }),
      makeVideo({ fid: 'new3', cid: 'c1', name: 'diff.mp4', duration: 1200, mtime: 5002 }),
    ]
    expect(detectInPlaceReplacements(prev, next, { mode: 'full' })).toEqual([])
  })

  it('parseLedgerMigrationPairs 支持解析完整 ledger.json 与精简 migrations JSON', () => {
    const fullLedger = {
      entries: {
        old1: { fid: 'old1', newFid: 'new1', cid: 'c1', name: 'A.mp4', utime: 1700000100, status: 'replaced' },
        pend: { fid: 'pend', cid: 'c1', name: 'B.mp4', utime: 1700000200, status: 'pending' },
      },
    }
    expect(parseLedgerMigrationPairs(fullLedger)).toEqual([
      { oldFid: 'old1', newFid: 'new1', cid: 'c1', name: 'A.mp4', preservedMtime: 1700000100 },
    ])

    const compact = {
      schemaVersion: 1,
      migrations: [
        { oldFid: 'old2', newFid: 'new2', utime: 1700000200000 },
      ],
    }
    expect(parseLedgerMigrationPairs(compact)).toEqual([
      { oldFid: 'old2', newFid: 'new2', preservedMtime: 1700000200 },
    ])
  })

  it('migrateLocalDataForReplacedFiles 持久化 preservedMtime 并迁移全部 localStorage 数据，applyPreservedMtimes 还原排序时间', async () => {
    localStorage.setItem(MANUAL_AV_BINDINGS_STORAGE_KEY, JSON.stringify({
      'file:old1': 'SSIS-001',
      'sec:s1:file:old1': 'SSIS-002',
    }))
    localStorage.setItem(MANUAL_ENTRY_ACTORS_STORAGE_KEY, JSON.stringify({
      'file:old1': ['Karla Kush'],
    }))
    localStorage.setItem(MEDIA_PLAYLISTS_STORAGE_KEY, JSON.stringify([
      { id: 'p1', items: [{ mediaKey: 'file:old1', fids: ['old1'] }] },
    ]))
    localStorage.setItem(MANUAL_COLLECTIONS_STORAGE_KEY, JSON.stringify([
      { id: 'col1', fids: ['old1', 'other'] },
    ]))
    localStorage.setItem(WATCH_HISTORY_STORAGE_KEY, JSON.stringify([
      { fid: 'old1', pickCode: 'oldPc', watchedAt: 123 },
    ]))

    const summary = await migrateLocalDataForReplacedFiles([
      { oldFid: 'old1', newFid: 'new1', preservedMtime: 1500, newPickCode: 'newPc' },
    ])

    expect(summary.migratedPairsCount).toBe(1)
    expect(summary.preservedMtimeCount).toBe(1)
    expect(summary.migratedLocalKeysCount).toBe(7)

    expect(loadPreservedMtimeMap()).toEqual({ new1: 1500 })
    expect(JSON.parse(localStorage.getItem(MANUAL_AV_BINDINGS_STORAGE_KEY)!)).toEqual({
      'file:new1': 'SSIS-001',
      'sec:s1:file:new1': 'SSIS-002',
    })
    expect(JSON.parse(localStorage.getItem(MANUAL_ENTRY_ACTORS_STORAGE_KEY)!)).toEqual({
      'file:new1': ['Karla Kush'],
    })
    expect(JSON.parse(localStorage.getItem(MEDIA_PLAYLISTS_STORAGE_KEY)!)[0].items[0]).toEqual({
      mediaKey: 'file:new1',
      fids: ['new1'],
    })
    expect(JSON.parse(localStorage.getItem(MANUAL_COLLECTIONS_STORAGE_KEY)!)[0].fids).toEqual(['new1', 'other'])
    expect(JSON.parse(localStorage.getItem(WATCH_HISTORY_STORAGE_KEY)!)[0]).toEqual({
      fid: 'new1',
      pickCode: 'newPc',
      watchedAt: 123,
    })

    const applied = applyPreservedMtimes([
      makeVideo({ fid: 'new1', mtime: 9999 }),
      makeVideo({ fid: 'other', mtime: 3000 }),
    ], JSON.parse(localStorage.getItem(PRESERVED_MTIME_STORAGE_KEY)!))
    expect(applied[0]!.mtime).toBe(1500)
    expect(applied[1]!.mtime).toBe(3000)
  })
})
