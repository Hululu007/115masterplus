import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildCompactLibraryIndexPayload,
  buildMcpProtocolLaunchUrl,
  fetchReplacedMigrationsFromMcpBridge,
  pushCookieToMcpBridge,
} from '../mcpBridge'

const mocks = vi.hoisted(() => ({
  cookieList: vi.fn(),
  request: vi.fn(),
  getValue: vi.fn((_key: string, defaultValue?: unknown) => defaultValue),
  setValue: vi.fn(),
  addValueChangeListener: vi.fn(() => 0),
}))

vi.mock('$', () => ({
  unsafeWindow: globalThis,
  GM_info: { script: { version: '1.0.0', name: '115master' } },
  GM_getValue: mocks.getValue,
  GM_setValue: mocks.setValue,
  GM_addValueChangeListener: mocks.addValueChangeListener,
  GM_cookie: {
    list: mocks.cookieList,
  },
  GM_xmlhttpRequest: mocks.request,
}))

function mockBridgeCookieOk() {
  mocks.request.mockImplementation((options: {
    onload?: (resp: { status: number, responseText: string }) => void
  }) => {
    options.onload?.({
      status: 200,
      responseText: JSON.stringify({ ok: true }),
    })
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  vi.stubGlobal('window', { location: { href: 'https://115.com/web/lixian/master/library' } })
  vi.stubGlobal('document', { cookie: '' })
})

describe('mcpBridge pushCookieToMcpBridge', () => {
  it('reads HttpOnly cookies via callback GM_cookie.list and posts to local bridge', async () => {
    mocks.cookieList.mockImplementation((_details, callback) => {
      callback?.([
        { name: 'UID', value: 'u123' },
        { name: 'CID', value: 'c456' },
        { name: 'SEID', value: 's789' },
        { name: 'KID', value: 'k000' },
      ], null)
    })
    mockBridgeCookieOk()

    const result = await pushCookieToMcpBridge()

    expect(result).toEqual({ ok: true })
    expect(mocks.cookieList).toHaveBeenCalledTimes(1)
    expect(mocks.cookieList).toHaveBeenCalledWith(
      { url: 'https://115.com/web/lixian/master/library' },
      expect.any(Function),
    )
    expect(mocks.request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST',
      url: 'http://127.0.0.1:26315/cookie',
      headers: { 'Content-Type': 'application/json' },
      data: JSON.stringify({ cookie: 'UID=u123; CID=c456; SEID=s789; KID=k000' }),
    }))
  })

  it('falls back to domain 115.com query and merges missing SEID', async () => {
    mocks.cookieList.mockImplementation((details, callback) => {
      if (details.domain === '115.com') {
        callback?.([
          { name: 'SEID', value: 's999' },
        ], null)
        return
      }
      callback?.([
        { name: 'UID', value: 'u123' },
        { name: 'CID', value: 'c456' },
      ], null)
    })
    mockBridgeCookieOk()

    const result = await pushCookieToMcpBridge()

    expect(result).toEqual({ ok: true })
    expect(mocks.cookieList).toHaveBeenCalledWith({ domain: '115.com' }, expect.any(Function))
    expect(mocks.request).toHaveBeenCalledWith(expect.objectContaining({
      data: JSON.stringify({ cookie: 'UID=u123; CID=c456; SEID=s999' }),
    }))
  })

  it('supports Promise-returning GM_cookie.list without hanging', async () => {
    mocks.cookieList.mockResolvedValue([
      { name: 'UID', value: 'u1' },
      { name: 'CID', value: 'c2' },
      { name: 'SEID', value: 's3' },
    ])
    mockBridgeCookieOk()

    const result = await pushCookieToMcpBridge()

    expect(result).toEqual({ ok: true })
    expect(mocks.request).toHaveBeenCalledTimes(1)
  })

  it('returns missing_httponly when GM_cookie.list and document.cookie lack required cookies', async () => {
    mocks.cookieList.mockImplementation((_details, callback) => {
      callback?.([{ name: 'FOO', value: 'bar' }], null)
    })

    const result = await pushCookieToMcpBridge()

    expect(result.ok).toBe(false)
    expect(result.reason).toBe('missing_httponly')
    expect(mocks.request).not.toHaveBeenCalled()
  })

  it('returns bridge_error when local bridge responds with HTTP 500 or network error', async () => {
    mocks.cookieList.mockImplementation((_details, callback) => {
      callback?.([
        { name: 'UID', value: 'u1' },
        { name: 'CID', value: 'c2' },
        { name: 'SEID', value: 's3' },
      ], null)
    })
    mocks.request.mockImplementation((options: {
      onload?: (resp: { status: number, responseText: string }) => void
    }) => {
      options.onload?.({
        status: 500,
        responseText: JSON.stringify({ ok: false, error: 'internal error' }),
      })
    })

    const httpErrResult = await pushCookieToMcpBridge()
    expect(httpErrResult).toEqual({
      ok: false,
      reason: 'bridge_error',
      error: 'internal error',
    })

    mocks.request.mockImplementation((options: {
      onerror?: () => void
    }) => {
      options.onerror?.()
    })

    const netErrResult = await pushCookieToMcpBridge()
    expect(netErrResult).toEqual({
      ok: false,
      reason: 'bridge_error',
      error: '无法连接到本地 mcp-115 服务',
    })
  })
})

