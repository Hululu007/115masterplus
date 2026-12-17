import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
// eslint-disable-next-line test/no-import-node-test
import { describe, it } from 'node:test'
import { deflateSync } from 'node:zlib'
import {
  canAutoOpenGui,
  decodePngToTerminalQr,
  exchangeQrCodeForCookie,
  extractUidSlot,
  formatCookieObject,
  normalizeQrApp,
  openQrImageInViewer,
  pollQrStatus,
  readSavedQrApp,
  requestQrToken,
  shouldPreserveIndependentSlot,
  verifyCookie,
} from '../qr-login.mjs'

function crc32(buf) {
  let c = 0xFFFFFFFF
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]
    for (let k = 0; k < 8; k++)
      c = (c >>> 1) ^ (c & 1 ? 0xEDB88320 : 0)
  }
  return (c ^ 0xFFFFFFFF) >>> 0
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(data.length, 0)
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf])
}

function buildGrayscalePng(width, height, isDarkAt) {
  const sig = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bitDepth
  ihdr[9] = 0 // grayscale
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const raw = Buffer.alloc(height * (1 + width))
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width)
    raw[rowStart] = 0
    for (let x = 0; x < width; x++)
      raw[rowStart + 1 + x] = isDarkAt(x, y) ? 0 : 255
  }

  const idat = deflateSync(raw)
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ])
}

function mockJsonResponse(data, ok = true, status = 200) {
  return {
    ok,
    status,
    text: async () => JSON.stringify(data),
  }
}

