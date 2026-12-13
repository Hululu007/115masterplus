export type AppLocale = 'zh-CN' | 'zh-TW' | 'en' | 'ja'

export type LocaleSetting = 'auto' | AppLocale

export type ScrapeLanguageSetting = AppLocale | 'follow'

export interface SupportedLocaleOption {
  code: AppLocale
  nativeLabel: string
}

export const SUPPORTED_LOCALES: ReadonlyArray<SupportedLocaleOption> = [
  { code: 'zh-CN', nativeLabel: '简体中文' },
  { code: 'zh-TW', nativeLabel: '繁體中文' },
  { code: 'en', nativeLabel: 'English' },
  { code: 'ja', nativeLabel: '日本語' },
]
