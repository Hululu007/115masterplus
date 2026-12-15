import type { SlotsType } from 'vue'
import { Button } from '@115master/ui'
import { defineComponent } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useToast } from '@/components'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import SiderMcpStatusBadge from './SiderMcpStatusBadge'
import SiderMenuButton from './SiderMenuButton'
import SiderVersionBadge from './SiderVersionBadge'

const DesktopSider = defineComponent({
  name: 'DesktopSider',
  slots: Object as SlotsType<{
    default: () => void
    left: () => void
    right: () => void
  }>,
  setup(_, { slots }) {
    const store = useMediaLibraryStore()
    const route = useRoute()
    const router = useRouter()
    const toast = useToast()

    async function handleCreateCustomSection() {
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

    return () => (
      <aside
        aria-label="主导航"
        class="
          ui-glass-panel
          ui-z-header
          sticky top-2
          my-2 ml-2
          flex
          h-[calc(100dvh-1rem)]
          w-[calc(var(--sider-width)-var(--spacing)*2)]
          shrink-0
          flex-col
          rounded-2xl
          px-4
          pb-4
          max-sm:hidden
        "
      >
        {slots.default?.()}
        <div class="mt-auto flex flex-col gap-2">
          {slots.left?.()}
          <Button
            variant="ghost"
            class="hover:bg-base-content/5 text-base-content/75 hover:text-base-content justify-start gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors"
            onClick={handleCreateCustomSection}
            title="新建物理目录栏目或逻辑片单"
          >
            <Icon class="text-lg" name={I.PLUS} />
            <span>新建栏目 / 片单</span>
          </Button>
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5">
              <SiderMenuButton />
              <SiderMcpStatusBadge />
            </div>
            <SiderVersionBadge />
          </div>
        </div>
      </aside>
    )
  },
})

export default DesktopSider
