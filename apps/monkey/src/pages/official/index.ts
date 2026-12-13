import type { IconifyIcon } from 'iconify-icon'
import { GM_getValue, GM_setValue } from '$'
import { showPreferencesDialog } from '@/components/Preferences'
import { registerSuperSearchShortcut, showSuperSearchDialog } from '@/components/SuperSearch'
import { MASTER_BASE_URL } from '@/constants'
import { t } from '@/i18n'
import { appLogger } from '@/utils/logger'
import { userSettings } from '@/utils/userSettings'
import { officialIcons, SIDEBAR_LIBRARY_ICON_HOVER, SIDEBAR_LIBRARY_ICON_NORMAL } from './icons'
import { NewOfficialFileListMod } from './newFileList'
import 'iconify-icon'

const SIDEBAR_LIBRARY_HINT_KEY = '115master:hint:sidebar-library:v1'

/**
 * 新版官方页面适配器。
 *
 * 原生文件列表保持只读；预览开关和 MASTER 入口由同一个隔离工具组承载。
 */
class OfficialPage {
  private readonly logger = appLogger.sub('OfficialPage')
  private fileListMod: NewOfficialFileListMod | null = null
  private host: HTMLDivElement | null = null
  private observer: MutationObserver | null = null
  private windowResizeDisposer: (() => void) | null = null
  private previewButton: HTMLButtonElement | null = null
  private previewIcon: HTMLElementTagNameMap['iconify-icon'] | null = null
  private previewDisposer: (() => void) | null = null
  private avInfoButton: HTMLButtonElement | null = null
  private avInfoIcon: HTMLElementTagNameMap['iconify-icon'] | null = null
  private avInfoDisposer: (() => void) | null = null
  private actressFacesButton: HTMLButtonElement | null = null
  private actressFacesIcon: HTMLElementTagNameMap['iconify-icon'] | null = null
  private actressFacesDisposer: (() => void) | null = null
  private shortcutDisposer: (() => void) | null = null
  private scheduledFrame: number | null = null
  private lastTitleSyncAt = 0
  private toolbarRetryAttempts = 0
  private toolbarRetryId: number | null = null
  private readonly frameLoadDisposers = new Map<HTMLIFrameElement, () => void>()
  private toolbarMount: HTMLElement | null = null
  private menuDocClickDisposer: (() => void) | null = null
  private menuKeydownDisposer: (() => void) | null = null
  private sidebarLibraryLink: HTMLAnchorElement | null = null
  private sidebarHintHost: HTMLDivElement | null = null
  private sidebarHintResizeDisposer: (() => void) | null = null

  constructor() {
    this.init()
  }

  /** 销毁页面入口。 */
  destroy(): void {
    /**
     * ================================================================================
     * 步骤1：销毁新版页面适配
     * ================================================================================
     * 目标：释放列表增强、工具组和所有监听器。
     * 操作：
     * 1) 停止 DOM 与设置监听
     * 2) 移除插件自有节点
     */
    this.logger.info('开始销毁新版页面适配')

    this.observer?.disconnect()
    this.observer = null
    this.windowResizeDisposer?.()
    this.windowResizeDisposer = null
    if (this.scheduledFrame !== null)
      cancelAnimationFrame(this.scheduledFrame)
    this.scheduledFrame = null
    if (this.toolbarRetryId !== null)
      window.clearTimeout(this.toolbarRetryId)
    this.toolbarRetryId = null
    this.toolbarRetryAttempts = 0
    this.frameLoadDisposers.forEach(dispose => dispose())
    this.frameLoadDisposers.clear()
    this.shortcutDisposer?.()
    this.shortcutDisposer = null
    this.previewDisposer?.()
    this.previewDisposer = null
    this.avInfoDisposer?.()
    this.avInfoDisposer = null
    this.actressFacesDisposer?.()
    this.actressFacesDisposer = null
    this.fileListMod?.destroy()
    this.fileListMod = null
    this.host?.remove()
    this.host = null
    this.toolbarMount = null
    this.menuDocClickDisposer?.()
    this.menuDocClickDisposer = null
    this.menuKeydownDisposer?.()
    this.menuKeydownDisposer = null
    this.dismissSidebarLibraryHint(false)
    this.sidebarLibraryLink?.remove()
    this.sidebarLibraryLink = null
    this.previewButton = null
    this.previewIcon = null
    this.avInfoButton = null
    this.avInfoIcon = null
    this.actressFacesButton = null
    this.actressFacesIcon = null

    this.logger.info('新版页面适配销毁完成')
  }

