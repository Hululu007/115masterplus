import type { SlotsType } from 'vue'
import type { I18nKey } from '@/i18n'
import type { IconValue } from '@/icons'
import type { ThemeMode } from '@/utils/theme'
import { defineComponent, ref } from 'vue'
import { t } from '@/i18n'
import { I, Icon } from '@/icons'
import { clsx } from '@/utils/clsx'
import { setThemeMode } from '@/utils/theme'
import { userSettings } from '@/utils/userSettings'

interface ThemeOption {
  value: ThemeMode
  labelKey: I18nKey
  icon: IconValue
  titleKey: I18nKey
}

const OPTIONS: ThemeOption[] = [
  { value: 'system', labelKey: 'theme.system', icon: I.THEME_SYSTEM, titleKey: 'theme.systemTitle' },
  { value: 'light', labelKey: 'theme.light', icon: I.THEME_LIGHT, titleKey: 'theme.light' },
  { value: 'dark', labelKey: 'theme.dark', icon: I.THEME_DARK, titleKey: 'theme.dark' },
]

/** 共享单例 ref：DesktopSider 与 MobileSider 都会挂载 ThemeToggle，需保持高亮同步 */
const currentMode = ref<ThemeMode>(userSettings.value.theme)
function pickMode(mode: ThemeMode) {
  currentMode.value = mode
  userSettings.value.theme = mode
  setThemeMode(mode)
}

const slots = {} as SlotsType<{ default: () => void }>

const ThemeToggle = defineComponent({
  name: 'ThemeToggle',
  slots,
  setup() {
    return () => (
      <div
        class={clsx({
          root: [
            'flex items-center gap-1 rounded-xl border p-1',
            'border-base-content/5 bg-base-content/[0.07]',
          ],
        }).root}
        role="radiogroup"
        aria-label={t('theme.ariaLabel')}
      >
        {OPTIONS.map((opt) => {
          const active = currentMode.value === opt.value
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={active}
              title={t(opt.titleKey)}
              class={clsx({
                btn: [
                  'flex-1 cursor-pointer rounded-lg px-2 py-1.5',
                  'flex items-center justify-center gap-1',
                  'text-xs transition-all ease-[var(--ui-ease-standard)]',
                  active
                    ? 'bg-base-100 text-base-content ring-base-content/8 font-medium shadow-xs ring-1'
                    : 'text-base-content/60 hover:text-base-content',
                ],
              }).btn}
              onClick={() => pickMode(opt.value)}
            >
              <Icon name={opt.icon} filled={active} class="text-base" />
              <span>{t(opt.labelKey)}</span>
            </button>
          )
        })}
      </div>
    )
  },
})

export default ThemeToggle
