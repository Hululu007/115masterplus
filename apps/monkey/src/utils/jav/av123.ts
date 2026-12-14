import type { JavInfo } from './jav'
import dayjs from 'dayjs'
import { cleanActorName } from '@/utils/actressNameMatcher'
import { appLogger } from '@/utils/logger'
import { GMRequest } from '@/utils/request/gmRequest'
import { Jav, JAV_SOURCE } from './jav'

const logger = appLogger.sub('Av123')

function toAbsUrl(raw: string | null | undefined, baseUrl: string): string | undefined {
  const trimmed = raw?.trim()
  if (!trimmed)
    return undefined
  try {
    return new URL(trimmed, baseUrl).href
  }
  catch {
    return undefined
  }
}

function parseClockDurationToMinutes(raw?: string): number | undefined {
  if (!raw)
    return undefined
  const parts = raw.trim().match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/)
  if (!parts)
    return undefined
  if (parts[3] !== undefined) {
    const hours = Number(parts[1])
    const minutes = Number(parts[2])
    const seconds = Number(parts[3])
    const total = hours * 60 + minutes + Math.round(seconds / 60)
    return total > 0 ? total : undefined
  }
  const minutes = Number(parts[1])
  const seconds = Number(parts[2])
  const total = minutes + Math.round(seconds / 60)
  return total > 0 ? total : undefined
}

/** 123AV 番号资料源（不锁日本 IP，自带 icdn.123av.me 封面 CDN）。 */
export class Av123 extends Jav {
  source = JAV_SOURCE.AV123
  baseUrl = 'https://123av.com'
  detailUrl = ''
  searchUrl = ''
  request = new GMRequest({
    redirect: 'follow',
    timeout: 10000,
  })

  private rows = new Map<string, Element>()

  async getInfoByAvNumber(avNumber: string): Promise<JavInfo | undefined> {
    const code = avNumber.trim().toLowerCase()
    this.detailUrl = `${this.baseUrl}/ja/v/${encodeURIComponent(code)}`
    this.searchUrl = `${this.baseUrl}/ja/search?keyword=${encodeURIComponent(avNumber.trim())}`

    logger.info('开始请求 123AV 番号资料', avNumber)
    const response = await this.request.get(this.detailUrl, {
      headers: {
        Referer: `${this.baseUrl}/`,
      },
    })

    if (response.status === 404) {
      logger.info('123AV 番号资料未找到', avNumber)
      throw new Jav.NotFound()
    }
    if (response.status !== 200 && response.status !== 302) {
      logger.warn('123AV 响应异常', avNumber, response.status)
      throw new Jav.PageError()
    }

    const html = await response.text()
    const info = await this.parseInfo(html)
    if (!info?.avNumber && !info?.title) {
      throw new Jav.NotFound()
    }
    return info
  }

  async parseInfoBefore(dom: Document): Promise<Document> {
    this.rows.clear()
    dom.querySelectorAll('dl.watch__info .watch__info-row').forEach((row) => {
      const key = row.querySelector('dt')?.textContent?.replace(/[:：\s]+/g, '').trim()
      const dd = row.querySelector('dd')
      if (key && dd)
        this.rows.set(key, dd)
    })

    if (this.rows.size === 0 && !dom.querySelector('h1.watch__title')) {
      throw new Jav.NotFound()
    }

    return dom
  }

  parseAvNumber(dom: Document): JavInfo['avNumber'] {
    const fromRow = this.getRowText(['コード', 'Code'])
    if (fromRow)
      return fromRow.toUpperCase()
    const h1 = dom.querySelector('h1.watch__title')?.textContent?.trim()
    const matched = h1?.match(/^([A-Z0-9]+-[A-Z0-9]+)/i)?.[1]
    return matched ? matched.toUpperCase() : undefined
  }

