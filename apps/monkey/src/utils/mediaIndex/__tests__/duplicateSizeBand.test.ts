import { describe, expect, it } from 'vitest'
import { scoreFileForKeep, sizeBandDistance } from '../duplicateScoring'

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
})
