import { describe, expect, it } from 'vitest'
import {
  addSearchHistoryItem,
  filterSearchHistory,
  normalizeSearchHistoryTerm,
  removeSearchHistoryItem,
  shouldAutoRecordSearchTerm,
} from '../searchHistory'

describe('library search history helpers', () => {
  it('normalizes whitespace and ignores empty terms', () => {
    expect(normalizeSearchHistoryTerm('   SSIS-001   ')).toBe('SSIS-001')
    expect(normalizeSearchHistoryTerm('三上   悠亚\t 无码')).toBe('三上 悠亚 无码')
    expect(normalizeSearchHistoryTerm('   ')).toBe('')

    expect(addSearchHistoryItem(['SSIS-001'], '   ')).toEqual(['SSIS-001'])
  })

  it('deduplicates case-insensitively, promotes to top, and truncates to limit', () => {
    const initial = ['SSIS-001', 'IPX-100', '三上悠亚']
    expect(addSearchHistoryItem(initial, 'ssis-001')).toEqual(['ssis-001', 'IPX-100', '三上悠亚'])

    const capped = addSearchHistoryItem(['A', 'B', 'C'], 'D', 3)
    expect(capped).toEqual(['D', 'A', 'B'])
  })

  it('removes a single item case-insensitively', () => {
    expect(removeSearchHistoryItem(['SSIS-001', 'IPX-100'], 'ssis-001')).toEqual(['IPX-100'])
    expect(removeSearchHistoryItem(['SSIS-001', 'IPX-100'], '   ')).toEqual(['SSIS-001', 'IPX-100'])
  })

  it('filters history by substring and excludes exact match when query is non-empty', () => {
    const list = ['SSIS-001', 'SSIS-002', 'IPX-100', '三上悠亚 无码']
    expect(filterSearchHistory(list, '')).toEqual(list)
    expect(filterSearchHistory(list, 'ssis')).toEqual(['SSIS-001', 'SSIS-002'])
    expect(filterSearchHistory(list, 'ssis-001')).toEqual([])
    expect(filterSearchHistory(list, '三上')).toEqual(['三上悠亚 无码'])
  })

  it('checks auto-record threshold for ASCII and CJK characters', () => {
    expect(shouldAutoRecordSearchTerm('')).toBe(false)
    expect(shouldAutoRecordSearchTerm('a')).toBe(false)
    expect(shouldAutoRecordSearchTerm('ab')).toBe(true)
    expect(shouldAutoRecordSearchTerm('神')).toBe(true)
  })
})
