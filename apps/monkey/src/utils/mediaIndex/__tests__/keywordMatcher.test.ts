import type { LibraryEntry } from '../types'
import { describe, expect, it } from 'vitest'
import { createKeywordMatcher } from '../libraryEntrySorting'

function entry(actors: string[], title = 'T'): LibraryEntry {
  return {
    mediaKey: 'jav:X',
    externalId: 'ABP-001',
    files: [],
    driveLabels: [],
    meta: { title, actors: actors.map(name => ({ name })), genres: [], directors: [] },
  } as unknown as LibraryEntry
}

describe('多演员合作关键词匹配', () => {
  it('两个演员模糊命中同一作品', () => {
    const m = createKeywordMatcher('三上 波多')
    expect(m(entry(['三上悠亚', '波多野结衣']))).toBe(true)
    expect(m(entry(['三上悠亚']))).toBe(false)
    expect(m(entry(['波多野结衣']))).toBe(false)
  })

  it('两个词只命中同一演员时不算合作', () => {
    const m = createKeywordMatcher('三上 悠亚')
    expect(m(entry(['三上悠亚']))).toBe(false)
    expect(m(entry(['三上悠亚', '桥本有菜']))).toBe(false)
  })

  it('演员 + 其他字段（如番号）可组合', () => {
    const m = createKeywordMatcher('三上 ABP')
    expect(m(entry(['三上悠亚']))).toBe(true)
  })

  it('整串短语命中保持兼容', () => {
    const m = createKeywordMatcher('hello world')
    expect(m(entry([], 'Hello World'))).toBe(true)
  })
})
