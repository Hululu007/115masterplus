#!/usr/bin/env node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import {
  DEFAULT_QR_APP,
  SUPPORTED_QR_APPS,
  canAutoOpenGui,
  exchangeQrCodeForCookie,
  fetchTerminalQr,
  normalizeQrApp,
  openQrImageInViewer,
  pollQrStatus,
  readSavedQrApp,
  requestQrToken,
  verifyCookie,
} from './qr-login.mjs'

const LOGIN_TIMEOUT_MS = 5 * 60 * 1000

function printHelp() {
  console.log(`115 MCP 独立终端扫码登录工具（免开浏览器，多机分配不同槽位互不踢线）

用法:
  node login.mjs [选项]

选项:
  --app <name>      指定 115 客户端槽位（续期时自动复用上次槽位，首次默认: ${DEFAULT_QR_APP}）
  --config <path>   指定 Cookie 配置文件路径（默认: ~/.115-mcp/config.json）
  --open            强制自动弹出二维码图片窗口（桌面环境已默认开启）
  --no-open         禁用自动弹出二维码图片窗口（仅在终端显示）
  --no-verify       跳过登录后 /files 接口连通性校验
  --list-apps       列出支持的客户端槽位及多机分配建议
  -h, --help        显示帮助信息

多机推荐槽位（不同槽位同时在线互不踢线）:
  - 日常浏览器: web (A1)
  - Mac 端 MCP: --app alipaymini
  - 4090 端 MCP: --app tv
  - 其他备用机: --app wechatmini / harmony / ipad`)
}

function printApps() {
  console.log(`支持的 115 客户端槽位：\n  ${SUPPORTED_QR_APPS.join(', ')}\n`)
  console.log('建议分配：Mac 用 alipaymini，远端 4090 用 tv，日常浏览器保留 web。')
}

function parseArgs(argv) {
  const opts = {
    app: DEFAULT_QR_APP,
    appExplicit: false,
    config: process.env.MCP_115_CONFIG ?? path.join(os.homedir(), '.115-mcp', 'config.json'),
    verify: true,
    open: canAutoOpenGui(),
    help: false,
    listApps: false,
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') {
      opts.help = true
    }
    else if (arg === '--list-apps') {
      opts.listApps = true
    }
    else if (arg === '--no-verify') {
      opts.verify = false
    }
    else if (arg === '--open') {
      opts.open = true
    }
    else if (arg === '--no-open') {
      opts.open = false
    }
    else if (arg.startsWith('--app=')) {
      opts.app = arg.slice('--app='.length)
      opts.appExplicit = true
    }
    else if (arg === '--app') {
      const next = argv[++i]
      if (!next)
        throw new Error('--app 需要提供客户端标识')
      opts.app = next
      opts.appExplicit = true
    }
    else if (arg.startsWith('--config=')) {
      opts.config = arg.slice('--config='.length)
    }
    else if (arg === '--config') {
      const next = argv[++i]
      if (!next)
        throw new Error('--config 需要提供文件路径')
      opts.config = next
    }
    else {
      throw new Error(`未知参数：${arg}`)
    }
  }
  return opts
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    printHelp()
    return
  }
  if (opts.listApps) {
    printApps()
    return
  }

  let targetApp = opts.app
  if (!opts.appExplicit) {
    const savedApp = readSavedQrApp(opts.config)
    if (savedApp) {
      targetApp = savedApp
      console.log(`[115-mcp] 复用本机已绑定槽位：${savedApp}`)
    }
  }

  const app = normalizeQrApp(targetApp)
  console.log(`[115-mcp] 正在申请登录二维码（目标槽位：${app}）...`)
  const token = await requestQrToken()

  const terminalQr = await fetchTerminalQr(token.qrImageUrl)
  if (terminalQr) {
    console.log('')
    console.log(terminalQr)
    console.log('')
  }
  console.log(`请使用手机 115 App 扫码确认（目标槽位：${app}）：`)
  console.log(`二维码图片链接：${token.qrImageUrl}`)
  if (opts.open) {
    const openRes = await openQrImageInViewer(token.qrImageUrl)
    if (openRes.opened)
      console.log(`已自动弹出二维码窗口：${openRes.imagePath}`)
  }

  const deadline = Date.now() + LOGIN_TIMEOUT_MS
  let lastState = ''
  while (Date.now() < deadline) {
    const status = await pollQrStatus(token)
    if (status.state !== lastState) {
      lastState = status.state
      if (status.state === 'scanned')
        console.log('[115-mcp] 已扫码，请在手机 115 App 上点击确认登录...')
    }
    if (status.state === 'confirmed')
      break
    if (status.state === 'expired')
      throw new Error(status.message || '二维码已过期，请重新运行命令')
    await new Promise(resolve => setTimeout(resolve, 1500))
  }

  if (lastState !== 'confirmed' && Date.now() >= deadline)
    throw new Error('扫码等待超时（5 分钟），请重新运行命令')

  const { cookie, uidSlot } = await exchangeQrCodeForCookie(token.uid, app)
  fs.mkdirSync(path.dirname(opts.config), { recursive: true })
  fs.writeFileSync(
    opts.config,
    JSON.stringify({ cookie, app, uidSlot, updatedAt: Date.now() }, null, 2),
    { encoding: 'utf8', mode: 0o600 },
  )

  let verified = null
  let verifyError = null
  if (opts.verify) {
    const check = await verifyCookie(cookie)
    verified = check.ok
    verifyError = check.error
  }

  console.log('\n[115-mcp] 登录成功！')
  console.log(`  配置文件: ${opts.config}`)
  console.log(`  客户端槽位: ${app}${uidSlot ? ` (slot=${uidSlot})` : ''}`)
  if (opts.verify)
    console.log(`  接口校验: ${verified ? '通过 (/files)' : `失败 (${verifyError})`}`)
}

main().catch((err) => {
  console.error(`[115-mcp] 登录失败：${err instanceof Error ? err.message : String(err)}`)
  process.exitCode = 1
})