  /** 初始化页面入口。 */
  private init(): void {
    /**
     * ================================================================================
     * 步骤1：校验挂载环境
     * ================================================================================
     * 目标：只在顶层 115 页面启动新版适配。
     * 操作：
     * 1) 跳过 iframe
     * 2) 启动新版文件行增强
     */
    this.logger.info('开始校验新版页面适配环境')

    if (window.top !== window.self) {
      this.logger.info('新版页面适配已跳过 iframe')
      return
    }

    try {
      /** 1.1 将旧版行增强挂到新版原生文件列表。 */
      this.fileListMod = new NewOfficialFileListMod()
      this.logger.info('新版原生文件列表适配完成')
    }
    catch (error) {
      this.logger.error('新版原生文件列表适配失败', error)
    }

    /*
     * ================================================================================
     * 步骤2：创建隔离工具组
     * ================================================================================
     * 目标：新版页面承载预览开关和 Fusion 入口，旧版页面继续使用原版入口。
     * 数据源：本地 Ionicons 图标与 USER_SETTINGS。
     * 操作：
     * 1) 创建带离线图标的预览按钮和 Fusion 入口
     * 2) 监听预览设置并同步选中状态
     */
    this.logger.info('开始创建新版页面工具组')

    const host = document.createElement('div')
    host.setAttribute('data-115master-controls', '')
    host.setAttribute('data-115master-version', __115MASTER_VERSION__)
    host.setAttribute('data-115master-launcher', '')
    const supportsPreview = window.location.pathname.startsWith('/storage/')
    if (supportsPreview)
      host.setAttribute('data-115master-preview-toggle-host', '')
    const root = host.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = `
      :host {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        letter-spacing: 0;
      }

      :host([data-placement="toolbar"]) {
        display: inline-flex;
        position: relative;
        z-index: 30;
        flex: 0 0 auto;
        align-items: center;
        vertical-align: middle;
      }

      :host([data-placement="floating"]) {
        position: fixed;
        z-index: 2147483646;
        right: max(16px, env(safe-area-inset-right));
        bottom: max(16px, env(safe-area-inset-bottom));
      }

      .controls {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      :host([data-placement="floating"]) .controls {
        padding: 5px;
        border: 1px solid #e3e8ef;
        border-radius: 6px;
        background: #fff;
        box-shadow: 0 8px 24px rgba(15, 23, 42, 0.16);
      }

      .control {
        display: inline-flex;
        height: 32px;
        box-sizing: border-box;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 0 12px;
        border: 1px solid #d4d9e1;
        border-radius: 4px;
        background: #fff;
        color: #27364a;
        font: 400 14px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        letter-spacing: 0;
        text-decoration: none;
        white-space: nowrap;
        cursor: pointer;
        transition: background-color 120ms ease, border-color 120ms ease,
          color 120ms ease, box-shadow 120ms ease;
      }

      .control:hover {
        border-color: #8fb8f5;
        background: #f5f9ff;
        color: #1468d8;
      }

      .control:focus-visible,
      .master-trigger:focus-visible {
        outline: 3px solid rgba(22, 119, 255, 0.24);
        outline-offset: 2px;
      }

      .menu-wrap {
        position: relative;
        display: inline-flex;
        align-items: center;
      }

      .master-trigger {
        position: relative;
        display: inline-flex;
        height: 32px;
        box-sizing: border-box;
        align-items: center;
        justify-content: center;
        gap: 4px;
        padding: 0 11px;
        border: 1px solid #d4d9e1;
        border-radius: 4px;
        background: #000;
        color: #fff;
        font: 700 13.73px/1 Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        letter-spacing: 0;
        white-space: nowrap;
        cursor: pointer;
        user-select: none;
        transition: border-color 120ms ease, opacity 120ms ease;
      }

      .master-trigger:hover,
      .menu-wrap.open .master-trigger {
        border-color: #9aa6b8;
      }

      .master-trigger::after {
        content: "";
        position: absolute;
        right: 3px;
        bottom: 3px;
        width: 0;
        height: 0;
        border-style: solid;
        border-width: 0 0 6px 6px;
        border-color: transparent transparent rgba(255, 255, 255, 0.55) transparent;
      }

      .master-trigger-brand {
        color: #fff;
        font-weight: 700;
        line-height: 1;
      }

      .master-trigger-badge {
        display: inline-flex;
        width: 20px;
        height: 20px;
        box-sizing: border-box;
        align-items: center;
        justify-content: center;
        border-radius: 2.556px;
        background: #f7971d;
        color: #000;
        font-weight: 700;
        line-height: 1;
      }

      .menu-dropdown {
        position: absolute;
        top: 100%;
        left: 0;
        padding-top: 6px;
        opacity: 0;
        visibility: hidden;
        pointer-events: none;
        transform: translateY(-4px);
        transition: opacity 150ms ease, transform 150ms ease, visibility 150ms ease;
        z-index: 2147483647;
      }

      :host([data-placement="floating"]) .menu-dropdown {
        top: auto;
        bottom: 100%;
        left: auto;
        right: 0;
        padding-top: 0;
        padding-bottom: 6px;
        transform: translateY(4px);
      }

      .menu-wrap:hover .menu-dropdown,
      .menu-wrap:focus-within .menu-dropdown,
      .menu-wrap.open .menu-dropdown {
        opacity: 1;
        visibility: visible;
        pointer-events: auto;
        transform: translateY(0);
      }

      .menu-panel {
        min-width: 184px;
        padding: 6px;
        border: 1px solid #e5e7eb;
        border-radius: 10px;
        background: #fff;
        box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12), 0 0 1px rgba(15, 23, 42, 0.08);
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .menu-item {
        display: flex;
        width: 100%;
        box-sizing: border-box;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 7px 10px;
        border: 0;
        border-radius: 7px;
        background: transparent;
        color: #1a2734;
        font: 400 13px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        text-decoration: none;
        white-space: nowrap;
        cursor: pointer;
        transition: background-color 120ms ease, color 120ms ease;
      }

      .menu-item:hover {
        background: #f3f6fb;
        color: #1468d8;
      }

      .menu-item:focus-visible {
        outline: 2px solid rgba(39, 119, 248, 0.4);
        outline-offset: -2px;
      }

      .menu-item-left {
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }

      .menu-divider {
        height: 1px;
        margin: 4px 6px;
        background: #eef1f5;
      }

      .switch-track {
        position: relative;
        display: inline-flex;
        width: 28px;
        height: 16px;
        flex: 0 0 28px;
        align-items: center;
        border-radius: 9999px;
        background: #d1d5db;
        transition: background-color 150ms ease;
      }

      .switch-thumb {
        position: absolute;
        left: 2px;
        width: 12px;
        height: 12px;
        border-radius: 9999px;
        background: #fff;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.18);
        transition: transform 150ms ease;
      }

      .menu-item.active .switch-track {
        background: #2777f8;
      }

      .menu-item.active .switch-thumb {
        transform: translateX(12px);
      }

      .menu-item-arrow {
        color: #9ca3af;
        font-size: 12px;
      }

      iconify-icon {
        width: 16px;
        height: 16px;
        flex: 0 0 16px;
        font-size: 16px;
      }

      @media (max-width: 760px) {
        .super-search {
          width: 32px;
          padding: 0;
        }

        .super-search .label {
          display: none;
        }
      }
    `

    const createSwitch = () => {
      const track = document.createElement('span')
      track.className = 'switch-track'
      track.setAttribute('aria-hidden', 'true')
      const thumb = document.createElement('span')
      thumb.className = 'switch-thumb'
      track.append(thumb)
      return track
    }

    /** 2.1 只有新版存储页面创建功能控制开关，旧版顶层由 iframe 内真实开关负责。 */
    this.logger.info('开始判定当前页面预览入口', window.location.pathname)
    let preview: HTMLButtonElement | null = null
    let previewIcon: HTMLElementTagNameMap['iconify-icon'] | null = null
    let avInfo: HTMLButtonElement | null = null
    let avInfoIcon: HTMLElementTagNameMap['iconify-icon'] | null = null
    let actressFaces: HTMLButtonElement | null = null
    let actressFacesIcon: HTMLElementTagNameMap['iconify-icon'] | null = null

    if (supportsPreview) {
      // 1. 截图开关
      preview = document.createElement('button')
      preview.type = 'button'
      preview.className = 'menu-item preview'
      preview.setAttribute('role', 'menuitemcheckbox')
      preview.setAttribute('data-115master-preview-toggle', '')
      previewIcon = this.createIcon(officialIcons.eye)
      const previewLeft = document.createElement('span')
      previewLeft.className = 'menu-item-left'
      const previewLabel = document.createElement('span')
      previewLabel.className = 'label'
      previewLabel.textContent = '视频截图'
      previewLeft.append(previewIcon, previewLabel)
      preview.append(previewLeft, createSwitch())
      preview.addEventListener('click', () => {
        userSettings.value.enableFilelistPreview
          = !userSettings.value.enableFilelistPreview
      })

      // 2. 介绍开关
      avInfo = document.createElement('button')
      avInfo.type = 'button'
      avInfo.className = 'menu-item av-info'
      avInfo.setAttribute('role', 'menuitemcheckbox')
      avInfo.setAttribute('data-115master-av-toggle', '')
      avInfoIcon = this.createIcon(officialIcons.documentText)
      const avInfoLeft = document.createElement('span')
      avInfoLeft.className = 'menu-item-left'
      const avInfoLabel = document.createElement('span')
      avInfoLabel.className = 'label'
      avInfoLabel.textContent = '作品介绍'
      avInfoLeft.append(avInfoIcon, avInfoLabel)
      avInfo.append(avInfoLeft, createSwitch())
      avInfo.addEventListener('click', () => {
        userSettings.value.enableAvInfo = !userSettings.value.enableAvInfo
      })

      // 3. 头像开关
      actressFaces = document.createElement('button')
      actressFaces.type = 'button'
      actressFaces.className = 'menu-item actress-faces'
      actressFaces.setAttribute('role', 'menuitemcheckbox')
      actressFaces.setAttribute('data-115master-actress-toggle', '')
      actressFacesIcon = this.createIcon(officialIcons.person)
      const actressFacesLeft = document.createElement('span')
      actressFacesLeft.className = 'menu-item-left'
      const actressFacesLabel = document.createElement('span')
      actressFacesLabel.className = 'label'
      actressFacesLabel.textContent = '演员头像'
      actressFacesLeft.append(actressFacesIcon, actressFacesLabel)
      actressFaces.append(actressFacesLeft, createSwitch())
      actressFaces.addEventListener('click', () => {
        userSettings.value.enableActressFaces = !userSettings.value.enableActressFaces
      })
    }
    this.logger.info('当前页面预览入口判定完成', supportsPreview)

    /** 3.5 超级搜索按钮（独立置于工具栏外侧） */
    const superSearch = document.createElement('button')
    superSearch.type = 'button'
    superSearch.className = 'control super-search'
    superSearch.setAttribute('data-115master-super-search-toggle', '')
    superSearch.title = '超级搜索 (Alt+K)'
    superSearch.setAttribute('aria-label', '超级搜索')
    const superSearchIcon = this.createIcon(officialIcons.search)
    const superSearchLabel = document.createElement('span')
    superSearchLabel.className = 'label'
    superSearchLabel.textContent = '超级搜索'
    superSearch.append(superSearchIcon, superSearchLabel)
    superSearch.addEventListener('click', () => {
      showSuperSearchDialog()
    })

    /** 4. 115 M 聚合下拉触发器与白底原生下拉菜单 */
    const menuWrap = document.createElement('div')
    menuWrap.className = 'menu-wrap'

    const menuTrigger = document.createElement('button')
    menuTrigger.type = 'button'
    menuTrigger.className = 'master-trigger'
    menuTrigger.setAttribute('data-115master-menu-trigger', '')
    menuTrigger.setAttribute('aria-haspopup', 'menu')
    menuTrigger.setAttribute('aria-expanded', 'false')
    menuTrigger.title = '115Master 功能菜单'
    menuTrigger.setAttribute('aria-label', '115Master 功能菜单')
    const triggerBrand = document.createElement('span')
    triggerBrand.className = 'master-trigger-brand'
    triggerBrand.textContent = '115'
    const triggerBadge = document.createElement('span')
    triggerBadge.className = 'master-trigger-badge'
    triggerBadge.textContent = 'M'
    menuTrigger.append(triggerBrand, triggerBadge)

    const menuDropdown = document.createElement('div')
    menuDropdown.className = 'menu-dropdown'
    const menuPanel = document.createElement('div')
    menuPanel.className = 'menu-panel'
    menuPanel.setAttribute('role', 'menu')
    menuPanel.setAttribute('data-115master-menu-panel', '')

    const setMenuOpen = (open: boolean) => {
      menuWrap.classList.toggle('open', open)
      menuTrigger.setAttribute('aria-expanded', String(open))
    }

    menuTrigger.addEventListener('click', (event) => {
      event.stopPropagation()
      setMenuOpen(!menuWrap.classList.contains('open'))
    })

    const onDocClick = (event: MouseEvent) => {
      if (!menuWrap.classList.contains('open'))
        return
      if (event.composedPath().includes(menuWrap))
        return
      setMenuOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && menuWrap.classList.contains('open'))
        setMenuOpen(false)
    }
    document.addEventListener('click', onDocClick)
    document.addEventListener('keydown', onKeyDown)
    this.menuDocClickDisposer = () => document.removeEventListener('click', onDocClick)
    this.menuKeydownDisposer = () => document.removeEventListener('keydown', onKeyDown)