describe('mcpBridge fetchReplacedMigrationsFromMcpBridge', () => {
  it('returns migrations array on HTTP 200 and null on network error', async () => {
    mocks.request.mockImplementationOnce((options: {
      onload?: (resp: { status: number, responseText: string }) => void
    }) => {
      options.onload?.({
        status: 200,
        responseText: JSON.stringify({
          ok: true,
          count: 1,
          migrations: [{ oldFid: 'old1', newFid: 'new1', utime: 1703351570 }],
        }),
      })
    })

    const res = await fetchReplacedMigrationsFromMcpBridge()
    expect(res).toEqual({
      count: 1,
      migrations: [{ oldFid: 'old1', newFid: 'new1', utime: 1703351570 }],
    })
    expect(mocks.request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'GET',
      url: 'http://127.0.0.1:26315/replaced-migrations',
    }))

    mocks.request.mockImplementationOnce((options: {
      onerror?: () => void
    }) => {
      options.onerror?.()
    })

    const errRes = await fetchReplacedMigrationsFromMcpBridge()
    expect(errRes).toBeNull()
  })
})

describe('mcpBridge buildMcpProtocolLaunchUrl', () => {
  it('builds mcp115://start URL with normalized port', () => {
    expect(buildMcpProtocolLaunchUrl()).toBe('mcp115://start?port=26315')
    expect(buildMcpProtocolLaunchUrl(27001)).toBe('mcp115://start?port=27001')
    expect(buildMcpProtocolLaunchUrl(80)).toBe('mcp115://start?port=26315')
  })
})

describe('mcpBridge buildCompactLibraryIndexPayload', () => {
  it('outputs deduplicated favoriteActors, per-entry markerCount, and actorGenders with override precedence', () => {
    const payload = buildCompactLibraryIndexPayload(
      [
        {
          mediaKey: 'jav:SSIS-001',
          externalId: 'SSIS-001',
          kind: 'jav',
          starred: true,
          markerCount: 3,
          meta: {
            title: 'SSIS-001',
            actors: [
              { name: '三上悠亚', sex: 1 },
              { name: '吉村卓', sex: 0 },
              { name: '未知演员', sex: 1 },
            ],
            genres: ['单体作品'],
          },
          files: [{ fid: '1', cid: '2', pickCode: 'pc1', name: 'SSIS-001.mp4', size: 1024 }],
        } as any,
      ],
      [{ id: 'm1', canonical: '三上悠亚', aliases: ['鬼头桃菜'], updatedAt: 1700000000 }],
      [' 三上悠亚 ', '三上悠亚', '明日花绮罗'],
      { 未知演员: 0 },
    )

    expect(payload.favoriteActors).toEqual(['三上悠亚', '明日花绮罗'])
    expect(payload.entries[0].marked).toBe(true)
    expect(payload.entries[0].markerCount).toBe(3)
    expect(payload.actorGenders).toEqual({
      三上悠亚: 'female',
      吉村卓: 'male',
      未知演员: 'male',
    })
  })
})
