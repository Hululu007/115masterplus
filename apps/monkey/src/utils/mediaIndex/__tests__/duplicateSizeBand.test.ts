import type { LibraryFileItem } from '../types'
import { describe, expect, it } from 'vitest'
import { scoreEntryFilesForDedupe, scoreFileForKeep, sizeBandDistance } from '../duplicateScoring'

const GB = 1024 ** 3
const base = { name: 'a.mp4', duration: 0, mtime: 0, starred: false, labels: [] }

describe('智能保留体积区间（1–8GB）', () => {
  it('区间内距离为 0，区间外越远越大', () => {
    expect(sizeBandDistance(1 * GB)).toBe(0)
    expect(sizeBandDistance(8 * GB)).toBe(0)
    expect(sizeBandDistance(0.2 * GB)).toBeGreaterThan(sizeBandDistance(0.9 * GB))
    expect(sizeBandDistance(30 * GB)).toBeGreaterThan(sizeBandDistance(9 * GB))
  })

  it('区间内评分高于过小与过大', () => {
    const mid = scoreFileForKeep({ ...base, size: 2 * GB }).score
    expect(mid).toBeGreaterThan(scoreFileForKeep({ ...base, size: 0.2 * GB }).score)
    expect(mid).toBeGreaterThan(scoreFileForKeep({ ...base, size: 30 * GB }).score)
  })

  it('默认评分下较新且更接近 1–8GB 的版本优于超大型旧版 [4K] 文件', () => {
    const newer: LibraryFileItem = {
      fid: 'f-new',
      cid: 'c1',
      pickCode: 'pc-new',
      name: 'URE-103.mp4',
      size: Math.round(12.63 * GB),
      duration: 13134,
      mtime: Math.floor(Date.parse('2026-12-13T19:00:00+08:00') / 1000),
      starred: false,
      labels: [],
    }
    const older4k: LibraryFileItem = {
      fid: 'f-old',
      cid: 'c2',
      pickCode: 'pc-old',
      name: 'URE103.[4K].mkv',
      size: Math.round(35.71 * GB),
      duration: 13134,
      mtime: Math.floor(Date.parse('2024-03-12T00:25:00+08:00') / 1000),
      starred: false,
      labels: [],
    }

    const scored = scoreEntryFilesForDedupe([newer, older4k])
    expect(scored[0]?.file.fid).toBe('f-new')
    expect(scored[0]?.recommendedKeep).toBe(true)
    expect(scored[1]?.file.fid).toBe('f-old')
    expect(scored[1]?.recommendedKeep).toBe(false)
  })

  it('较新的入库时间在评分中具有有效区分度', () => {
    const oldTime = Math.floor(Date.parse('2024-03-12T00:25:00+08:00') / 1000)
    const newTime = Math.floor(Date.parse('2026-12-13T19:00:00+08:00') / 1000)

    const older = scoreFileForKeep({ ...base, size: 12 * GB, mtime: oldTime }).score
    const newer = scoreFileForKeep({ ...base, size: 12 * GB, mtime: newTime }).score

    expect(newer).toBeGreaterThan(older)
  })

  it('同在 1–8GB 区间内，默认保留最新入库版本（259LUXU-971 场景优先于旧版星标）', () => {
    const v1: LibraryFileItem = {
      fid: 'luxu-1',
      cid: 'c1',
      pickCode: 'pc-1',
      name: '259LUXU-971.mp4',
      size: Math.round(2.62 * GB),
      duration: 4183,
      mtime: Math.floor(Date.parse('2026-12-14T02:22:00+08:00') / 1000),
      starred: false,
      labels: [],
    }
    const v2: LibraryFileItem = {
      fid: 'luxu-2',
      cid: 'c2',
      pickCode: 'pc-2',
      name: '259LUXU-971.mp4',
      size: Math.round(3.05 * GB),
      duration: 4183,
      mtime: Math.floor(Date.parse('2022-12-25T02:22:00+08:00') / 1000),
      starred: false,
      labels: [],
    }
    const v3: LibraryFileItem = {
      fid: 'luxu-3',
      cid: 'c3',
      pickCode: 'pc-3',
      name: '259LUXU-971.mp4',
      size: Math.round(4.2 * GB),
      duration: 4177,
      mtime: Math.floor(Date.parse('2018-07-17T21:50:00+08:00') / 1000),
      starred: true,
      labels: [],
    }

    const scored = scoreEntryFilesForDedupe([v3, v2, v1])
    expect(scored[0]?.file.fid).toBe('luxu-1')
    expect(scored[0]?.recommendedKeep).toBe(true)
    expect(scored[0]?.keepReasons).toContain('最新入库')
    expect(scored[1]?.file.fid).toBe('luxu-2')
    expect(scored[1]?.recommendedKeep).toBe(false)
    expect(scored[2]?.file.fid).toBe('luxu-3')
    expect(scored[2]?.recommendedKeep).toBe(false)
  })
})
