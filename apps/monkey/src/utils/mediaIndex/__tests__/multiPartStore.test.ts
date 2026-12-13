import { describe, expect, it } from 'vitest'
import {
  isExactConfirmedMultiPartFiles,
  sanitizeManualMultiPartMap,
  sanitizeManualNotMultiPartKeys,
  splitMultiPartFiles,
} from '../multiPartStore'

describe('multiPartStore', () => {
  it('sanitizes map by trimming, deduplicating fids, and requiring at least 2 files', () => {
    expect(sanitizeManualMultiPartMap({
      ' jav:ABC001 ': [' f1 ', 'f2', 'f1', ''],
      'jav:ONE': ['f1'],
      '': ['f1', 'f2'],
      'jav:BAD': 'not-an-array',
    })).toEqual({
      'jav:ABC001': ['f1', 'f2'],
    })
  })

  it('matches only when every file belongs to confirmed fids and SHA1 is not uniform', () => {
    const f1 = { fid: 'f1', sha1: 'aaa' }
    const f2 = { fid: 'f2', sha1: 'bbb' }
    const f3 = { fid: 'f3', sha1: 'ccc' }

    expect(isExactConfirmedMultiPartFiles([f1, f2], ['f1', 'f2'])).toBe(true)
    expect(isExactConfirmedMultiPartFiles([f1, f2, f3], ['f1', 'f2'])).toBe(false)
    expect(isExactConfirmedMultiPartFiles([f1, { fid: 'f2', sha1: 'AAA' }], ['f1', 'f2'])).toBe(false)
    expect(isExactConfirmedMultiPartFiles([f1], ['f1', 'f2'])).toBe(false)
  })

  it('splits confirmed files in saved order and isolates newly added unconfirmed files', () => {
    const files = [
      { fid: 'f3', name: 'new.mp4' },
      { fid: 'f2', name: 'part2.mp4' },
      { fid: 'f1', name: 'part1.mp4' },
    ]
    const result = splitMultiPartFiles(files, ['f1', 'f2'])
    expect(result.confirmed.map(f => f.fid)).toEqual(['f1', 'f2'])
    expect(result.unconfirmed.map(f => f.fid)).toEqual(['f3'])
  })

  it('sanitizes manual not-multi-part keys by trimming and deduplicating', () => {
    expect(sanitizeManualNotMultiPartKeys([' jav:A ', '', 'jav:A', 'jav:B', 123])).toEqual(['jav:A', 'jav:B'])
    expect(sanitizeManualNotMultiPartKeys('invalid')).toEqual([])
  })
})
