import type { TopRootSearchParams } from '@/pages/home/global'
import { unsafeWindow } from '$'
import { showPreferencesDialog } from '@/components/Preferences'
import { registerSuperSearchShortcut, showSuperSearchDialog } from '@/components/SuperSearch'
import { MASTER_BASE_URL } from '@/constants'
import { t } from '@/i18n'
import { I } from '@/icons'
import { BaseMod } from '@/pages/home/BaseMod'
import { appLogger } from '@/utils/logger'
import { getUrlParams } from '@/utils/url'
import { userSettings } from '@/utils/userSettings'
import './index.css'
import 'iconify-icon'

/**
 * 顶部导航栏修改器
 * @description
 * 1. 保留官方云下载按钮，不再注入插件版离线下载入口
 * 2. 添加预览切换开关
 */
export class TopHeaderMod extends BaseMod {
  private readonly logger = appLogger.sub('TopHeaderMod')
  private menuObserver: ResizeObserver | null = null
  private menuFrame: number | null = null
  private overlapObserver: MutationObserver | null = null
  private overlapFrame: number | null = null
  private resizeHandler: (() => void) | null = null
  private cluster: HTMLDivElement | null = null
  private clusterHost: HTMLElement | null = null
  private settingDisposers: Array<() => void> = []
  private shortcutDisposer: (() => void) | null = null

  constructor() {
    super()
    this.init()
  }

  /** 顶部导航栏节点 */
  get topHeaderNode() {
    return document.querySelector(unsafeWindow.Main.CONFIG.TopPanelBox)
      ?.firstElementChild as HTMLElement
  }

  /** 面包屑路径栏节点（右侧留白充裕，优先承载插件按钮组） */
  get listTopHeaderNode() {
    return document.querySelector<HTMLElement>('.list-topheader')
  }

  /** 销毁 */
  destroy() {
    /*
     * ================================================================================
     * 步骤1：释放顶栏增强
     * ================================================================================
     * 目标：页面重绘或路由切换后不残留观察器、设置监听与重复按钮。
     * 操作：
     * 1) 停止尺寸监听并取消待处理的布局任务
     * 2) 释放设置监听并移除 Fusion 注入的按钮组
     */
    this.logger.info('开始释放旧版页面顶栏增强')

    this.menuObserver?.disconnect()
    this.menuObserver = null
    if (this.menuFrame !== null)
      cancelAnimationFrame(this.menuFrame)
    this.menuFrame = null
    this.overlapObserver?.disconnect()
    this.overlapObserver = null
    if (this.overlapFrame !== null)
      cancelAnimationFrame(this.overlapFrame)
    this.overlapFrame = null
    if (this.resizeHandler)
      window.removeEventListener('resize', this.resizeHandler)
    this.resizeHandler = null
    this.shortcutDisposer?.()
    this.shortcutDisposer = null
    this.settingDisposers.forEach(dispose => dispose())
    this.settingDisposers = []
    this.cluster?.remove()
    this.cluster = null
    this.clusterHost?.classList.remove('master-has-topbar-cluster')
    this.clusterHost = null

    this.logger.info('旧版页面顶栏增强释放完成')
  }

  /** 初始化 */
  private init() {
    if (!this.topHeaderNode)
      return
    const params = getUrlParams<TopRootSearchParams>(
      top?.window.location.search ?? '',
    )
    if (params.mode === 'search') {
      return
    }
    this.addMasterTopbarCluster()
    this.shortcutDisposer = registerSuperSearchShortcut()
    this.watchContextMenuPosition()
    this.watchClusterOverlap()
  }

