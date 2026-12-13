import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

function extractZLevel(source: string, token: string): number {
  const match = source.match(new RegExp(`${token}(\\d+)`))
  return match ? Number(match[1]) : -1
}

describe('xPlayer Popup 层叠顺序（Issue #15 回归保护）', () => {
  it('popup 必须高于 Controls 容器，防止字幕/设置弹层被遮挡不可点击', () => {
    const popupSource = readFileSync(resolve(__dirname, '../index.vue'), 'utf8')
    const controlsSource = readFileSync(resolve(__dirname, '../../Controls/index.vue'), 'utf8')
    const playerSource = readFileSync(resolve(__dirname, '../../../index.vue'), 'utf8')

    const controlsZ = extractZLevel(controlsSource, 'z-')
    const popupZ = extractZLevel(popupSource, 'z-')

    expect(controlsZ).toBe(20)
    expect(popupZ).toBe(40)
    expect(popupZ).toBeGreaterThan(controlsZ)
    expect(playerSource).toContain('z-30')
    expect(playerSource).toContain('z-50')
  })
})
