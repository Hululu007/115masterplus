import type { JavInfo } from './jav'
import dayjs from 'dayjs'
import { resolveScrapeLocale } from '@/i18n'
import { cleanActorName } from '@/utils/actressNameMatcher'
import { appLogger } from '@/utils/logger'
import { GMRequest } from '@/utils/request/gmRequest'
import { Jav, JAV_SOURCE, normalizeAvNumber } from './jav'

const logger = appLogger.sub('AVEntertainments')

const AVE_PREFIX_PATTERN = /^(?:MCBD|CWPBD|CWP|CW3D2DBD|CW3D2D|SKYHD|SKY|MKBD|MKB|MKD|LAFBD|LAF|SMBD|SMD|RED|BT|DRG|DRGBD|PT|S2M|S2MBD|HEYZO|CARIB|CARIBPR|1PON|1PONDO|10MU|10MUSUME|PACO|PACOPACO|MURAMURA|H4610|H0930|C0930|KWP|GACHI|GACHIP|MESUBUTA|KIN8|KIN8TENGOKU|XXX-AV)[-_]?S?\d+/i

const NON_ACTOR_LABEL_PATTERN = /^(?:総勢\d*名|その他|不明|他|-{3,})$/

function normalizeLabelKey(raw?: string | null): string {
  return raw?.replace(/[:：\s]+/g, '').trim() ?? ''
}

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

/** 剥离 AVEntertainments 商品编号或封面文件名中的 DVD1 / BD1 前缀 */
function stripAveMediaPrefix(raw: string): string {
  return raw.trim().replace(/^(?:DVD|BD)\d+(?=[A-Z])/i, '')
}

/** 判断是否为 AVEntertainments 常见的无修正 DVD/BD 番号 */
export function isAvEntertainmentsAvNumber(avNumber: string): boolean {
  const trimmed = avNumber.trim()
  if (!trimmed)
    return false
  return AVE_PREFIX_PATTERN.test(trimmed)
}

interface SearchCandidate {
  url: string
  score: number
}

function selectBestSearchDetailUrl(doc: Document, avNumber: string, baseUrl: string): string | null {
  const targetNorm = normalizeAvNumber(stripAveMediaPrefix(avNumber))
  if (!targetNorm)
    return null

  const cards = Array.from(doc.querySelectorAll('.single-slider-product'))
  const candidates: SearchCandidate[] = []

  for (const card of cards) {
    const link = card.querySelector('a[href*="/dvd/detail"]')
    const href = toAbsUrl(link?.getAttribute('href'), baseUrl)
    if (!href)
      continue

    const imgSrc = card.querySelector('img')?.getAttribute('src') ?? ''
    const fileStem = imgSrc.split('/').pop()?.replace(/\.[a-z0-9]+$/i, '') ?? ''
    const normalizedStem = normalizeAvNumber(stripAveMediaPrefix(fileStem))
    const titleText = card.querySelector('p.product-title a')?.textContent?.trim() ?? ''
    const normalizedTitle = normalizeAvNumber(titleText)

    let score = 0
    if (normalizedStem === targetNorm)
      score += 100
    else if (normalizedStem.includes(targetNorm) || normalizedTitle.includes(targetNorm))
      score += 60
    else
      continue

    if (/[?&]cat=29\b/i.test(href))
      score += 5
    if (/ブルーレイ|blu-ray/i.test(titleText))
      score += 2

    candidates.push({ url: href, score })
  }

  if (candidates.length === 0)
    return null

  candidates.sort((a, b) => b.score - a.score)
  return candidates[0]?.url ?? null
}

/** AVEntertainments 番号资料源（无修正 DVD/BD，含高清截图与完整演员表） */
export class AVEntertainments extends Jav {
  source = JAV_SOURCE.AVENTERTAINMENTS
  baseUrl = 'https://www.aventertainments.com'
  detailUrl = ''
  searchUrl = ''
  request = new GMRequest({
    redirect: 'follow',
    timeout: 15000,
  })

  private infoRows = new Map<string, Element>()