  /**
   * 监听官方选中态工具栏（已选中 N 项 + 下载/复制到/移动…）的出现与变化，
   * 避免插件按钮组压在其上：检测到重叠时整体后移到官方按钮之后。
   */
  private watchClusterOverlap() {
    const root = this.clusterHost?.parentElement
    if (!root || !this.cluster)
      return
    const cluster = this.cluster
    this.overlapObserver = new MutationObserver((records) => {
      if (records.every(r => cluster.contains(r.target)))
        return
      this.scheduleClusterOverlapFix()
    })
    this.overlapObserver.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden'],
    })
    this.resizeHandler = () => this.scheduleClusterOverlapFix()
    window.addEventListener('resize', this.resizeHandler)
    this.scheduleClusterOverlapFix()
  }

  private scheduleClusterOverlapFix() {
    if (this.overlapFrame !== null)
      return
    this.overlapFrame = requestAnimationFrame(() => {
      this.overlapFrame = null
      this.resolveClusterOverlap()
    })
  }

  /** 若按钮组与官方元素相交，则平移到其右侧；右侧放不下则暂时隐藏 */
  private resolveClusterOverlap() {
    const cluster = this.cluster
    if (!cluster)
      return
    cluster.style.transform = ''
    cluster.style.visibility = ''
    const rect = cluster.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0)
      return

    const y = rect.top + rect.height / 2
    const xs = [rect.left + 4, rect.left + rect.width / 2, rect.right - 4]
    let branch: HTMLElement | null = null
    for (const x of xs) {
      for (const el of document.elementsFromPoint(x, y)) {
        if (!(el instanceof HTMLElement) || cluster.contains(el) || el.contains(cluster))
          continue
        let node: HTMLElement = el
        while (node.parentElement && !node.parentElement.contains(cluster))
          node = node.parentElement
        branch = node
        break
      }
      if (branch)
        break
    }
    if (!branch)
      return

    let extent = Number.NEGATIVE_INFINITY
    const candidates = [branch, ...Array.from(branch.querySelectorAll<HTMLElement>('*'))]
    for (const el of candidates) {
      if (el.childElementCount > 0 || cluster.contains(el))
        continue
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0 || r.bottom < rect.top || r.top > rect.bottom)
        continue
      extent = Math.max(extent, r.right)
    }
    if (!Number.isFinite(extent))
      return

    const shift = extent + 12 - rect.left
    if (shift <= 0)
      return
    const viewportWidth = document.documentElement.clientWidth
    if (rect.right + shift > viewportWidth - 8) {
      cluster.style.visibility = 'hidden'
      return
    }
    cluster.style.transform = `translateX(${Math.ceil(shift)}px)`
  }

  /**
   * 添加注入按钮组
   * @description 优先挂载在 .list-topheader（面包屑栏）右侧，避免挤入已满载的顶部操作栏
   * 造成换行与浮动错位；若页面不存在 .list-topheader，则回退到顶部操作栏末尾。
   */
  private addMasterTopbarCluster() {
    const cluster = document.createElement('div')
    cluster.classList.add('master-topbar-cluster')
    cluster.setAttribute('role', 'group')
    cluster.setAttribute('aria-label', t('u1.clusterAria'))
    cluster.append(
      this.createSuperSearchButton(),
      this.createPreviewSwitchButton(),
      this.createAvInfoSwitchButton(),
      this.createActressFacesSwitchButton(),
      this.createSettingsButton(),
      this.createLibraryButton(),
    )

    const listHeader = this.listTopHeaderNode
    const useListHeader = Boolean(
      listHeader && window.getComputedStyle(listHeader).display !== 'none',
    )
    const host = useListHeader ? listHeader : this.topHeaderNode
    if (!host)
      return

    if (useListHeader && listHeader) {
      listHeader.classList.add('master-has-topbar-cluster')
    }
    host.append(cluster)
    this.cluster = cluster
    this.clusterHost = host
  }

  /** 创建预览切换开关 */
  private createPreviewSwitchButton() {
    /*
     * ================================================================================
     * 步骤1：创建旧版文件预览开关
     * ================================================================================
     * 目标：让旧版 iframe 内真实开关同步图标状态、提示和无障碍属性。
     * 数据源：USER_SETTINGS.enableFilelistPreview。
     * 操作：
     * 1) 按当前设置初始化 active、title 和 aria-pressed
     * 2) 点击后持久化设置并响应外部偏好设置变更
     */
    this.logger.info('开始创建旧版文件预览开关')

    /** 1.1 创建按钮和离线图标。 */
    const button = document.createElement('a')
    button.classList.add('master-topbar-btn', 'master-preview-switch-btn')
    button.href = 'javascript:void(0)'
    button.setAttribute('role', 'button')
    button.innerHTML = `
      <iconify-icon class="preview-off" icon="${I.PREVIEW_OFF}" noobserver></iconify-icon>
      <iconify-icon class="preview-on" icon="${I.PREVIEW_ON}" noobserver></iconify-icon>
      <span>${t('u1.preview')}</span>
    `

    /** 1.2 集中同步可见状态和辅助属性。 */
    const syncState = (enabled = userSettings.value.enableFilelistPreview) => {
      button.classList.toggle('active', enabled)
      button.setAttribute('aria-pressed', String(enabled))
      const text = enabled ? t('u1.previewOn') : t('u1.previewOff')
      button.setAttribute('aria-label', text)
      button.title = text
      const label = button.querySelector('span')
      if (label)
        label.textContent = t('u1.preview')
    }
    syncState()
    this.settingDisposers.push(
      userSettings.watch('enableFilelistPreview', (_, enabled) => syncState(enabled)),
      userSettings.watch('language', () => syncState()),
    )

    /** 1.3 点击后写入设置，并同步本 iframe 中的真实开关。 */
    button.onclick = () => {
      userSettings.value.enableFilelistPreview
        = !userSettings.value.enableFilelistPreview
    }
    this.logger.info('旧版文件预览开关创建完成')
    return button
  }

  /** 创建作品介绍切换开关 */
  private createAvInfoSwitchButton() {
    const button = document.createElement('a')
    button.classList.add('master-topbar-btn', 'master-control-btn', 'master-av-switch-btn')
    button.href = 'javascript:void(0)'
    button.setAttribute('role', 'button')
    button.innerHTML = `
      <iconify-icon icon="${I.DOCUMENT}" noobserver></iconify-icon>
      <span>${t('u1.avInfo')}</span>
    `
    const syncState = (enabled = userSettings.value.enableAvInfo) => {
      button.classList.toggle('active', enabled)
      button.setAttribute('aria-pressed', String(enabled))
      const text = enabled ? t('u1.avInfoOn') : t('u1.avInfoOff')
      button.setAttribute('aria-label', text)
      button.title = text
      const label = button.querySelector('span')
      if (label)
        label.textContent = t('u1.avInfo')
    }
    syncState()
    this.settingDisposers.push(
      userSettings.watch('enableAvInfo', (_, enabled) => syncState(enabled)),
      userSettings.watch('language', () => syncState()),
    )

    button.onclick = () => {
      userSettings.value.enableAvInfo = !userSettings.value.enableAvInfo
    }
    return button
  }

  /** 创建演员头像切换开关 */
  private createActressFacesSwitchButton() {
    const button = document.createElement('a')
    button.classList.add('master-topbar-btn', 'master-control-btn', 'master-actress-switch-btn')
    button.href = 'javascript:void(0)'
    button.setAttribute('role', 'button')
    button.innerHTML = `
      <iconify-icon icon="${I.ACCOUNT}" noobserver></iconify-icon>
      <span>${t('u1.actress')}</span>
    `
    const syncState = (enabled = userSettings.value.enableActressFaces) => {
      button.classList.toggle('active', enabled)
      button.setAttribute('aria-pressed', String(enabled))
      const text = enabled ? t('u1.actressOn') : t('u1.actressOff')
      button.setAttribute('aria-label', text)
      button.title = text
      const label = button.querySelector('span')
      if (label)
        label.textContent = t('u1.actress')
    }
    syncState()
    this.settingDisposers.push(
      userSettings.watch('enableActressFaces', (_, enabled) => syncState(enabled)),
      userSettings.watch('language', () => syncState()),
    )

    button.onclick = () => {
      userSettings.value.enableActressFaces = !userSettings.value.enableActressFaces
    }
    return button
  }

  /** 创建超级搜索按钮 */
  private createSuperSearchButton() {
    const button = document.createElement('a')
    button.classList.add('master-topbar-btn', 'master-control-btn', 'master-super-search-btn')
    button.href = 'javascript:void(0)'
    button.setAttribute('role', 'button')
    button.innerHTML = `
      <iconify-icon icon="${I.SEARCH}" noobserver></iconify-icon>
      <span>${t('u1.search')}</span>
    `
    const syncText = () => {
      button.title = t('header.superSearchTip')
      button.setAttribute('aria-label', t('header.superSearch'))
      const label = button.querySelector('span')
      if (label)
        label.textContent = t('u1.search')
    }
    syncText()
    this.settingDisposers.push(userSettings.watch('language', syncText))
    button.onclick = () => {
      showSuperSearchDialog()
    }
    return button
  }

  /** 创建偏好设置按钮 */
  private createSettingsButton() {
    const button = document.createElement('a')
    button.classList.add('master-topbar-btn', 'master-control-btn', 'master-settings-btn')
    button.href = 'javascript:void(0)'
    button.setAttribute('role', 'button')
    button.innerHTML = `
      <iconify-icon icon="${I.SETTINGS}" noobserver></iconify-icon>
      <span>${t('u1.settings')}</span>
    `
    const syncText = () => {
      button.title = t('pref.title')
      button.setAttribute('aria-label', t('pref.title'))
      const label = button.querySelector('span')
      if (label)
        label.textContent = t('u1.settings')
    }
    syncText()
    this.settingDisposers.push(userSettings.watch('language', syncText))
    button.onclick = () => {
      showPreferencesDialog()
    }
    return button
  }

  /** 创建影视库入口按钮 */
  private createLibraryButton() {
    const button = document.createElement('a')
    button.classList.add('master-topbar-btn', 'master-control-btn', 'master-library-btn')
    button.href = `${MASTER_BASE_URL}/#/library`
    button.target = '_top'
    button.innerHTML = `
      <iconify-icon icon="${I.LIBRARY}" noobserver></iconify-icon>
      <span>${t('u1.library')}</span>
    `
    const syncText = () => {
      button.title = t('u1.openLibrary')
      button.setAttribute('aria-label', t('u1.openLibrary'))
      const label = button.querySelector('span')
      if (label)
        label.textContent = t('u1.library')
    }
    syncText()
    this.settingDisposers.push(userSettings.watch('language', syncText))
    return button
  }

  /** 修正右键菜单位置 */
  private fixContextMenuPosition(name: string) {
    const tabNode = document.querySelector<HTMLElement>(
      `[data-dropdown-tab="${name}"]`,
    )
    const contextMenuNode = document.querySelector<HTMLElement>(
      `[data-dropdown-content="${name}"]`,
    )
    if (!tabNode || !contextMenuNode)
      return
    const tabRect = tabNode.getBoundingClientRect()
    contextMenuNode.style.left = `${tabRect.left}px`
  }

  /** 跟随顶栏布局变化修正下拉菜单位置。 */
  private watchContextMenuPosition() {
    /*
     * ================================================================================
     * 步骤1：监听顶栏布局
     * ================================================================================
     * 目标：图标、字体或新版官方 DOM 延迟布局后，下拉菜单仍对齐触发按钮。
     * 操作：
     * 1) 用 ResizeObserver 捕获顶栏尺寸变化
     * 2) 在下一帧统一重算上传与新建菜单坐标
     */
    this.logger.info('开始监听旧版页面顶栏布局')

    const update = () => {
      if (this.menuFrame !== null)
        cancelAnimationFrame(this.menuFrame)
      this.menuFrame = requestAnimationFrame(() => {
        this.fixContextMenuPosition('upload_btn_add_dir')
        this.fixContextMenuPosition('create_new_add_dir')
        this.menuFrame = null
      })
    }

    this.menuObserver = new ResizeObserver(update)
    this.menuObserver.observe(this.topHeaderNode)
    update()

    this.logger.info('旧版页面顶栏布局监听完成')
  }
}
