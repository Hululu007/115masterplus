import { MASTER_BASE_URL } from '@/constants'
import { BaseMod } from '@/pages/home/BaseMod'
import { SIDEBAR_LIBRARY_ICON_HOVER, SIDEBAR_LIBRARY_ICON_NORMAL } from '@/pages/official/icons'

const SIDEBAR_STYLE_ID = 'master-sidebar-library-style'

const SIDEBAR_STYLE = `
.master-sidebar-library {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 60px;
  flex: 0 0 60px;
  box-sizing: border-box;
  color: #6f8396;
  font-size: 12px;
  line-height: 1.2;
  text-decoration: none;
  cursor: pointer;
}
.master-sidebar-library:hover { color: #2877f8; background: #fff; }
.master-sidebar-library svg { display: block; width: 24px; height: 24px; margin-bottom: 4px; }
.master-sidebar-library svg.hidden { display: none; }
.master-sidebar-library:hover svg.block { display: none; }
.master-sidebar-library:hover svg.hidden { display: block; }
`

/**
 * 导航栏修改器
 * @description 添加 Master Drive 入口
 */
export default class NavMod extends BaseMod {
  private sidebarObserver: MutationObserver | null = null
  private sidebarFrame: number | null = null
  private sidebarLink: HTMLAnchorElement | null = null

  constructor() {
    super()
    this.init()
  }

  /**
   * 销毁
   */
  destroy(): void {
    this.sidebarObserver?.disconnect()
    this.sidebarObserver = null
    if (this.sidebarFrame !== null)
      cancelAnimationFrame(this.sidebarFrame)
    this.sidebarFrame = null
    this.sidebarLink?.remove()
    this.sidebarLink = null
  }

  /**
   * 初始化
   */
  private init(): void {
    const topDocument = window?.top?.document
    if (!topDocument) {
      console.error('topDocument 节点不存在')
      return
    }

    const panelNavNode = topDocument?.querySelector('.panel-nav')

    if (!panelNavNode) {
      console.error('panel-nav 节点不存在')
      return
    }

    this.watchSidebarLibrary(topDocument)

    if (panelNavNode.querySelector('.master-drive-link')) {
      return
    }

    const masterDriveLinkNode = topDocument.createElement('a')
    masterDriveLinkNode.classList.add('master-drive-link')
    masterDriveLinkNode.href = 'https://115.com/web/lixian/master/#/library'
    masterDriveLinkNode.innerHTML = `
      <span>115Master</span>
    `
    masterDriveLinkNode.target = '_self'
    panelNavNode.appendChild(masterDriveLinkNode)
  }

  /**
   * 将「影视库」菜单项植入旧版左侧纵向导航 `.top-side`（与 U2 侧边栏一致），
   * 导航异步渲染或重绘后自动补挂。
   */
  private watchSidebarLibrary(topDocument: Document): void {
    const attach = () => {
      const side = topDocument.querySelector<HTMLElement>('.top-side')
      if (!side)
        return
      if (!topDocument.getElementById(SIDEBAR_STYLE_ID)) {
        const style = topDocument.createElement('style')
        style.id = SIDEBAR_STYLE_ID
        style.textContent = SIDEBAR_STYLE
        topDocument.head.append(style)
      }
      if (!this.sidebarLink) {
        const link = topDocument.createElement('a')
        link.className = 'master-sidebar-library'
        link.href = `${MASTER_BASE_URL}/#/library`
        link.target = '_self'
        link.title = '打开 115Master 影视库'
        link.setAttribute('aria-label', '打开 115Master 影视库')
        link.innerHTML = `${SIDEBAR_LIBRARY_ICON_NORMAL}${SIDEBAR_LIBRARY_ICON_HOVER}<span>影视库</span>`
        this.sidebarLink = link
      }
      if (this.sidebarLink.parentElement !== side)
        side.append(this.sidebarLink)
    }

    attach()
    this.sidebarObserver = new MutationObserver((records) => {
      if (this.sidebarLink && records.every(r => this.sidebarLink!.contains(r.target)))
        return
      if (this.sidebarFrame !== null)
        return
      this.sidebarFrame = requestAnimationFrame(() => {
        this.sidebarFrame = null
        attach()
      })
    })
    this.sidebarObserver.observe(topDocument.body, { childList: true, subtree: true })
  }
}