  async getInfoByAvNumber(avNumber: string) {
    logger.info('开始请求 AVEntertainments 番号资料', avNumber)

    const langParam = resolveScrapeLocale() === 'en' ? '1' : '2'
    this.searchUrl = `${this.baseUrl}/dvd/search?lang=${langParam}&cat=29&keyword=${encodeURIComponent(avNumber)}&searchby=keyword&page=1`
    const searchResp = await this.request.request(this.searchUrl, {
      method: 'GET',
      headers: {
        Referer: `${this.baseUrl}/dvd/index?lang=${langParam}&cat=29`,
      },
    })

    if (searchResp.status === 404) {
      throw new Jav.NotFound()
    }
    if (searchResp.status !== 200) {
      logger.warn('AVEntertainments 搜索响应异常', avNumber, searchResp.status)
      throw new Jav.PageError()
    }

    const searchHtml = await searchResp.text()
    const searchDom = new DOMParser().parseFromString(searchHtml, 'text/html')
    const matchedDetailUrl = selectBestSearchDetailUrl(searchDom, avNumber, this.baseUrl)
    if (!matchedDetailUrl) {
      logger.info('AVEntertainments 搜索未匹配到对应作品', avNumber)
      throw new Jav.NotFound()
    }

    this.detailUrl = matchedDetailUrl
    const detailResp = await this.request.request(this.detailUrl, {
      method: 'GET',
      headers: {
        Referer: this.searchUrl,
      },
    })

    if (detailResp.status === 404) {
      throw new Jav.NotFound()
    }
    if (detailResp.status !== 200) {
      logger.warn('AVEntertainments 详情响应异常', avNumber, detailResp.status)
      throw new Jav.PageError()
    }

    const detailHtml = await detailResp.text()
    const info = await this.parseInfo(detailHtml)
    if (!info?.avNumber && !info?.title) {
      throw new Jav.NotFound()
    }

    logger.info('AVEntertainments 番号资料请求完成', avNumber, info.avNumber)
    return info
  }

  async parseInfoBefore(dom: Document): Promise<Document> {
    this.infoRows.clear()
    const rows = Array.from(dom.querySelectorAll('.product-info-block-rev .single-info'))
    for (const row of rows) {
      const key = normalizeLabelKey(row.querySelector('.title')?.textContent)
      if (key && !this.infoRows.has(key))
        this.infoRows.set(key, row)
    }
    return dom
  }

  parseAvNumber(_dom: Document): string | undefined {
    const row = this.getInfoRow('商品番号', 'Item #', 'Item Number')
    const raw = row?.querySelector('.tag-title, .value')?.textContent?.trim()
    if (!raw)
      return undefined
    return stripAveMediaPrefix(raw).toUpperCase()
  }

  parseTitle(dom: Document): string | undefined {
    const h3Text = dom.querySelector('.product-details-content h3, .shop-product-details-content h3, h3')?.textContent?.trim()
    if (h3Text)
      return h3Text
    const ogTitle = dom.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim()
    if (!ogTitle)
      return undefined
    return ogTitle.replace(/\s*\|\s*AVエンターテインメント.*$/, '').trim() || undefined
  }

  parseCover(dom: Document): JavInfo['cover'] {
    const bigCoverHref = dom.querySelector('a.lightbox[href*="bigcover"]')?.getAttribute('href')
      || dom.querySelector('video[poster]')?.getAttribute('poster')
    const url = toAbsUrl(bigCoverHref, this.baseUrl)
    return url ? { url, referer: this.detailUrl || this.baseUrl } : undefined
  }

  parseCoverSingle(dom: Document): JavInfo['coverSingle'] {
    const cover = this.parseCover(dom)
    if (!cover)
      return undefined
    const jacketUrl = cover.url.replace('/new/bigcover/', '/new/jacket_images/')
    if (jacketUrl !== cover.url)
      return { url: jacketUrl, referer: this.detailUrl || this.baseUrl }
    return cover
  }

  parsePreview(dom: Document): JavInfo['preview'] {
    const links = Array.from(dom.querySelectorAll('.grid-gallery a.lightbox[href*="screenshot"]'))
    if (links.length === 0)
      return undefined

    const seen = new Set<string>()
    const list: NonNullable<JavInfo['preview']> = []
    for (const link of links) {
      const raw = toAbsUrl(link.getAttribute('href'), this.baseUrl)
      if (!raw || seen.has(raw))
        continue
      seen.add(raw)
      const imgSrc = toAbsUrl(link.querySelector('img')?.getAttribute('src'), this.baseUrl)
      list.push({
        raw,
        thumbnail: imgSrc ?? raw,
      })
    }
    return list.length > 0 ? list : undefined
  }