    if (preview && avInfo && actressFaces) {
      menuPanel.append(preview, avInfo, actressFaces)
      const divider = document.createElement('div')
      divider.className = 'menu-divider'
      menuPanel.append(divider)
    }

    /** 2.2 影视库入口（置于 115 M 下拉菜单内） */
    const launcher = document.createElement('a')
    launcher.className = 'menu-item launcher'
    launcher.setAttribute('role', 'menuitem')
    launcher.href = `${MASTER_BASE_URL}/#/library`
    launcher.title = t('u1.openLibrary')
    launcher.ariaLabel = t('u1.openLibrary')
    launcher.target = '_self'
    launcher.setAttribute('data-115master-launcher-link', '')
    const launcherLeft = document.createElement('span')
    launcherLeft.className = 'menu-item-left'
    const launcherLabel = document.createElement('span')
    launcherLabel.className = 'label'
    launcherLabel.textContent = t('u1.library')
    launcherLeft.append(this.createIcon(officialIcons.rocket), launcherLabel)
    const launcherArrow = document.createElement('span')
    launcherArrow.className = 'menu-item-arrow'
    launcherArrow.textContent = '›'
    launcher.append(launcherLeft, launcherArrow)

    /** 4.2 偏好设置按钮（置于 115 M 下拉菜单内） */
    const settings = document.createElement('button')
    settings.type = 'button'
    settings.className = 'menu-item settings'
    settings.setAttribute('role', 'menuitem')
    settings.setAttribute('data-115master-settings-toggle', '')
    settings.title = t('pref.title')
    settings.setAttribute('aria-label', t('pref.title'))
    const settingsLeft = document.createElement('span')
    settingsLeft.className = 'menu-item-left'
    const settingsIcon = this.createIcon(officialIcons.settings)
    const settingsLabel = document.createElement('span')
    settingsLabel.className = 'label'
    settingsLabel.textContent = t('pref.title')
    settingsLeft.append(settingsIcon, settingsLabel)
    const settingsArrow = document.createElement('span')
    settingsArrow.className = 'menu-item-arrow'
    settingsArrow.textContent = '›'
    settings.append(settingsLeft, settingsArrow)
    settings.addEventListener('click', () => {
      setMenuOpen(false)
      showPreferencesDialog()
    })

