import type { I18nKey } from './locales/zh-CN'
import type { AppLocale, LocaleSetting, ScrapeLanguageSetting } from './types'
import { ref } from 'vue'
import { userSettings } from '@/utils/userSettings'
import { en } from './locales/en'
import { ja } from './locales/ja'
import { zhCN } from './locales/zh-CN'
import { zhTW } from './locales/zh-TW'

export type { I18nKey } from './locales/zh-CN'
export { type AppLocale, type LocaleSetting, type ScrapeLanguageSetting, SUPPORTED_LOCALES, type SupportedLocaleOption } from './types'

export const LOCALE_MESSAGES: Record<AppLocale, Record<I18nKey, string>> = {
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  en,
  ja,
}

/** 用户配置的语言模式（auto 表示跟随系统） */
export const localeSetting = ref<LocaleSetting>('auto')

/**
 * 当前生效语言。
 * 默认保持为 'zh-CN'，直到浏览器运行时调用 initI18n() 解析系统语言，
 * 避免无 DOM/未初始化环境（如单测）受宿主环境默认英文影响。
 */
export const resolvedLocale = ref<AppLocale>('zh-CN')

let initialized = false

/** 将浏览器语言字符串归一化为受支持的 AppLocale */
export function detectSystemLocale(rawLang?: string): AppLocale {
  const lang = (
    rawLang
    ?? (typeof navigator !== 'undefined' ? (navigator.languages?.[0] || navigator.language) : '')
  ).trim().toLowerCase()

  if (!lang)
    return 'zh-CN'
  if (lang === 'zh-tw' || lang === 'zh-hk' || lang === 'zh-mo' || lang.startsWith('zh-hant'))
    return 'zh-TW'
  if (lang.startsWith('zh'))
    return 'zh-CN'
  if (lang.startsWith('ja'))
    return 'ja'
  return 'en'
}

export function resolveLocale(setting: LocaleSetting, navLang?: string): AppLocale {
  return setting === 'auto' ? detectSystemLocale(navLang) : setting
}

/** 更新当前语言设置并同步 html[lang] */
export function setLocaleSetting(mode: LocaleSetting): AppLocale {
  localeSetting.value = mode
  const next = resolveLocale(mode)
  resolvedLocale.value = next
  if (typeof document !== 'undefined')
    document.documentElement.lang = next
  return next
}

/** 初始化 i18n（读取用户设置并监听变更，幂等） */
export function initI18n(): AppLocale {
  const next = setLocaleSetting(userSettings.value.language)
  if (!initialized) {
    initialized = true
    userSettings.watch('language', (_, value) => {
      setLocaleSetting(value)
    })
  }
  return next
}

/** 翻译函数：在 Vue 模板/computed 中调用会自动追踪 resolvedLocale 变更 */
export function t(key: I18nKey, params?: Record<string, string | number>): string {
  const table = LOCALE_MESSAGES[resolvedLocale.value]
  let text = table[key] ?? zhCN[key] ?? key
  if (params) {
    for (const [k, v] of Object.entries(params))
      text = text.split(`{${k}}`).join(String(v))
  }
  return text
}

/** 解析当前刮削元数据目标语言（follow 表示跟随界面语言；缺省或未知值回退 zh-CN） */
export function resolveScrapeLocale(setting: ScrapeLanguageSetting | undefined = userSettings.value.scrapeLanguage): AppLocale {
  if (setting === 'follow')
    return resolvedLocale.value
  if (setting === 'zh-CN' || setting === 'zh-TW' || setting === 'en' || setting === 'ja')
    return setting
  return 'zh-CN'
}

const TMDB_LOCALE_MAP: Record<AppLocale, string> = {
  'zh-CN': 'zh-CN',
  'zh-TW': 'zh-TW',
  'en': 'en-US',
  'ja': 'ja-JP',
}

/** 映射为 TMDB API 的 language 参数 */
export function getTmdbLanguage(locale: AppLocale = resolveScrapeLocale()): string {
  return TMDB_LOCALE_MAP[locale] ?? 'zh-CN'
}

/** Vue 组合式辅助函数 */
export function useI18n() {
  return {
    t,
    locale: resolvedLocale,
    localeSetting,
    setLocale: (mode: LocaleSetting) => {
      userSettings.value.language = mode
      setLocaleSetting(mode)
    },
  }
}
