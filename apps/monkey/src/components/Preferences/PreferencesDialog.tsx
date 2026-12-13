import { Dialog, Drawer, NavigationStack } from '@115master/ui'
import { useMediaQuery } from '@vueuse/core'
import { defineComponent, ref } from 'vue'
import { setLocaleSetting, t } from '@/i18n'
import { setThemeMode, userResolvedTheme } from '@/utils/theme'
import { userSettings } from '@/utils/userSettings'
import PreferencesContent from './PreferencesContent'

const open = ref(false)

export function usePreferencesDialog() {
  return () => {
    open.value = true
  }
}

function closePreferencesDialog() {
  open.value = false
}

export const PreferencesDialog = defineComponent({
  name: 'PreferencesDialog',

  setup() {
    const desktop = useMediaQuery('(min-width: 640px)')
    setThemeMode(userSettings.value.theme)
    setLocaleSetting(userSettings.value.language)

    function update(value: boolean) {
      open.value = value
    }

    const navigation = () => (
      <NavigationStack
        title={t('pref.title')}
        pageKey="root"
        depth={0}
        canGoBack={false}
        closeLabel={t('pref.closeLabel')}
        onDismiss={closePreferencesDialog}
      >
        <PreferencesContent onLoggedOut={closePreferencesDialog} />
      </NavigationStack>
    )

    return () => desktop.value
      ? (
          <Dialog
            open={open.value}
            label={t('pref.title')}
            size="xl"
            class="preferences-solid-dialog"
            data-theme={userResolvedTheme.value}
            onUpdate:open={update}
          >
            {navigation}
          </Dialog>
        )
      : (
          <Drawer
            open={open.value}
            label={t('pref.title')}
            placement="bottom"
            size="lg"
            class="preferences-solid-drawer"
            data-theme={userResolvedTheme.value}
            style="--ui-drawer-size: min(75dvh, 44rem)"
            onUpdate:open={update}
          >
            {navigation}
          </Drawer>
        )
  },
})
