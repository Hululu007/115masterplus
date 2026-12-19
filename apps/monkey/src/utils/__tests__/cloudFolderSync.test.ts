// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  files: new Map<string, Array<{ cid: string, n: string }>>(),
  descs: new Map<string, string>(),
  nextCid: 9000,
}))

vi.mock('@/utils/drive115Instance', () => ({
  drive115: {
    file: {
      getFilesWithFallback: vi.fn(async ({ cid }: { cid: string }) => ({
        state: true,
        data: mockState.files.get(cid) ?? [],
      })),
      addFolder: vi.fn(async ({ pid, cname }: { pid: string, cname: string }) => {
        const cid = String(mockState.nextCid++)
        const list = mockState.files.get(pid) ?? []
        list.push({ cid, n: cname })
        mockState.files.set(pid, list)
        return { state: true, cid }
      }),
      getFileDesc: vi.fn(async ({ file_id }: { file_id: string }) => ({
        state: true,
        desc: mockState.descs.get(file_id) ?? '',
      })),
      setFileDesc: vi.fn(async ({ file_id, file_desc }: { file_id: string, file_desc: string }) => {
        mockState.descs.set(file_id, file_desc)
        return { state: true }
      }),
    },
  },
}))

const {
  CLOUD_SYNC_CHUNK_MAX_LEN,
  decodeSyncPayloadFromChunks,
  encodeSyncPayloadChunks,
  pullCloudFolderSync,
  pushCloudFolderSync,
} = await import('../cloudFolderSync')

describe('cloudFolderSync', () => {
  const storage = new Map<string, string>()

  beforeEach(() => {
    storage.clear()
    mockState.files.clear()
    mockState.descs.clear()
    mockState.nextCid = 9000
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, val: string) => storage.set(key, val),
      removeItem: (key: string) => storage.delete(key),
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('splits large payloads into <= 1800 char folder desc chunks and decodes them back', () => {
    const bigData = {
      items: Array.from({ length: 80 }, (_, idx) => ({
        id: `actor-${idx}`,
        name: `演员名称测试条目_${idx}_补充长度信息`,
      })),
    }

    const chunks = encodeSyncPayloadChunks('actors', bigData, 1700000000)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks[0].folderName).toBe('actors')
    expect(chunks[1].folderName).toBe('actors_p2')
    chunks.forEach((chunk) => {
      expect(chunk.desc.length).toBeLessThanOrEqual(CLOUD_SYNC_CHUNK_MAX_LEN)
    })

    const descMap = Object.fromEntries(chunks.map(c => [c.folderName, c.desc]))
    const decoded = decodeSyncPayloadFromChunks('actors', descMap)
    expect(decoded).toEqual({
      data: bigData,
      updatedAt: 1700000000,
    })
  })

  it('pushes local prefs to 115 folder descs and pulls/merges into another device', async () => {
    storage.set('115Master_library_favorite_actors', JSON.stringify(['actor-a']))
    storage.set('115Master_folder_rules_v1', JSON.stringify({
      c100: { mode: 'collection', notJunk: true, title: '测试合集' },
    }))

    const pushed = await pushCloudFolderSync()
    expect(pushed.syncedSlots).toBe(4)
    expect(pushed.chunkCount).toBeGreaterThanOrEqual(4)

    storage.clear()
    storage.set('115Master_library_favorite_actors', JSON.stringify(['actor-b']))

    const pulled = await pullCloudFolderSync('merge')
    expect(pulled.found).toBe(true)
    expect(pulled.summary.appliedSlots).toBe(4)
    expect(JSON.parse(storage.get('115Master_library_favorite_actors') ?? '[]')).toEqual(['actor-b', 'actor-a'])
    expect(JSON.parse(storage.get('115Master_folder_rules_v1') ?? '{}')).toMatchObject({
      c100: { mode: 'collection', notJunk: true, title: '测试合集' },
    })
  })
})