  parseTitle(dom: Document): JavInfo['title'] {
    const raw = dom.querySelector('h1.watch__title')?.textContent?.replace(/\s+/g, ' ').trim()
    if (!raw)
      return undefined
    const avNumber = this.parseAvNumber(dom)
    let cleaned = raw
    if (avNumber) {
      const escaped = avNumber.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      cleaned = cleaned.replace(new RegExp(`^${escaped}\\s*[—–\\-:：]\\s*`, 'i'), '').trim()
    }
    return cleaned || raw
  }

  parseDate(): JavInfo['date'] {
    const raw = this.getRowText(['発売日', 'Releasedate', 'ReleaseDate'])
    const matched = raw?.match(/\d{4}-\d{1,2}-\d{1,2}|\d{4}\/\d{1,2}\/\d{1,2}/)?.[0]
    if (!matched)
      return undefined
    const ts = dayjs(matched).valueOf()
    return Number.isFinite(ts) ? ts : undefined
  }

  parseDuration(): JavInfo['duration'] {
    const raw = this.getRowText(['再生時間', 'Duration'])
    return parseClockDurationToMinutes(raw)
  }

  parseDirector(): JavInfo['director'] {
    return undefined
  }

  parseActor(): JavInfo['actors'] {
    const dd = this.getRow(['出演者', 'Actress', 'Actresses'])
    if (!dd)
      return undefined
    const actors = Array.from(dd.querySelectorAll('a.chip'))
      .map((anchor) => {
        const name = cleanActorName(anchor.textContent)
        if (!name)
          return null
        return {
          name,
          url: toAbsUrl(anchor.getAttribute('href'), this.baseUrl),
        }
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
    return actors.length > 0 ? actors : undefined
  }

  parseStudio(): JavInfo['studio'] {
    return this.getRowLinks(['メーカー', 'Maker'])
  }

  parsePublisher(): JavInfo['publisher'] {
    return undefined
  }

  parseCover(dom: Document): JavInfo['cover'] {
    const playerStyle = dom.querySelector('.player')?.getAttribute('style') ?? ''
    const bgMatch = playerStyle.match(/background-image\s*:\s*url\(\s*['"]?([^'"\s)]+)['"]?\s*\)/i)
    const rawUrl = bgMatch?.[1]?.trim()
    if (!rawUrl || /logo/i.test(rawUrl))
      return undefined
    const absUrl = toAbsUrl(rawUrl, this.baseUrl)
    if (!absUrl)
      return undefined
    return {
      url: absUrl,
      referer: `${this.baseUrl}/`,
    }
  }

  parseCoverSingle(): JavInfo['coverSingle'] {
    return undefined
  }

  parsePreview(): JavInfo['preview'] {
    return undefined
  }

  parseSeries(): JavInfo['series'] {
    return this.getRowLinks(['シリーズ', 'Series'])
  }

  parseCategory(): JavInfo['category'] {
    return this.getRowLinks(['ジャンル', 'Genres', 'Genre'])
  }

  private getRow(keys: string[]): Element | undefined {
    for (const key of keys) {
      const normalized = key.replace(/[:：\s]+/g, '')
      const found = this.rows.get(normalized)
      if (found)
        return found
    }
    return undefined
  }

  private getRowText(keys: string[]): string | undefined {
    const row = this.getRow(keys)
    const text = row?.textContent?.replace(/\s+/g, ' ').trim()
    return text || undefined
  }

  private getRowLinks(keys: string[]): Array<{ name: string, url?: string }> | undefined {
    const row = this.getRow(keys)
    if (!row)
      return undefined
    const items = Array.from(row.querySelectorAll('a.chip'))
      .map((anchor) => {
        const name = anchor.textContent?.replace(/\s+/g, ' ').trim()
        if (!name)
          return null
        return {
          name,
          url: toAbsUrl(anchor.getAttribute('href'), this.baseUrl),
        }
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
    return items.length > 0 ? items : undefined
  }
}
