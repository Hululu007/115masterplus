import type { PropType } from 'vue'
import { defineComponent, onMounted } from 'vue'
import { usePreferencesDialog } from '@/components/Preferences'
import { checkMcpBridgeStatus, mcpBridgeLiveState, normalizeMcpBridgePort } from '@/utils/mcpBridge'
import { useUserSetting } from '@/utils/userSettings'

const SiderMcpStatusBadge = defineComponent({
  name: 'SiderMcpStatusBadge',
  props: {
    beforeOpen: {
      type: Function as PropType<() => void | Promise<void>>,
      default: undefined,
    },
  },
  setup(props) {
    const enableMcpBridge = useUserSetting('enableMcpBridge')
    const mcpBridgePort = useUserSetting('mcpBridgePort')
    const openPreferences = usePreferencesDialog()

    onMounted(() => {
      if (enableMcpBridge.value && mcpBridgeLiveState.value.status === 'idle')
        void checkMcpBridgeStatus(mcpBridgePort.value)
    })

    async function handleClick() {
      await props.beforeOpen?.()
      openPreferences()
    }

    return () => {
      if (!enableMcpBridge.value)
        return null

      const state = mcpBridgeLiveState.value
      const port = normalizeMcpBridgePort(mcpBridgePort.value)
      const isOnline = state.status === 'online'
      const isOffline = state.status === 'offline'

      const tooltip = isOnline
        ? `本地 MCP 已连接（端口 ${port}${state.entryCount > 0 ? ` · 已同步 ${state.entryCount} 部作品` : ''}）· 点击打开偏好设置`
        : isOffline
          ? `本地 MCP 未启动（端口 ${port}）· 点击打开偏好设置`
          : `正在检测本地 MCP 连接状态（端口 ${port}）…`

      return (
        <button
          type="button"
          data-sider-mcp-status
          title={tooltip}
          aria-label={tooltip}
          class={[
            'inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-full border px-2 text-[11px] font-medium transition-colors',
            isOnline
              ? 'border-success/30 bg-success/10 text-success hover:bg-success/15'
              : isOffline
                ? 'border-error/30 bg-error/10 text-error/90 hover:bg-error/15'
                : 'border-base-content/15 bg-base-content/5 text-base-content/70 hover:bg-base-content/10',
          ]}
          onClick={handleClick}
        >
          <span
            class={[
              'size-1.5 shrink-0 rounded-full',
              isOnline
                ? 'bg-success'
                : isOffline
                  ? 'bg-error'
                  : 'bg-base-content/45 animate-pulse',
            ]}
          />
          <span>MCP</span>
        </button>
      )
    }
  },
})

export default SiderMcpStatusBadge
