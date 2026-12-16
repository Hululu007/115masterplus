import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { normalizeBridgePort, parseProtocolUri } from '../protocol-handler.mjs'

describe('protocol-handler - mcp115:// 协议解析', () => {
  it('解析标准 mcp115://start?port=26315', () => {
    assert.deepEqual(
      parseProtocolUri('mcp115://start?port=26315'),
      { ok: true, action: 'start', port: 26315 },
    )
    assert.deepEqual(
      parseProtocolUri('mcp115://start?port=27000'),
      { ok: true, action: 'start', port: 27000 },
    )
  })

  it('未传 port 或 port 越界时回退默认 26315', () => {
    assert.deepEqual(
      parseProtocolUri('mcp115://start'),
      { ok: true, action: 'start', port: 26315 },
    )
    assert.deepEqual(
      parseProtocolUri('mcp115://start?port=80'),
      { ok: true, action: 'start', port: 26315 },
    )
    assert.equal(normalizeBridgePort('99999'), 26315)
  })

  it('拒绝非法协议与未知动作', () => {
    assert.equal(parseProtocolUri('').ok, false)
    assert.equal(parseProtocolUri('http://start?port=26315').ok, false)
    assert.equal(parseProtocolUri('mcp115://stop?port=26315').ok, false)
  })
})
