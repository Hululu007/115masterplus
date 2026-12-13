// @vitest-environment jsdom

import type { UnifiedMediaMeta } from '@/utils/mediaIndex'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick } from 'vue'
import { useDataMovieInfo } from '../useDataMovieInfo'

const mockJavCacheGet = vi.fn()
const mockReadAllCachedJavMeta = vi.fn()
const mockCinemaCacheGet = vi.fn()

vi.mock('@/utils/cache/javCache', () => ({
  javCache: {
    get: (...args: unknown[]) => mockJavCacheGet(...args),
  },
}))

vi.mock('@/utils/actressFaceDB', () => ({
  actressFaceDB: {
    init: vi.fn().mockResolvedValue(undefined),
    findActress: vi.fn().mockResolvedValue(null),
  },
}))

vi.mock('@/utils/mediaIndex', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/mediaIndex')>()
  return {
    ...actual,
    readAllCachedJavMeta: (...args: unknown[]) => mockReadAllCachedJavMeta(...args),
    cinemaCache: {
      get: (...args: unknown[]) => mockCinemaCacheGet(...args),
    },
  }
})

const apps: ReturnType<typeof createApp>[] = []

function mountHook() {
  let hook!: ReturnType<typeof useDataMovieInfo>
  const Host = defineComponent({
    setup() {
      hook = useDataMovieInfo()
      return () => null
    },
  })
  const el = document.createElement('div')
  document.body.appendChild(el)
  const app = createApp(Host)
  app.mount(el)
  apps.push(app)
  return hook
}

async function flushAsync() {
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('useDataMovieInfo（仅使用本地详情页与缓存数据）', () => {
  afterEach(() => {
    apps.splice(0).forEach(app => app.unmount())
    document.body.innerHTML = ''
    vi.clearAllMocks()
  })

  it('传入影视库详情 meta 时直接使用，不访问缓存或网络', async () => {
    const hook = mountHook()
    const detailMeta: UnifiedMediaMeta = {
      mediaKey: 'jav:SSIS-001',
      kind: 'jav',
      externalId: 'SSIS-001',
      title: '测试影片标题',
      directors: ['导演A'],
      actors: [{ name: '演员A' }],
      genres: ['剧情'],
      source: 'Fusion',
      updatedAt: 1,
    }

    hook.loadLibraryMeta({ meta: detailMeta, avNumber: 'SSIS-001' })
    await flushAsync()

    expect(hook.libraryMetaState.state.value).toEqual(detailMeta)
    expect(hook.libraryMetaState.error.value).toBeUndefined()
    expect(mockJavCacheGet).not.toHaveBeenCalled()
    expect(mockReadAllCachedJavMeta).not.toHaveBeenCalled()
    expect(mockCinemaCacheGet).not.toHaveBeenCalled()
  })

  it('未传 meta 时从本地 javCache 读取对应番号元数据', async () => {
    const hook = mountHook()
    mockJavCacheGet.mockResolvedValueOnce({
      value: {
        avNumber: 'SSIS-002',
        title: '缓存影片标题',
        source: 'Fusion',
        actors: [{ name: '演员B' }],
      },
      updatedAt: 123,
    })

    hook.loadLibraryMeta({ avNumber: 'ssis-002' })
    await flushAsync()

    expect(mockJavCacheGet).toHaveBeenCalledWith('Fusion:SSIS-002')
    expect(hook.libraryMetaState.state.value?.externalId).toBe('SSIS-002')
    expect(hook.libraryMetaState.state.value?.title).toBe('缓存影片标题')
    expect(hook.libraryMetaState.error.value).toBeUndefined()
  })

  it('本地无任何缓存时返回 null 且不产生请求错误', async () => {
    const hook = mountHook()
    mockJavCacheGet.mockResolvedValueOnce(null)
    mockReadAllCachedJavMeta.mockResolvedValueOnce(new Map())
    mockCinemaCacheGet.mockResolvedValueOnce(null)

    hook.loadLibraryMeta({ avNumber: 'MISS-999' })
    await flushAsync()

    expect(hook.libraryMetaState.state.value).toBeNull()
    expect(hook.libraryMetaState.error.value).toBeUndefined()
  })
})
