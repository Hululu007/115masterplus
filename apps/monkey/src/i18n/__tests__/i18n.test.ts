import { describe, expect, it, vi } from 'vitest'

vi.mock('$', () => ({
  GM_getValue: vi.fn(),
  GM_setValue: vi.fn(),
}))

const {
  LOCALE_MESSAGES,
  SUPPORTED_LOCALES,
  detectSystemLocale,
  getTmdbLanguage,
  resolveLocale,
  resolveScrapeLocale,
  resolvedLocale,
  setLocaleSetting,
  t,
} = await import('../index')

describe('i18n', () => {
  it('正确识别系统语言并映射到四套受支持语言', () => {
    expect(detectSystemLocale('zh-CN')).toBe('zh-CN')
    expect(detectSystemLocale('zh-SG')).toBe('zh-CN')
    expect(detectSystemLocale('zh-TW')).toBe('zh-TW')
    expect(detectSystemLocale('zh-HK')).toBe('zh-TW')
    expect(detectSystemLocale('zh-MO')).toBe('zh-TW')
    expect(detectSystemLocale('zh-Hant-TW')).toBe('zh-TW')
    expect(detectSystemLocale('ja')).toBe('ja')
    expect(detectSystemLocale('ja-JP')).toBe('ja')
    expect(detectSystemLocale('en-US')).toBe('en')
    expect(detectSystemLocale('fr-FR')).toBe('en')
    expect(detectSystemLocale('')).toBe('zh-CN')
  })

  it('四套语言词典 key 完全对齐且译文均非空', () => {
    const baseKeys = Object.keys(LOCALE_MESSAGES['zh-CN']).sort()
    for (const { code } of SUPPORTED_LOCALES) {
      const table = LOCALE_MESSAGES[code]
      expect(Object.keys(table).sort()).toEqual(baseKeys)
      for (const key of baseKeys) {
        const value = table[key as keyof typeof table]
        expect(typeof value).toBe('string')
        expect(value.trim().length).toBeGreaterThan(0)
      }
    }
  })

  it('支持参数插值与响应式语言切换', () => {
    expect(resolveLocale('auto', 'ja-JP')).toBe('ja')
    expect(resolveLocale('en', 'zh-CN')).toBe('en')

    setLocaleSetting('en')
    expect(resolvedLocale.value).toBe('en')
    expect(t('pref.title')).toBe('Preferences')
    expect(t('common.worksCount', { n: 12 })).toBe('12 works')

    setLocaleSetting('zh-TW')
    expect(t('pref.title')).toBe('偏好設定')

    setLocaleSetting('ja')
    expect(t('pref.title')).toBe('環境設定')

    setLocaleSetting('zh-CN')
    expect(t('pref.title')).toBe('偏好设置')
  })

  it('正确解析刮削语言设置与 TMDB 参数映射', () => {
    setLocaleSetting('ja')
    expect(resolveScrapeLocale('zh-CN')).toBe('zh-CN')
    expect(resolveScrapeLocale('follow')).toBe('ja')

    expect(getTmdbLanguage('zh-CN')).toBe('zh-CN')
    expect(getTmdbLanguage('zh-TW')).toBe('zh-TW')
    expect(getTmdbLanguage('en')).toBe('en-US')
    expect(getTmdbLanguage('ja')).toBe('ja-JP')

    setLocaleSetting('zh-CN')
  })
})