    menuPanel.append(launcher, settings)
    menuDropdown.append(menuPanel)
    menuWrap.append(menuTrigger, menuDropdown)

    const controls = document.createElement('div')
    controls.className = 'controls'
    controls.append(superSearch, menuWrap)
    root.append(style, controls)
    this.host = host
    this.previewButton = preview
    this.previewIcon = previewIcon
    this.avInfoButton = avInfo
    this.avInfoIcon = avInfoIcon
    this.actressFacesButton = actressFaces
    this.actressFacesIcon = actressFacesIcon
    this.shortcutDisposer = registerSuperSearchShortcut()

    if (preview) {
      this.previewDisposer = userSettings.watch(
        'enableFilelistPreview',
        (_, enabled) => this.syncPreviewButton(enabled),
      )
      this.syncPreviewButton(userSettings.value.enableFilelistPreview)
    }

    if (avInfo) {
      this.avInfoDisposer = userSettings.watch(
        'enableAvInfo',
        (_, enabled) => this.syncAvInfoButton(enabled),
      )
      this.syncAvInfoButton(userSettings.value.enableAvInfo)
    }

    if (actressFaces) {
      this.actressFacesDisposer = userSettings.watch(
        'enableActressFaces',
        (_, enabled) => this.syncActressFacesButton(enabled),
      )
      this.syncActressFacesButton(userSettings.value.enableActressFaces)
    }
    this.attach()
    this.syncTitle()

    this.logger.info('新版页面工具组创建完成')

    /*
     * ================================================================================
     * 步骤3：守护工具组位置
     * ================================================================================
     * 目标：优先跟随旧版预览或新版工具栏，并在页面重绘后自动恢复。
     * 操作：
     * 1) 按动画帧合并 DOM 变化
     * 2) 找不到工具栏时使用右下角兜底位置
     */
    this.logger.info('开始监听新版页面工具栏重绘')

    this.observer = new MutationObserver((mutations) => {
      const hasExternalMutation = mutations.some(({ target }) => {
        const element = target instanceof Element ? target : target.parentElement
        if (!element)
          return true
        if (this.host?.contains(element))
          return false
        return !element.closest('[data-115master-addon], [data-115master-grid-panel]')
      })
      if (hasExternalMutation)
        this.scheduleAttach()
    })
    this.observer.observe(document.documentElement, {
      childList: true,
      characterData: true,
      subtree: true,
    })
    const onWindowResize = () => this.scheduleAttach()
    window.addEventListener('resize', onWindowResize)
    this.windowResizeDisposer = () => window.removeEventListener('resize', onWindowResize)

