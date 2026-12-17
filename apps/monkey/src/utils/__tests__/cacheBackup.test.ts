import type { MarkerDoc } from '@/utils/markers/types'
import type { VideoIndexSnapshot } from '@/utils/superSearch/types'
import { describe, expect, it, vi } from 'vitest'

vi.mock('$', () => ({
  GM_getValue: vi.fn(() => ({})),
  GM_setValue: vi.fn(),
}))

vi.mock('@/utils/request/gmRequest', () => ({
  GMRequest: class {},
}))

vi.mock('@/utils/driveFolderPath', () => ({
  folderPathResolver: {
    reloadFromStorage: vi.fn(),
  },
}))

vi.mock('@/utils/mediaIndex/actorProfileFetcher', () => ({
  actorProfileCache: {
    storage: { iterate: vi.fn() },
    get: vi.fn(),
    set: vi.fn(),
  },
}))

vi.mock('@/utils/mediaIndex/cinemaScraper', () => ({
  cinemaCache: {
    storage: { iterate: vi.fn() },
    get: vi.fn(),
    set: vi.fn(),
  },
}))

vi.mock('@/utils/mediaIndex/videoIndexStore', () => ({
  customMediaCache: {
    storage: { iterate: vi.fn() },
    get: vi.fn(),
  },
  posterThumbCache: {
    storage: { iterate: vi.fn() },
    get: vi.fn(),
    set: vi.fn(),
  },
  scrapeMissCache: {
    storage: { iterate: vi.fn() },
    get: vi.fn(),
    set: vi.fn(),
  },
  saveCustomCover: vi.fn(),
  saveCustomAvatar: vi.fn(),
}))

const {
  CACHE_BACKUP_SCHEMA_VERSION,
  importCacheBackup,
  inspectBackupFile,
  mergeMarkerDocs,
  mergeVideoIndexSnapshots,
  parseCacheBackup,
  pickCacheArchiveSaveHandle,
  saveCacheArchiveToHandle,
  summarizeCacheBackup,
} = await import('../cacheBackup')

const {
  encodeBackupArchive,
  peekBackupArchive,
  readArchiveBlob,
} = await import('../cacheBackupArchive')

function makeSnapshot(partial: Partial<VideoIndexSnapshot> = {}): VideoIndexSnapshot {
  return {
    schemaVersion: 1,
    rootCids: ['0'],
    lastFullSyncAt: 1000,
    lastSyncAt: 1000,
    items: [],
    ...partial,
  }
}

