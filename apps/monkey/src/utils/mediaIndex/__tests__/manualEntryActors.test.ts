import type { LibraryEntry } from '../types'
import { describe, expect, it } from 'vitest'
import {
  addManualEntryActors,
  applyManualEntryActors,
  removeManualEntryActor,
  sanitizeManualEntryActorsMap,
} from '../manualEntryActorsStore'

function makeEntry(overrides: Partial<LibraryEntry> = {}): LibraryEntry {
  return {
    mediaKey: 'jav:SSIS001',
    kind: 'jav',
    externalId: 'SSIS-001',
    meta: {
      mediaKey: 'jav:SSIS001',
      kind: 'jav',
      externalId: 'SSIS-001',
      title: 'Test Movie',
      directors: [],
      actors: [{ name: '三上悠亜' }],
      genres: [],
      source: 'JavBus',
      updatedAt: 1000,
    },
    files: [{
      fid: 'f1',
      cid: 'c1',
      pickCode: 'pc1',
      name: 'SSIS-001.mp4',
      size: 1000,
      duration: 3600,
      mtime: 1000,
    }],
    latestMtime: 1000,
    markerCount: 0,
    totalSize: 1000,
    maxDuration: 3600,
    starred: false,
    driveLabels: [],
    ...overrides,
  }
}

describe('manualEntryActorsStore', () => {
  it('sanitizes invalid entries and deduplicates actor names', () => {
    const cleaned = sanitizeManualEntryActorsMap({
      'jav:SSIS001': [' 葵つかさ ', '葵つかさ', '', '   '],
      'jav:EMPTY': ['', '   '],
      'jav:BAD': 'not-an-array',
    })
    expect(cleaned).toEqual({
      'jav:SSIS001': ['葵つかさ'],
    })
  })

  it('adds and removes manual actors per mediaKey', () => {
    const { nextMap, added } = addManualEntryActors({}, 'jav:SSIS001', ['葵つかさ', '河北彩花', '葵つかさ'])
    expect(added).toEqual(['葵つかさ', '河北彩花'])
    expect(nextMap).toEqual({
      'jav:SSIS001': ['葵つかさ', '河北彩花'],
    })

    const afterRemove = removeManualEntryActor(nextMap, 'jav:SSIS001', '葵つかさ')
    expect(afterRemove.removed).toBe(true)
    expect(afterRemove.nextMap).toEqual({
      'jav:SSIS001': ['河北彩花'],
    })

    const afterClear = removeManualEntryActor(afterRemove.nextMap, 'jav:SSIS001', '河北彩花')
    expect(afterClear.removed).toBe(true)
    expect(afterClear.nextMap).toEqual({})
  })

  it('merges manual actors into existing metadata without duplicating scraped actors', () => {
    const entry = makeEntry()
    const applied = applyManualEntryActors([entry], {
      'jav:SSIS001': ['三上悠亜', '葵つかさ'],
    })
    expect(applied[0]?.meta?.actors.map(a => a.name)).toEqual(['三上悠亜', '葵つかさ'])
    // Does not mutate original entry
    expect(entry.meta?.actors.map(a => a.name)).toEqual(['三上悠亜'])
  })

  it('creates minimal metadata when adding actors to unscraped entries', () => {
    const unscraped = makeEntry({ meta: null })
    const applied = applyManualEntryActors([unscraped], {
      'jav:SSIS001': ['葵つかさ'],
    })
    expect(applied[0]?.meta?.source).toBe('manual')
    expect(applied[0]?.meta?.actors).toEqual([{ name: '葵つかさ' }])
    expect(applied[0]?.meta?.title).toBe('SSIS-001')
  })
})