    this.logger.info('新版页面工具栏监听完成')
  }

  /** 创建使用本地图标数据的 Iconify 元素。 */
  private createIcon(data: IconifyIcon): HTMLElementTagNameMap['iconify-icon'] {
    const icon = document.createElement('iconify-icon')
    icon.noobserver = true
    icon.inline = true
    icon.icon = data
    icon.setAttribute('aria-hidden', 'true')
    return icon
  }

  /** 创建遵循 115 原生侧边栏结构与 hover 交互的「影视库」菜单项。 */
  private createSidebarLibraryLink(): HTMLAnchorElement {
    const link = document.createElement('a')
    link.className = 'w-full h-16 flex flex-col items-center justify-center rounded-lg group flex-shrink-0 cursor-pointer relative text-[#6F8396] hover:bg-white hover:text-blue-600'
    link.href = `${MASTER_BASE_URL}/#/library`
    link.target = '_self'
    link.title = t('u1.openLibrary')
    link.ariaLabel = t('u1.openLibrary')
    link.setAttribute('data-115master-sidebar-library', '')
    link.innerHTML = `${SIDEBAR_LIBRARY_ICON_NORMAL}${SIDEBAR_LIBRARY_ICON_HOVER}<span class="leading-tight text-xs">${t('u1.library')}</span>`
    link.addEventListener('click', () => {
      this.dismissSidebarLibraryHint(true)
    })
    return link
  }

  private hasSeenSidebarLibraryHint(): boolean {
    try {
      if (GM_getValue<boolean>(SIDEBAR_LIBRARY_HINT_KEY, false))
        return true
    }
    catch {
      // ignore GM_getValue error and fallback to localStorage
    }
    try {
      return window.localStorage.getItem(SIDEBAR_LIBRARY_HINT_KEY) === '1'
    }
    catch {
      return false
    }
  }

  private markSidebarLibraryHintSeen(): void {
    try {
      GM_setValue(SIDEBAR_LIBRARY_HINT_KEY, true)
    }
    catch {
      // ignore GM_setValue error and fallback to localStorage
    }
    try {
      window.localStorage.setItem(SIDEBAR_LIBRARY_HINT_KEY, '1')
    }
    catch {
      // ignore storage quota errors
    }
  }

  private dismissSidebarLibraryHint(persist = true): void {
    if (persist)
      this.markSidebarLibraryHintSeen()
    this.sidebarHintResizeDisposer?.()
    this.sidebarHintResizeDisposer = null
    this.sidebarHintHost?.remove()
    this.sidebarHintHost = null
  }

  private positionSidebarLibraryHint(): void {
    if (!this.sidebarHintHost)
      return
    const rect = this.sidebarLibraryLink?.getBoundingClientRect()
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      this.sidebarHintHost.hidden = true
      return
    }
    this.sidebarHintHost.hidden = false
    this.sidebarHintHost.style.left = `${Math.round(rect.right + 12)}px`
    this.sidebarHintHost.style.top = `${Math.round(rect.top + rect.height / 2)}px`
  }

  private maybeShowSidebarLibraryHint(): void {
    if (this.hasSeenSidebarLibraryHint() || !this.sidebarLibraryLink?.isConnected)
      return

    if (this.sidebarHintHost?.isConnected) {
      this.positionSidebarLibraryHint()
      return
    }

    const rect = this.sidebarLibraryLink.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0)
      return

    const host = document.createElement('div')
    host.setAttribute('data-115master-sidebar-hint', '')
    host.style.position = 'fixed'
    host.style.zIndex = '2147483646'
    host.style.transform = 'translateY(-50%)'

    const shadow = host.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = `
      :host {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      :host([hidden]) {
        display: none;
      }
      .hint-card {
        position: relative;
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 10px 12px 10px 14px;
        border-radius: 12px;
        border: 1px solid rgba(59, 130, 246, 0.35);
        background: rgba(17, 24, 39, 0.96);
        color: #f8fafc;
        box-shadow: 0 12px 28px rgba(15, 23, 42, 0.32);
        backdrop-filter: blur(12px);
        white-space: nowrap;
      }
      .hint-arrow {
        position: absolute;
        left: -6px;
        top: 50%;
        width: 10px;
        height: 10px;
        background: rgba(17, 24, 39, 0.96);
        border-left: 1px solid rgba(59, 130, 246, 0.35);
        border-bottom: 1px solid rgba(59, 130, 246, 0.35);
        transform: translateY(-50%) rotate(45deg);
      }
      .hint-body {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .hint-title {
        font-size: 13px;
        font-weight: 600;
        color: #ffffff;
        line-height: 1.3;
      }
      .hint-desc {
        font-size: 12px;
        color: #cbd5e1;
        line-height: 1.3;
      }
      .hint-btn {
        border: 0;
        border-radius: 8px;
        padding: 5px 10px;
        background: #2563eb;
        color: #ffffff;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        transition: background-color 120ms ease;
      }
      .hint-btn:hover {
        background: #1d4ed8;
      }
    `

    const card = document.createElement('div')
    card.className = 'hint-card'
    card.setAttribute('role', 'status')

    const arrow = document.createElement('div')
    arrow.className = 'hint-arrow'

    const body = document.createElement('div')
    body.className = 'hint-body'

    const title = document.createElement('div')
    title.className = 'hint-title'
    title.textContent = '影视库已移至侧边栏'

    const desc = document.createElement('div')
    desc.className = 'hint-desc'
    desc.textContent = '点击左侧「影视库」图标即可随时进入'

    body.append(title, desc)

    const dismissBtn = document.createElement('button')
    dismissBtn.type = 'button'
    dismissBtn.className = 'hint-btn'
    dismissBtn.textContent = '知道了'
    dismissBtn.setAttribute('data-115master-sidebar-hint-dismiss', '')
    dismissBtn.addEventListener('click', () => {
      this.dismissSidebarLibraryHint(true)
    })

    card.append(arrow, body, dismissBtn)
    shadow.append(style, card)

    document.body.append(host)
    this.sidebarHintHost = host
    this.positionSidebarLibraryHint()

    const onResize = () => this.positionSidebarLibraryHint()
    window.addEventListener('resize', onResize)
    this.sidebarHintResizeDisposer = () => window.removeEventListener('resize', onResize)
  }

  /** 将「影视库」菜单项嵌入 115 原生左侧边栏；同时保留 115 M 下拉菜单中的影视库入口。 */
  private attachSidebarLibrary(): void {
    const nav = document.querySelector<HTMLElement>('aside.container-leftside nav')
    if (!nav) {
      this.dismissSidebarLibraryHint(false)
      if (this.sidebarLibraryLink?.isConnected)
        this.sidebarLibraryLink.remove()
      return
    }

    this.sidebarLibraryLink ??= this.createSidebarLibraryLink()
    const spacer = Array.from(nav.children).find(
      child => child.tagName === 'DIV' && child.classList.contains('flex-1'),
    ) ?? null

    if (spacer) {
      if (
        this.sidebarLibraryLink.parentElement !== nav
        || this.sidebarLibraryLink.nextElementSibling !== spacer
      ) {
        nav.insertBefore(this.sidebarLibraryLink, spacer)
      }
    }
    else if (this.sidebarLibraryLink.parentElement !== nav) {
      nav.append(this.sidebarLibraryLink)
    }

    this.maybeShowSidebarLibraryHint()
  }

  /** 同步预览开关的图标、状态和提示。 */
  private syncPreviewButton(enabled: boolean): void {
    if (!this.previewButton || !this.previewIcon)
      return

    this.previewButton.classList.toggle('active', enabled)
    this.previewButton.setAttribute('aria-pressed', String(enabled))
    this.previewButton.setAttribute(
      'aria-label',
      enabled ? '关闭视频截图' : '开启视频截图',
    )
    this.previewButton.title = enabled ? '关闭视频截图' : '开启视频截图'
    this.previewIcon.icon = enabled ? officialIcons.eye : officialIcons.eyeOff
  }

  /** 同步介绍开关的图标、状态和提示。 */
  private syncAvInfoButton(enabled: boolean): void {
    if (!this.avInfoButton)
      return

    this.avInfoButton.classList.toggle('active', enabled)
    this.avInfoButton.setAttribute('aria-pressed', String(enabled))
    this.avInfoButton.setAttribute(
      'aria-label',
      enabled ? '关闭作品介绍' : '开启作品介绍',
    )
    this.avInfoButton.title = enabled ? '关闭作品介绍' : '开启作品介绍'
    if (this.avInfoIcon)
      this.avInfoIcon.icon = enabled ? officialIcons.documentTextActive : officialIcons.documentText
  }

  /** 同步头像开关的图标、状态和提示。 */
  private syncActressFacesButton(enabled: boolean): void {
    if (!this.actressFacesButton)
      return

    this.actressFacesButton.classList.toggle('active', enabled)
    this.actressFacesButton.setAttribute('aria-pressed', String(enabled))
    this.actressFacesButton.setAttribute(
      'aria-label',
      enabled ? '关闭演员头像' : '开启演员头像',
    )
    this.actressFacesButton.title = enabled ? '关闭演员头像' : '开启演员头像'
    if (this.actressFacesIcon)
      this.actressFacesIcon.icon = enabled ? officialIcons.personActive : officialIcons.person
  }

  /** 把高频 DOM 变化合并为每帧最多一次位置同步。 */
  private scheduleAttach(): void {
    if (this.scheduledFrame !== null)
      return

    this.scheduledFrame = requestAnimationFrame(() => {
      this.scheduledFrame = null
      this.attach()
      this.resolveSelectionOverlap()
      const now = Date.now()
      if (now - this.lastTitleSyncAt >= 250) {
        this.lastTitleSyncAt = now
        this.syncTitle()
      }
    })
  }

  /** 查找 115 原生“已选中 N 项”操作条容器（选择文件后替换/覆盖新建工具栏）。 */
  private findSelectionBar(): HTMLElement | null {
    const label = Array.from(document.querySelectorAll<HTMLElement>('span, div, p'))
      .find((node) => {
        if (node.children.length > 0 || this.host?.contains(node))
          return false
        if (!/^已选中\s*\d+\s*项$/.test(node.textContent?.trim() ?? ''))
          return false
        const rect = node.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      })
    if (!label)
      return null

    /** 向上找到同时包含操作按钮（如“取消”）的横向容器。 */
    let current: HTMLElement | null = label
    for (let depth = 0; current && depth < 6; depth += 1) {
      const buttons = current.querySelectorAll('button, [role="button"]')
      if (buttons.length >= 3 && current.getBoundingClientRect().width > label.getBoundingClientRect().width * 3)
        return current
      current = current.parentElement
    }
    return null
  }

  /** 选择文件后原生操作条覆盖工具栏时，把插件工具组整体右移到操作条之后；放不下则改为浮动。 */
  private resolveSelectionOverlap(): void {
    const host = this.host
    if (!host)
      return

    const placement = host.getAttribute('data-placement')
    const bar = placement === 'floating' || placement === 'legacy-hidden' ? null : this.findSelectionBar()

    if (!bar) {
      if (host.style.transform)
        host.style.transform = ''
      if (host.dataset.selectionFloating) {
        delete host.dataset.selectionFloating
        this.scheduleAttach()
      }
      return
    }

    /** 先清除位移再测量，避免累加。 */
    host.style.transform = ''
    const hostRect = host.getBoundingClientRect()
    const barRect = bar.getBoundingClientRect()
    const overlaps = hostRect.width > 0
      && hostRect.left < barRect.right
      && hostRect.right > barRect.left
      && hostRect.top < barRect.bottom
      && hostRect.bottom > barRect.top
    if (!overlaps)
      return

    const shift = Math.ceil(barRect.right + 8 - hostRect.left)
    if (hostRect.right + shift <= window.innerWidth - 8) {
      host.style.transform = `translateX(${shift}px)`
      return
    }

    /** 右侧放不下：临时浮动到右下角，选择结束后由 attach 恢复到工具栏。 */
    host.dataset.selectionFloating = '1'
    host.setAttribute('data-placement', 'floating')
    if (host.parentElement !== document.body)
      document.body.append(host)
  }

  /** 浮动回退后低频复查工具栏，覆盖 115 首屏无后续 DOM 变化的情况。 */
  private scheduleToolbarRetry(): void {
    /*
     * ================================================================================
     * 步骤4：复查新版工具栏
     * ================================================================================
     * 目标：新建按钮晚于脚本出现时，工具组仍能从右下角回到工具栏。
     * 数据源：当前工具组位置和新版新建按钮。
     * 操作：
     * 1) 每 500ms 最多复查 20 次
     * 2) 找到工具栏后立即停止计时器
     */
    this.logger.info('开始复查新版页面工具栏位置')

    if (
      !this.host
      || this.host.getAttribute('data-placement') === 'toolbar'
      || this.toolbarRetryId !== null
      || this.toolbarRetryAttempts >= 20
    ) {
      this.logger.info('新版页面工具栏位置无需继续复查')
      return
    }

    // 4.1 用有限次数低频复查补足 MutationObserver 的首屏时序空档。
    this.toolbarRetryAttempts += 1
    this.toolbarRetryId = window.setTimeout(() => {
      this.toolbarRetryId = null
      this.attach()
    }, 500)

    this.logger.info('新版页面工具栏位置复查已安排', this.toolbarRetryAttempts)
  }

  /** 从新版面包屑同步页面标题，不改动面包屑原生节点。 */
  private syncTitle(): void {
    /*
     * ================================================================================
     * 步骤4：同步新版页面标题
     * ================================================================================
     * 目标：恢复旧版按当前目录显示标题的能力。
     * 数据源：新版面包屑中带 title 的按钮。
     * 操作：
     * 1) 读取根目录按钮所在的横向路径容器
     * 2) 按旧版规则倒序拼接路径，只写 document.title
     */
    this.logger.info('开始同步新版页面标题')

    const root = Array.from(document.querySelectorAll<HTMLButtonElement>('button[title]'))
      .find(button => button.title.trim() === '根目录' && button.getBoundingClientRect().width > 0)
    const breadcrumb = root?.closest<HTMLElement>('[class*="overflow-x-auto"]')
    const paths = Array.from(
      breadcrumb?.querySelectorAll<HTMLButtonElement>('button[title]') ?? [],
    )
      .map(button => button.title.trim() || button.textContent?.trim() || '')
      .filter((path, index, all) => path.length > 0 && all.indexOf(path) === index)

    if (paths.length === 0) {
      this.logger.info('新版页面标题同步跳过，无面包屑')
      return
    }

    const titlePaths = paths.length > 1
      ? paths.filter(path => path !== '根目录')
      : paths
    const title = titlePaths.reverse().join(' < ')
    if (title && document.title !== title)
      document.title = title

    this.logger.info('新版页面标题同步完成', title)
  }

  /** 列出顶层页面及其可访问的同源 iframe 文档。 */
  private getAccessibleDocuments(): Document[] {
    /*
     * ================================================================================
     * 步骤1：收集可挂载工具栏的同源文档
     * ================================================================================
     * 目标：让顶层兼容入口能进入旧版 115 的同源文件列表 iframe。
     * 数据源：当前 document 和逐层可访问的 iframe.contentDocument。
     * 操作：
     * 1) 从顶层文档开始广度遍历
     * 2) 忽略跨域、未加载和重复文档
     */
    this.logger.info('开始收集可挂载工具栏的同源文档')

    const documents: Document[] = []
    const pending = [document]
    const visited = new Set<Document>()

    /** 1.1 逐层读取同源 iframe，跨域访问失败不影响其他文档。 */
    while (pending.length > 0) {
      const current = pending.shift()
      if (!current || visited.has(current))
        continue
      visited.add(current)
      documents.push(current)

      current.querySelectorAll('iframe').forEach((frame) => {
        this.watchFrameLoad(frame)
        try {
          if (frame.contentDocument)
            pending.push(frame.contentDocument)
        }
        catch {
          // 跨域 iframe 不属于 115 工具栏挂载范围。
        }
      })
    }

    this.logger.info('可挂载工具栏的同源文档收集完成', documents.length)
    return documents
  }

  /** 监听同源 iframe 完成加载后重新解析工具栏。 */
  private watchFrameLoad(frame: HTMLIFrameElement): void {
    /*
     * ================================================================================
     * 步骤1：监听 iframe 工具栏就绪
     * ================================================================================
     * 目标：旧版文件页晚于顶层兼容入口加载时立即重试挂载。
     * 数据源：当前页面发现的 iframe load 事件。
     * 操作：
     * 1) 每个 iframe 只注册一次监听
     * 2) 加载完成后合并到下一动画帧重新挂载
     */
    if (this.frameLoadDisposers.has(frame))
      return

    this.logger.info('开始监听同源 iframe 工具栏就绪')

    /** 1.1 监听由 destroy 统一移除，避免页面适配销毁后继续回调。 */
    const handleLoad = () => this.scheduleAttach()
    frame.addEventListener('load', handleLoad)
    this.frameLoadDisposers.set(
      frame,
      () => frame.removeEventListener('load', handleLoad),
    )

    this.logger.info('同源 iframe 工具栏就绪监听完成')
  }

  /** 查找旧版页面当前可见的预览开关。 */
  private findLegacyPreviewAnchor(): HTMLElement | null {
    /*
     * ================================================================================
     * 步骤1：定位旧版预览开关
     * ================================================================================
     * 目标：把 Fusion 放到截图所示的预览按钮右侧。
     * 数据源：顶层页面和同源 iframe 内的 .master-preview-switch-btn。
     * 操作：
     * 1) 读取每个可访问文档的预览按钮
     * 2) 返回首个具备可见尺寸的节点
     */
    this.logger.info('开始定位旧版页面预览开关')

    /** 1.1 旧版文件页开关由 TopHeaderMod 创建，类名属于稳定插件契约。 */
    const anchor = this.getAccessibleDocuments()
      .flatMap(current => Array.from(
        current.querySelectorAll<HTMLElement>('.master-preview-switch-btn'),
      ))
      .find((node) => {
        const rect = node.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      }) ?? null

    this.logger.info('旧版页面预览开关定位完成', Boolean(anchor))
    return anchor
  }

  /** 查找旧版搜索页顶栏锚点，避免误挂到左侧纵向导航。 */
  private findLegacyToolbarAnchor(): HTMLElement | null {
    /*
     * ================================================================================
     * 步骤1：定位旧版搜索页顶栏锚点
     * ================================================================================
     * 目标：搜索模式没有预览开关时，仍把 Fusion 放在旧版顶栏，而不是左侧“新建”菜单。
     * 数据源：旧版顶栏 .panel-nav 内的 115Master 入口和顶栏容器。
     * 操作：
     * 1) 优先使用 .master-drive-link 后的同排位置
     * 2) 入口尚未注入时使用 .panel-nav 容器作为同排回退
     */
    this.logger.info('开始定位旧版搜索页顶栏锚点')

    /** 1.1 NavMod 已注入入口时，直接紧跟 115Master。 */
    for (const current of this.getAccessibleDocuments()) {
      const masterLink = Array.from(
        current.querySelectorAll<HTMLElement>('.main-top .panel-nav a.master-drive-link'),
      ).find((node) => {
        const rect = node.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      })
      if (masterLink) {
        this.logger.info('旧版搜索页顶栏锚点定位完成', 'master-drive-link')
        return masterLink
      }
    }

    /** 1.2 入口延迟注入时，先挂到可见顶栏容器，避免落入左侧纵向菜单。 */
    const panelNav = this.getAccessibleDocuments()
      .map(current => current.querySelector<HTMLElement>('.main-top .panel-nav'))
      .find((node) => {
        if (!node)
          return false
        const rect = node.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      }) ?? null

    this.logger.info('旧版搜索页顶栏锚点定位完成', panelNav ? 'panel-nav' : 'none')
    return panelNav
  }

  /** 查找当前可见的 115“新建”按钮。 */
  private findToolbarAnchor(): HTMLElement | null {
    /*
     * ================================================================================
     * 步骤1：定位新版工具栏按钮
     * ================================================================================
     * 目标：只把 Fusion 挂到横向工具栏，不误挂到纵向侧栏里的“新建”。
     * 数据源：新版顶层文档中的可见按钮节点。
     * 操作：
     * 1) 匹配“新建”及其带前缀、下拉箭头变体
     * 2) 排除高而窄的纵向导航容器
     */
    this.logger.info('开始定位新版页面新建按钮')

    const candidates = Array.from(document.querySelectorAll<HTMLElement>(
      'button, a, [role="button"], [class*="cursor-pointer"]',
    ))
    const anchor = candidates.find((node) => {
      const label = node.textContent?.replace(/\s+/g, '').trim()
      const rect = node.getBoundingClientRect()
      return Boolean(
        label
        && /^\+?新建[▼▾⌄]?$/.test(label)
        && rect.width > 0
        && rect.height > 0
        && !this.isVerticalNavigation(node),
      )
    }) ?? null

    this.logger.info('新版页面新建按钮定位完成', Boolean(anchor))
    return anchor
  }

  /** 判断节点是否位于高而窄的纵向导航中。 */
  private isVerticalNavigation(node: HTMLElement): boolean {
    /**
     * ================================================================================
     * 步骤1：过滤纵向导航候选
     * ================================================================================
     * 目标：避免把顶栏工具组插入左侧菜单后被 flex 容器撑满。
     * 数据源：候选节点及其最多六层祖先的布局尺寸和 class。
     * 操作：
     * 1) 识别旧版侧栏命名和纵向 flex 容器
     * 2) 只要命中一项就拒绝当前候选
     */
    let current: HTMLElement | null = node
    for (let depth = 0; current && depth < 6; depth += 1) {
      const rect = current.getBoundingClientRect()
      const style = current.ownerDocument.defaultView?.getComputedStyle(current)
      const className = typeof current.className === 'string' ? current.className : ''
      const namedSide = /(?:^|[-_])(?:side|sidebar)(?:[-_]|$)/i.test(className)
      const verticalFlex = style?.display.includes('flex')
        && style.flexDirection === 'column'
        && rect.height >= 160
        && rect.height > rect.width * 2
      if (namedSide || verticalFlex)
        return true
      current = current.parentElement
    }

    return false
  }

  /** 找到“新建”按钮所属的顶层工具项，避免插入下拉按钮内部。 */
  private findToolbarMount(anchor: HTMLElement): HTMLElement {
    /**
     * ================================================================================
     * 步骤1：解析原生工具栏挂载层
     * ================================================================================
     * 目标：把插件工具组放到“新建”外层工具项后，不撑高原生按钮容器。
     * 数据源：“新建”按钮及其最多六层可见祖先节点。
     * 操作：
     * 1) 跳过只包裹下拉按钮的纵向容器
     * 2) 找到拥有同一水平行可见兄弟节点的工具项
     */
    let current = anchor

    /** 1.1 从按钮向上查找原生工具栏的直接子项。 */
    for (let depth = 0; depth < 6; depth += 1) {
      const parent = current.parentElement
      if (!parent || parent === document.body)
        break

      const currentRect = current.getBoundingClientRect()
      const hasHorizontalPeer = Array.from(parent.children).some((child) => {
        if (!(child instanceof HTMLElement) || child === current || child === this.host)
          return false

        const peerRect = child.getBoundingClientRect()
        if (peerRect.width <= 0 || peerRect.height <= 0)
          return false

        const verticalOverlap = Math.min(currentRect.bottom, peerRect.bottom)
          - Math.max(currentRect.top, peerRect.top)
        const horizontallySeparate = peerRect.right <= currentRect.left + 1
          || peerRect.left >= currentRect.right - 1
        return verticalOverlap > 0 && horizontallySeparate
      })

      /** 1.2 当前节点已有同排兄弟时，它就是应插入其后的工具项。 */
      if (hasHorizontalPeer)
        return current

      current = parent
    }

    return anchor
  }

  /** 把工具组放到“新建”后面，工具栏不存在时回退到 body。 */
  private attach(): void {
    if (!this.host || !document.body)
      return

    if (
      this.host.getAttribute('data-placement') === 'toolbar'
      && this.toolbarMount?.isConnected
      && this.host.parentElement === this.toolbarMount.parentElement
      && this.host.previousElementSibling === this.toolbarMount
      && this.sidebarLibraryLink?.isConnected
    ) {
      return
    }

    /*
     * ================================================================================
     * 步骤1：选择当前页面工具栏挂载点
     * ================================================================================
     * 目标：新版顶层工具栏优先，旧版页面保留原版入口。
     * 数据源：新版顶层“新建”按钮、旧版预览开关和旧版顶栏入口。
     * 操作：
     * 1) 先确认顶层新版工具栏，避免被嵌套旧版 iframe 误判
     * 2) 新版工具栏不存在时再保留旧版入口并卸载 Fusion 宿主
     */
    this.logger.info('开始选择当前页面工具栏挂载点')

    /** 1.1 先解析顶层新版横向工具栏，隔离嵌套旧版 iframe 的节点。 */
    const toolbarAnchor = this.findToolbarAnchor()
    const mount = (toolbarAnchor ? this.findToolbarMount(toolbarAnchor) : null)
      ?? (this.toolbarMount?.isConnected ? this.toolbarMount : null)
    if (mount?.parentElement) {
      if (this.toolbarRetryId !== null)
        window.clearTimeout(this.toolbarRetryId)
      this.toolbarRetryId = null
      this.toolbarRetryAttempts = 0
      this.host.setAttribute('data-placement', 'toolbar')
      this.toolbarMount = mount
      if (this.host.ownerDocument !== mount.ownerDocument)
        mount.ownerDocument.adoptNode(this.host)
      if (
        this.host.parentElement !== mount.parentElement
        || this.host.previousElementSibling !== mount
      ) {
        mount.insertAdjacentElement('afterend', this.host)
      }
      this.attachSidebarLibrary()
      this.logger.info(
        '当前页面工具栏挂载点选择完成',
        'toolbar',
      )
      return
    }

    /** 1.2 顶层没有新版工具栏时，由旧版入口和原版预览控件负责。 */
    const legacyPreview = this.findLegacyPreviewAnchor()
    const legacyToolbar = legacyPreview ? null : this.findLegacyToolbarAnchor()
    if (legacyPreview || legacyToolbar) {
      if (this.toolbarRetryId !== null)
        window.clearTimeout(this.toolbarRetryId)
      this.toolbarRetryId = null
      this.toolbarRetryAttempts = 0
      this.toolbarMount = null
      this.dismissSidebarLibraryHint(false)
      this.sidebarLibraryLink?.remove()
      this.host.remove()
      this.host.setAttribute('data-placement', 'legacy-hidden')
      this.logger.info(
        '检测到旧版页面，保留原版入口并卸载 Fusion 工具组',
        legacyPreview ? 'legacy-preview' : 'legacy-toolbar',
      )
      return
    }

    /** 1.3 选择态替换原生按钮时保留现有工具栏宿主，等待原生层级覆盖。 */
    if (
      this.host.getAttribute('data-placement') === 'toolbar'
      && this.host.parentElement?.isConnected
    ) {
      this.attachSidebarLibrary()
      this.logger.info('当前页面处于选择态，保留现有工具栏挂载')
      return
    }

    this.logger.info('当前页面工具栏挂载点选择完成，使用浮动回退')
    this.host.setAttribute('data-placement', 'floating')
    if (this.host.parentElement !== document.body)
      document.body.append(this.host)
    this.attachSidebarLibrary()
    this.scheduleToolbarRetry()
  }
}

export default OfficialPage