describe('mcp-115 独立扫码登录', () => {
  it('normalizeQrApp 仅允许白名单内的客户端标识并规范化大小写', () => {
    assert.equal(normalizeQrApp(undefined), 'tv')
    assert.equal(normalizeQrApp('tv'), 'tv')
    assert.equal(normalizeQrApp('  ALIPAYMINI  '), 'alipaymini')
    assert.throws(() => normalizeQrApp('my-custom-app'), /不支持的 115 客户端标识/)
  })

  it('extractUidSlot 仅提取端槽位标识而不泄露完整 UID', () => {
    assert.equal(extractUidSlot('UID=27296899_A1_1797489640; CID=abc; SEID=def'), 'A1')
    assert.equal(extractUidSlot('27296899_H1_1797489640'), 'H1')
    assert.equal(extractUidSlot('CID=abc; UID=12345_R2_999'), 'R2')
    assert.equal(extractUidSlot('CID=abc'), null)
  })

  it('formatCookieObject 格式化 Cookie 并校验 UID/CID/SEID 必填项', () => {
    const cookie = formatCookieObject({
      UID: '1_H1_2',
      CID: 'cid-val',
      SEID: 'seid-val',
      KID: 'kid-val',
    })
    assert.equal(cookie, 'UID=1_H1_2; CID=cid-val; SEID=seid-val; KID=kid-val')
    assert.throws(() => formatCookieObject({ UID: '1_H1_2', CID: 'cid-val' }), /SEID/)
  })

  it('requestQrToken / pollQrStatus / exchangeQrCodeForCookie / verifyCookie 完整流程可用', async () => {
    const mockFetch = async (url, init) => {
      if (url.includes('/api/1.0/web/1.0/token')) {
        return mockJsonResponse({
          state: 1,
          data: { uid: 'qr-uid-1', time: 1700000000, sign: 'sig-1', qrcode: 'https://115.com/qr/1' },
        })
      }
      if (url.includes('/get/status/')) {
        if (url.includes('uid=qr-uid-1'))
          return mockJsonResponse({ state: 1, data: { status: 2 } })
        if (url.includes('uid=qr-scan'))
          return mockJsonResponse({ state: 1, data: { status: 1 } })
        if (url.includes('uid=qr-exp'))
          return mockJsonResponse({ state: 0, code: 40199002, data: { status: -1 } })
        return mockJsonResponse({ state: 1, data: { status: 0 } })
      }
      if (url.includes('/app/1.0/alipaymini/1.0/login/qrcode')) {
        assert.equal(init.method, 'POST')
        assert.match(String(init.body), /account=qr-uid-1/)
        return mockJsonResponse({
          state: 1,
          data: {
            cookie: {
              UID: '10001_H1_1700000000',
              CID: 'c-1',
              SEID: 's-1',
              KID: 'k-1',
            },
          },
        })
      }
      if (url.includes('webapi.115.com/files')) {
        assert.match(String(init.headers.cookie), /UID=10001_H1_1700000000/)
        return mockJsonResponse({ state: true, count: 0, data: [] })
      }
      throw new Error(`unexpected url: ${url}`)
    }

    const token = await requestQrToken(mockFetch)
    assert.equal(token.uid, 'qr-uid-1')
    assert.match(token.qrImageUrl, /uid=qr-uid-1/)

    assert.equal((await pollQrStatus({ uid: 'qr-wait', time: '1', sign: 's' }, mockFetch)).state, 'waiting')
    assert.equal((await pollQrStatus({ uid: 'qr-scan', time: '1', sign: 's' }, mockFetch)).state, 'scanned')
    assert.equal((await pollQrStatus({ uid: 'qr-exp', time: '1', sign: 's' }, mockFetch)).state, 'expired')
    assert.equal((await pollQrStatus(token, mockFetch)).state, 'confirmed')

    const exchanged = await exchangeQrCodeForCookie(token.uid, 'alipaymini', mockFetch)
    assert.equal(exchanged.app, 'alipaymini')
    assert.equal(exchanged.uidSlot, 'H1')
    assert.match(exchanged.cookie, /SEID=s-1/)

    const verified = await verifyCookie(exchanged.cookie, mockFetch)
    assert.deepEqual(verified, { ok: true, error: null })
  })

  it('decodePngToTerminalQr 可将真实 PNG 二维码渲染为 Unicode 半块字符图', () => {
    // 构造 21x21 二维码（2px/模块 + 2px 白边 => 46x46 像素），左上角含 7x7 finder pattern
    const modules = 21
    const scale = 2
    const pad = 2
    const size = modules * scale + pad * 2
    const png = buildGrayscalePng(size, size, (px, py) => {
      const mx = Math.floor((px - pad) / scale)
      const my = Math.floor((py - pad) / scale)
      if (mx < 0 || my < 0 || mx >= modules || my >= modules)
        return false
      // 左上角 7x7 定位块
      if (mx < 7 && my < 7) {
        if (mx === 0 || mx === 6 || my === 0 || my === 6)
          return true
        return mx >= 2 && mx <= 4 && my >= 2 && my <= 4
      }
      // 右上角 / 左下角边界确保包围盒为 21x21
      if ((mx === modules - 1 && my === 0) || (mx === 0 && my === modules - 1) || (mx === modules - 1 && my === modules - 1))
        return true
      return (mx + my) % 2 === 0
    })

    const ascii = decodePngToTerminalQr(png)
    const lines = ascii.split('\n')
    assert.ok(lines.length >= 10)
    assert.match(ascii, /[█▀▄]/)
  })

  it('canAutoOpenGui 按桌面/SSH/无头环境准确判断是否自动弹码', () => {
    assert.equal(canAutoOpenGui({}, 'darwin'), true)
    assert.equal(canAutoOpenGui({}, 'win32'), true)
    assert.equal(canAutoOpenGui({ DISPLAY: ':0' }, 'linux'), true)
    assert.equal(canAutoOpenGui({ WAYLAND_DISPLAY: 'wayland-0' }, 'linux'), true)
    assert.equal(canAutoOpenGui({}, 'linux'), false)
    assert.equal(canAutoOpenGui({ SSH_CONNECTION: '1.2.3.4 22' }, 'darwin'), false)
    assert.equal(canAutoOpenGui({ SSH_TTY: '/dev/pts/0' }, 'linux'), false)
    assert.equal(canAutoOpenGui({ CI: 'true' }, 'darwin'), false)
  })

  it('readSavedQrApp 复用已保存的合法槽位并忽略非法或缺失配置', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-115-qr-test-'))
    try {
      const validPath = path.join(tmpDir, 'valid.json')
      fs.writeFileSync(validPath, JSON.stringify({ cookie: 'UID=1_R2_3', app: 'ALIPAYMINI' }))
      assert.equal(readSavedQrApp(validPath), 'alipaymini')

      const invalidPath = path.join(tmpDir, 'invalid.json')
      fs.writeFileSync(invalidPath, JSON.stringify({ cookie: 'UID=1_R2_3', app: 'unknown-app' }))
      assert.equal(readSavedQrApp(invalidPath), null)

      assert.equal(readSavedQrApp(path.join(tmpDir, 'missing.json')), null)
    }
    finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('openQrImageInViewer 下载二维码 PNG 并拉起系统图片查看器', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-115-open-test-'))
    try {
      const pngBytes = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
      const spawnCalls = []
      const mockFetch = async () => ({
        ok: true,
        status: 200,
        arrayBuffer: async () => pngBytes.buffer.slice(pngBytes.byteOffset, pngBytes.byteOffset + pngBytes.byteLength),
      })
      const mockSpawn = (cmd, args, opts) => {
        spawnCalls.push({ cmd, args, opts })
        return { unref() {} }
      }

      const res = await openQrImageInViewer('https://qrcodeapi.115.com/api/1.0/web/1.0/qrcode?uid=u1', {
        fetchImpl: mockFetch,
        tmpDir,
        platform: 'darwin',
        spawnImpl: mockSpawn,
      })

      assert.equal(res.opened, true)
      assert.equal(res.error, null)
      assert.ok(fs.existsSync(res.imagePath))
      assert.equal(spawnCalls.length, 1)
      assert.equal(spawnCalls[0].cmd, 'open')
      assert.deepEqual(spawnCalls[0].args, [res.imagePath])
    }
    finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('shouldPreserveIndependentSlot 保护独立扫码槽位不被网页 A1 Cookie 覆盖', () => {
    const a1Cookie = 'UID=10001_A1_1700000000; CID=c; SEID=s'
    const r1Cookie = 'UID=10001_R1_1700000000; CID=c; SEID=s'

    assert.equal(
      shouldPreserveIndependentSlot({ hasCookie: true, app: 'alipaymini', uidSlot: 'R2' }, a1Cookie),
      true,
    )
    assert.equal(
      shouldPreserveIndependentSlot({ hasCookie: true, app: 'wechatmini', uidSlot: 'R1' }, a1Cookie),
      true,
    )
    assert.equal(
      shouldPreserveIndependentSlot({ hasCookie: true, app: 'alipaymini', uidSlot: 'R2' }, a1Cookie, true),
      false,
    )
    assert.equal(
      shouldPreserveIndependentSlot({ hasCookie: true, app: 'web', uidSlot: 'A1' }, a1Cookie),
      false,
    )
    assert.equal(
      shouldPreserveIndependentSlot({ hasCookie: false, app: null, uidSlot: null }, a1Cookie),
      false,
    )
    assert.equal(
      shouldPreserveIndependentSlot({ hasCookie: true, app: 'alipaymini', uidSlot: 'R2' }, r1Cookie),
      false,
    )
  })
})