  parseActor(_dom: Document): JavInfo['actors'] {
    const row = this.getInfoRow('主演女優', 'Starring')
    if (!row)
      return undefined

    const links = Array.from(row.querySelectorAll('.value a'))
    const seen = new Set<string>()
    const actors: NonNullable<JavInfo['actors']> = []

    for (const link of links) {
      const cleaned = cleanActorName(link.textContent?.trim() ?? '')
      if (!cleaned || NON_ACTOR_LABEL_PATTERN.test(cleaned) || seen.has(cleaned))
        continue
      seen.add(cleaned)
      actors.push({
        name: cleaned,
        url: toAbsUrl(link.getAttribute('href'), this.baseUrl),
      })
    }

    return actors.length > 0 ? actors : undefined
  }

  parseStudio(_dom: Document): JavInfo['studio'] {
    const row = this.getInfoRow('スタジオ', 'Studio')
    const links = row ? Array.from(row.querySelectorAll('.value a')) : []
    const studios = links
      .map(link => ({
        name: link.textContent?.trim() ?? '',
        url: toAbsUrl(link.getAttribute('href'), this.baseUrl),
      }))
      .filter(item => Boolean(item.name))
    return studios.length > 0 ? studios : undefined
  }

  parseSeries(_dom: Document): JavInfo['series'] {
    const row = this.getInfoRow('シリーズ', 'Series')
    const links = row ? Array.from(row.querySelectorAll('.value a')) : []
    const series = links
      .map(link => ({
        name: link.textContent?.trim() ?? '',
        url: toAbsUrl(link.getAttribute('href'), this.baseUrl),
      }))
      .filter(item => Boolean(item.name))
    return series.length > 0 ? series : undefined
  }

  parseCategory(_dom: Document): JavInfo['category'] {
    const row = this.getInfoRow('カテゴリ', 'Category', 'Categories')
    if (!row)
      return undefined

    const links = Array.from(row.querySelectorAll('.value-category a'))
    const seen = new Set<string>()
    const categories: NonNullable<JavInfo['category']> = []

    for (const link of links) {
      const name = link.textContent?.trim() ?? ''
      if (!name || /[$¥]/.test(name) || name === 'サンプル動画上映中' || seen.has(name))
        continue
      seen.add(name)
      categories.push({
        name,
        url: toAbsUrl(link.getAttribute('href'), this.baseUrl),
      })
    }

    return categories.length > 0 ? categories : undefined
  }

  parseDate(_dom: Document): number | undefined {
    const row = this.getInfoRow('発売日', 'Release Date')
    const raw = row?.querySelector('.value')?.textContent ?? ''
    const usMatch = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/)
    if (usMatch) {
      const parsed = dayjs(`${usMatch[3]}-${usMatch[1]}-${usMatch[2]}`)
      return parsed.isValid() ? parsed.valueOf() : undefined
    }
    const isoMatch = raw.match(/(\d{4})[-/](\d{2})[-/](\d{2})/)
    if (isoMatch) {
      const parsed = dayjs(`${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`)
      return parsed.isValid() ? parsed.valueOf() : undefined
    }
    return undefined
  }

  parseDuration(_dom: Document): number | undefined {
    const row = this.getInfoRow('収録時間', 'Play Time', 'Runtime')
    const raw = row?.querySelector('.value')?.textContent ?? ''
    const match = raw.match(/(\d+)\s*(?:Min|分)/i)
    if (!match)
      return undefined
    const minutes = Number(match[1])
    return Number.isFinite(minutes) && minutes > 0 ? minutes : undefined
  }

  parseDirector(): JavInfo['director'] {
    return undefined
  }

  parsePublisher(): JavInfo['publisher'] {
    return undefined
  }

  parseScore(): undefined {
    return undefined
  }

  parseScoreCount(): undefined {
    return undefined
  }

  parseViewCount(): undefined {
    return undefined
  }

  parseDownloadCount(): undefined {
    return undefined
  }

  parseComments(): undefined {
    return undefined
  }

  private getInfoRow(...keys: string[]): Element | undefined {
    for (const key of keys) {
      const hit = this.infoRows.get(key)
      if (hit)
        return hit
    }
    return undefined
  }
}
