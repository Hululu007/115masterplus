// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, reactive } from 'vue'

const { mockStarFiles } = vi.hoisted(() => ({
  mockStarFiles: vi.fn(),
}))

vi.mock('@/utils/drive115Instance', () => ({
  drive115: {
    file: {
      starFiles: mockStarFiles,
    },
  },
}))

const { parseMarkFlag, useMark } = await import('../useDataMark')

describe('useDataMark', () => {
  const apps: Array<ReturnType<typeof createApp>> = []

  beforeEach(() => {
    mockStarFiles.mockReset()
  })

  afterEach(() => {
    while (apps.length > 0)
      apps.pop()?.unmount()
  })

  it('parses string, number, boolean, and empty mark flags', () => {
    expect(parseMarkFlag('1')).toBe(true)
    expect(parseMarkFlag(1)).toBe(true)
    expect(parseMarkFlag(true)).toBe(true)
    expect(parseMarkFlag('0')).toBe(false)
    expect(parseMarkFlag(0)).toBe(false)
    expect(parseMarkFlag('')).toBeNull()
    expect(parseMarkFlag(undefined)).toBeNull()
  })

  it('falls back to resolveFid and resolveInitialStarred when fileInfo is incomplete', async () => {
    mockStarFiles.mockResolvedValue({ state: true })
    const fileInfo = reactive({
      state: {
        file_id: '',
        is_mark: undefined as unknown as string,
      },
    })

    let hook!: ReturnType<typeof useMark>
    const Host = defineComponent({
      setup() {
        hook = useMark(fileInfo as never, {
          resolveFid: () => 'fid-fallback',
          resolveInitialStarred: () => false,
        })
        return () => null
      },
    })
    const app = createApp(Host)
    app.mount(document.createElement('div'))
    apps.push(app)

    expect(hook.isMark.value).toBe(false)

    const res = await hook.toggleMark()
    expect(res).toEqual({
      ok: true,
      starred: true,
      fid: 'fid-fallback',
    })
    expect(mockStarFiles).toHaveBeenCalledWith({
      file_id: ['fid-fallback'],
      star: '1',
    })
    expect(hook.isMark.value).toBe(true)
    expect(fileInfo.state.is_mark).toBe('1')
  })

  it('preserves state and returns error when starFiles fails', async () => {
    mockStarFiles.mockResolvedValue({ state: false, message: '请求失败' })
    const fileInfo = reactive({
      state: {
        file_id: 'fid-100',
        is_mark: '0',
      },
    })

    let hook!: ReturnType<typeof useMark>
    const Host = defineComponent({
      setup() {
        hook = useMark(fileInfo as never)
        return () => null
      },
    })
    const app = createApp(Host)
    app.mount(document.createElement('div'))
    apps.push(app)

    const res = await hook.toggleMark()
    expect(res).toEqual({
      ok: false,
      starred: false,
      fid: 'fid-100',
      error: '请求失败',
    })
    expect(hook.isMark.value).toBe(false)
  })
})