describe('cacheBackup', () => {
  it('parseCacheBackup validates JSON, schemaVersion, and data object', () => {
    expect(() => parseCacheBackup('not-json')).toThrow('备份文件不是有效的 JSON 格式')
    expect(() => parseCacheBackup(JSON.stringify({ schemaVersion: 99, data: {} }))).toThrow('不支持的备份版本')
    expect(() => parseCacheBackup(JSON.stringify({ schemaVersion: 1 }))).toThrow('缺少 data 字段')

    const payload = parseCacheBackup(JSON.stringify({
      schemaVersion: CACHE_BACKUP_SCHEMA_VERSION,
      exportedAt: 12345,
      data: {
        videoIndex: makeSnapshot({ items: [{ fid: '1', cid: '0', pickCode: 'pc1', name: 'SSIS-001.mp4', avNumber: 'SSIS-001', size: 10, duration: 100, mtime: 500 }] }),
        javMeta: { 'SSIS-001': { avNumber: 'SSIS-001', title: 'Test' } },
      },
    }))

    expect(summarizeCacheBackup(payload)).toEqual({
      videoCount: 1,
      javMetaCount: 1,
      cinemaMetaCount: 0,
      scrapeMissCount: 0,
      actorWorksCount: 0,
      actorProfileCount: 0,
      markerDocCount: 0,
      folderPathCount: 0,
      hasUserSettings: false,
      libraryPrefCount: 0,
      customCoverCount: 0,
      customAvatarCount: 0,
      posterThumbCount: 0,
    })
  })

  it('mergeVideoIndexSnapshots unions items and prefers newer snapshot on fid conflict', () => {
    const local = makeSnapshot({
      rootCids: ['0'],
      lastFullSyncAt: 1000,
      lastSyncAt: 1500,
      items: [
        { fid: '1', cid: '0', pickCode: 'pc1', name: 'OLD.mp4', avNumber: null, size: 100, duration: 60, mtime: 100 },
        { fid: '2', cid: '0', pickCode: 'pc2', name: 'LOCAL.mp4', avNumber: null, size: 200, duration: 60, mtime: 300 },
      ],
    })
    const incoming = makeSnapshot({
      rootCids: ['0', '99'],
      lastFullSyncAt: 1200,
      lastSyncAt: 2000,
      items: [
        { fid: '1', cid: '0', pickCode: 'pc1', name: 'NEW.mp4', avNumber: null, size: 100, duration: 60, mtime: 400 },
        { fid: '3', cid: '99', pickCode: 'pc3', name: 'INCOMING.mp4', avNumber: null, size: 300, duration: 60, mtime: 200 },
      ],
    })

    const merged = mergeVideoIndexSnapshots(local, incoming, 'merge')
    expect(merged.rootCids).toEqual(['0', '99'])
    expect(merged.lastSyncAt).toBe(2000)
    expect(merged.items.map(i => `${i.fid}:${i.name}`)).toEqual([
      '1:NEW.mp4',
      '2:LOCAL.mp4',
      '3:INCOMING.mp4',
    ])
  })

  it('mergeMarkerDocs merges markers by id and keeps newer updatedAt', () => {
    const local: MarkerDoc = {
      v: 1,
      pickCode: 'pc1',
      fileId: 'f1',
      fileName: 'SSIS-001.mp4',
      duration: 3600,
      updatedAt: 1000,
      markers: [
        { id: 'm1', time: 10, label: 'old', createdAt: 500, updatedAt: 500 },
        { id: 'm2', time: 20, label: 'local-only', createdAt: 600, updatedAt: 600 },
      ],
    }
    const incoming: MarkerDoc = {
      v: 1,
      pickCode: 'pc1',
      fileId: 'f1',
      fileName: 'SSIS-001.mp4',
      duration: 3600,
      updatedAt: 2000,
      markers: [
        { id: 'm1', time: 10, label: 'updated', createdAt: 500, updatedAt: 1500 },
        { id: 'm3', time: 30, label: 'incoming-only', createdAt: 700, updatedAt: 700 },
      ],
    }

    const merged = mergeMarkerDocs(local, incoming, 'merge')
    expect(merged.updatedAt).toBe(2000)
    expect(merged.markers.map(m => `${m.id}:${m.label}`)).toEqual([
      'm1:updated',
      'm2:local-only',
      'm3:incoming-only',
    ])
  })

  it('encodes and peeks .115bak archive with multiple binary blobs and inspects both formats', async () => {
    const thumbBytes = new Uint8Array([1, 2, 3, 4, 5])
    const avatarBytes = new Uint8Array([9, 8, 7, 6])
    const archive = await encodeBackupArchive(
      {
        exportedAt: 20261125,
        appVersion: '2.7.50',
        data: {
          cinemaMeta: {
            'movie:test:2024': {
              mediaKey: 'movie:test:2024',
              kind: 'movie',
              externalId: '123',
              title: 'Test Movie',
              directors: [],
              actors: [],
              genres: [],
              source: 'tmdb',
              updatedAt: 1000,
            },
          },
          scrapeMisses: {
            'jav:MISS001': {
              avNumber: 'MISS-001',
              missedAt: 1000,
              expiresAt: Date.now() + 60_000,
            },
          },
        },
      },
      [
        {
          kind: 'posterThumb',
          key: 'jav:SSIS001',
          blob: new Blob([thumbBytes], { type: 'image/webp' }),
        },
        {
          kind: 'customAvatar',
          key: 'actor:a',
          blob: new Blob([avatarBytes], { type: 'image/jpeg' }),
          sourceLabel: 'local',
          updatedAt: 1234,
        },
      ],
      { compress: false },
    )

    const { manifest, blobSectionOffset } = await peekBackupArchive<{ cinemaMeta?: Record<string, unknown> }>(archive)
    expect(manifest.schemaVersion).toBe(2)
    expect(manifest.blobs).toHaveLength(2)
    expect(manifest.data.cinemaMeta).toHaveProperty('movie:test:2024')

    const extractedThumb = new Uint8Array(
      await readArchiveBlob(archive, blobSectionOffset, manifest.blobs[0]).arrayBuffer(),
    )
    const extractedAvatar = new Uint8Array(
      await readArchiveBlob(archive, blobSectionOffset, manifest.blobs[1]).arrayBuffer(),
    )
    expect(Array.from(extractedThumb)).toEqual(Array.from(thumbBytes))
    expect(Array.from(extractedAvatar)).toEqual(Array.from(avatarBytes))

    const inspectedArchive = await inspectBackupFile(archive)
    expect(inspectedArchive.format).toBe('archive')
    expect(inspectedArchive.stats.cinemaMetaCount).toBe(1)
    expect(inspectedArchive.stats.scrapeMissCount).toBe(1)
    expect(inspectedArchive.stats.posterThumbCount).toBe(1)
    expect(inspectedArchive.stats.customAvatarCount).toBe(1)

    const legacyJsonBlob = new Blob([JSON.stringify({
      schemaVersion: 1,
      exportedAt: 1000,
      data: { javMeta: { 'SSIS-001': { avNumber: 'SSIS-001', title: 'Legacy' } } },
    })], { type: 'application/json' })
    const inspectedJson = await inspectBackupFile(legacyJsonBlob)
    expect(inspectedJson.format).toBe('json')
    expect(inspectedJson.stats.javMetaCount).toBe(1)
  })

  it('merges non-junk whitelist losslessly when importing libraryPrefs in merge mode', async () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
    })

    const key = '115Master_library_non_junk_whitelist_v1'
    localStorage.setItem(key, JSON.stringify({
      files: { f1: { fid: 'f1', cid: 'c1', name: 'local.mp4', addedAt: 100 } },
      folders: { c1: { cid: 'c1', name: '本地目录', path: '根目录 / 本地目录', addedAt: 100 } },
    }))

    try {
      await importCacheBackup({
        schemaVersion: 1,
        exportedAt: 2000,
        data: {
          libraryPrefs: {
            [key]: JSON.stringify({
              files: { f2: { fid: 'f2', cid: 'c2', name: 'remote.mp4', addedAt: 200 } },
              folders: { c2: { cid: 'c2', name: '远端目录', path: '根目录 / 远端目录', addedAt: 200 } },
            }),
          },
        },
      }, { mode: 'merge' })

      const merged = JSON.parse(localStorage.getItem(key) || '{}') as {
        files: Record<string, unknown>
        folders: Record<string, unknown>
      }
      expect(Object.keys(merged.files).sort()).toEqual(['f1', 'f2'])
      expect(Object.keys(merged.folders).sort()).toEqual(['c1', 'c2'])
    }
    finally {
      vi.unstubAllGlobals()
    }
  })

  it('pickCacheArchiveSaveHandle handles picked, AbortError cancelled, missing API, and SecurityError', async () => {
    const mockHandle = {
      name: 'custom-backup.115bak',
      createWritable: vi.fn(),
    }
    const showSaveFilePicker = vi.fn().mockResolvedValue(mockHandle)
    const picked = await pickCacheArchiveSaveHandle('default.115bak', { showSaveFilePicker })
    expect(picked).toEqual({ status: 'picked', handle: mockHandle })
    expect(showSaveFilePicker).toHaveBeenCalledWith({
      suggestedName: 'default.115bak',
      types: [
        {
          description: '115master 缓存备份归档 (.115bak)',
          accept: { 'application/octet-stream': ['.115bak'] },
        },
      ],
    })

    const abortErr = Object.assign(new Error('User cancelled'), { name: 'AbortError' })
    const cancelled = await pickCacheArchiveSaveHandle('default.115bak', {
      showSaveFilePicker: vi.fn().mockRejectedValue(abortErr),
    })
    expect(cancelled).toEqual({ status: 'cancelled' })

    const unsupportedMissing = await pickCacheArchiveSaveHandle('default.115bak', {})
    expect(unsupportedMissing).toEqual({ status: 'unsupported' })

    const secErr = Object.assign(new Error('Cross-origin blocked'), { name: 'SecurityError' })
    const unsupportedSecurity = await pickCacheArchiveSaveHandle('default.115bak', {
      showSaveFilePicker: vi.fn().mockRejectedValue(secErr),
    })
    expect(unsupportedSecurity).toEqual({ status: 'unsupported' })
  })

  it('saveCacheArchiveToHandle writes blob and aborts writable on error', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    const close = vi.fn().mockResolvedValue(undefined)
    const abort = vi.fn().mockResolvedValue(undefined)
    const blob = new Blob(['test-archive'], { type: 'application/octet-stream' })

    const result = await saveCacheArchiveToHandle(
      {
        name: 'chosen.115bak',
        createWritable: async () => ({ write, close, abort }),
      },
      blob,
      'fallback.115bak',
    )
    expect(result).toEqual({ filename: 'chosen.115bak', sizeBytes: blob.size })
    expect(write).toHaveBeenCalledWith(blob)
    expect(close).toHaveBeenCalledTimes(1)
    expect(abort).not.toHaveBeenCalled()

    const failWrite = vi.fn().mockRejectedValue(new Error('disk full'))
    const failAbort = vi.fn().mockResolvedValue(undefined)
    await expect(saveCacheArchiveToHandle(
      {
        name: 'chosen.115bak',
        createWritable: async () => ({ write: failWrite, close, abort: failAbort }),
      },
      blob,
      'fallback.115bak',
    )).rejects.toThrow('disk full')
    expect(failAbort).toHaveBeenCalledTimes(1)
  })
})
