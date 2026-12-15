import type { SlotsType } from 'vue'
import { Button, Drawer, scrollbar } from '@115master/ui'
import { defineComponent, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useToast } from '@/components'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import SiderMcpStatusBadge from './SiderMcpStatusBadge'
import SiderMenuButton from './SiderMenuButton'
import SiderVersionBadge from './SiderVersionBadge'

const MobileSider = defineComponent({
  name: 'MobileSider',
  slots: Object as SlotsType<{
    default: () => void
    left: () => void
    right: () => void
  }>,
  setup(_, { slots }) {
    const isOpen = ref(false)
    const store = useMediaLibraryStore()
    const route = useRoute()
    const router = useRouter()
    const toast = useToast()
    const waiters: Array<() => void> = []
    const open = () => isOpen.value = true
    const close = () => isOpen.value = false

    function prepare() {
      if (!isOpen.value)
        return Promise.resolve()

      return new Promise<void>((resolve) => {
        waiters.push(resolve)
        close()
      })
    }

    function closed() {
      waiters.splice(0).forEach(resolve => resolve())
    }

    async function triggerCreateCustomSection() {
      await prepare()
      const created = await store.createCustomSectionOrPlaylist('section')
      if (created) {
        toast.success(
          created.kind === 'playlist'
            ? `已创建片单「${created.name}」`
            : `已创建栏目「${created.name}」`,
        )
        if (route.name !== 'library') {
          store.scrollTop = 0
          const view = created.kind === 'playlist' ? `playlist:${created.id}` : `section:${created.id}`
          void router.push({ name: 'library', query: { view } })
        }
      }
    }

    watch(() => route.fullPath, close)

    return () => (
      <>
        <Button
          color="primary"
          size="lg"
          shape="circle"
          aria-label="打开菜单"
          data-ui-mobile-sider-trigger
          class="ui-z-fab fixed right-4 bottom-4 shadow-lg sm:hidden"
          onClick={open}
        >
          <Icon name={I.MENU} class="text-xl" />
        </Button>

        <Drawer
          open={isOpen.value}
          label="导航菜单"
          placement="bottom"
          size="lg"
          class="sm:hidden"
          style="--ui-drawer-size: min(80dvh, 44rem)"
          onUpdate:open={value => isOpen.value = value}
          onClosed={closed}
        >
          <div
            data-ui-mobile-sider
            class={[
              ...scrollbar(),
              'relative flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-4',
            ]}
          >
            {slots.default?.()}
            <div class="mt-auto flex flex-col gap-2">
              {slots.left?.()}
              <Button
                variant="ghost"
                class="hover:bg-base-content/5 text-base-content/75 hover:text-base-content justify-start gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors"
                onClick={triggerCreateCustomSection}
                title="新建物理目录栏目或逻辑片单"
              >
                <Icon class="text-lg" name={I.PLUS} />
                <span>新建栏目 / 片单</span>
              </Button>
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-1.5">
                  <SiderMenuButton beforeOpen={prepare} />
                  <SiderMcpStatusBadge beforeOpen={prepare} />
                </div>
                <SiderVersionBadge />
              </div>
            </div>
          </div>
        </Drawer>
      </>
    )
  },
})

export default MobileSider
