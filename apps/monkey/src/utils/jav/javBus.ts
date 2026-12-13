import type { JavInfo } from './jav'
import dayjs from 'dayjs'
import { resolveScrapeLocale } from '@/i18n'
import { cleanActorName } from '@/utils/actressNameMatcher'
import { appLogger } from '@/utils/logger'
import { Jav, JAV_SOURCE } from './jav'

const logger = appLogger.sub('JavBus')

/**
 * JavBus 类
 */
export class JavBus extends Jav {
  source = JAV_SOURCE.JAVBUS
  baseUrl = 'https://www.javbus.com'
  detailUrl = ''
  searchUrl = ''
  labels: { [k: string]: Element | undefined } = {}

  async getInfoByAvNumber(avNumber: string): Promise<JavInfo | undefined> {
    const scrapeLocale = resolveScrapeLocale()
    const pathPrefix = scrapeLocale === 'en' ? '/en/' : scrapeLocale === 'ja' ? '/ja/' : '/'
    const detailUrl = new URL(`${pathPrefix}${avNumber}`, this.baseUrl).href
    const searchUrl = new URL(`${pathPrefix}search/${avNumber}`, this.baseUrl).href
    this.detailUrl = detailUrl
    this.searchUrl = searchUrl
    const html = await this.request.get(detailUrl)
    if (html.status === 404) {
      throw new Jav.NotFound()
    }
    if (html.status !== 200 && html.status !== 302) {
      throw new Jav.PageError()
    }
    return await this.parseInfo(await html.text())
  }

  async parseInfoBefore(dom: Document): Promise<Document> {
    const errorPage = dom.querySelector('.error-page')
    if (errorPage) {
      throw new Jav.NotFound()
    }

    const labels = this.getLabels(dom)
    this.labels = labels
    return dom
  }

  async parseInfoAfter(info: JavInfo): Promise<JavInfo> {
    return {
      ...info,
      title: info.title
        ?.replace(new RegExp(`^${info.avNumber}`, 'i'), '')
        .trim(),
    }
  }

  getLabels(dom: Document) {
    const headers = dom.querySelectorAll(
      '.container .movie .info p > span.header, .container .movie .info p.header',
    )
    return Object.fromEntries(
      Array.from(headers).map(i => [
        i.textContent?.replace(':', '').trim(),
        i,
      ]),
    )
  }

  parseAvNumber() {
    return this.getLabel('識別碼', '品番', 'ID')?.nextElementSibling?.textContent?.trim() ?? ''
  }

  parseTitle(dom: Document) {
    const title = dom.querySelector('.container h3')?.textContent?.trim()
    return title
  }

  parseDate() {
    const date = this.getLabel('發行日期', '発売日', 'Release Date')?.parentElement?.textContent
    return date
      ? dayjs(date.trim().replace(/[^\d-]/g, '')).valueOf()
      : undefined
  }

  parseDuration() {
    const duration = this.getLabel('長度', '収録時間', 'Length')?.parentElement?.textContent
    return duration ? Number(duration.trim().replace(/\D/g, '')) : undefined
  }

  parseDirector() {
    const directors = this.getLabel('導演', '監督', 'Director')?.parentElement?.querySelectorAll('a')
    return directors?.length
      ? Array.from(directors).map(i => ({
          name: i.textContent!,
          url: i.getAttribute('href') ?? undefined,
        }))
      : undefined
  }

  parseActor() {
    /*
     * ================================================================================
     * 步骤1：解析 JavBus 演员头像
     * ================================================================================
     * 目标：保留真实头像地址，并交给带 Referer 的 GM 图片加载器读取。
     * 数据源：演员列表 a 和 img 节点。
     * 操作：
     * 1) 标准化演员详情与头像地址
     * 2) 标记详情页为头像 Referer
     */
    logger.info('开始解析 JavBus 演员头像')

    const actors
      = this.getLabel('演員', '出演', 'Stars')?.parentElement?.nextElementSibling?.querySelectorAll(
        'li',
      )
    const result = actors?.length
      ? Array.from(actors)
          .map((i) => {
            const a = i.querySelector('a')
            const img = i.querySelector('img')
            const actorHref = a?.getAttribute('href')
            const faceHref = img?.getAttribute('src')
              || img?.getAttribute('data-src')
            return {
              name: cleanActorName(img?.getAttribute('title') ?? ''),
              url: actorHref ? new URL(actorHref, this.baseUrl).href : undefined,
              sex: undefined,
              face: faceHref ? new URL(faceHref, this.baseUrl).href : undefined,
              faceReferer: faceHref ? this.detailUrl : undefined,
            }
          })
          .filter(actor => Boolean(actor.name))
      : undefined

    logger.info('JavBus 演员头像解析完成', result?.length ?? 0)
    return result
  }

  parseStudio() {
    const studios = this.getLabel('製作商', 'メーカー', 'Studio')?.parentElement?.querySelectorAll('a')
    return studios?.length
      ? Array.from(studios).map(i => ({
          name: i.textContent!,
          url: i.getAttribute('href') ?? undefined,
        }))
      : undefined
  }

  parsePublisher() {
    const publishers
      = this.getLabel('發行商', 'レーベル', 'Label')?.parentElement?.querySelectorAll('a')
    return publishers?.length
      ? Array.from(publishers).map(i => ({
          name: i.textContent!,
          url: i.getAttribute('href') ?? undefined,
        }))
      : undefined
  }

  parseCover(dom: Document) {
    const cover = dom
      .querySelector('.container .bigImage img')
      ?.getAttribute('src')

    if (!cover) {
      return undefined
    }

    if (cover.includes('https://')) {
      return {
        url: cover,
      }
    }

    return {
      url: new URL(cover, this.baseUrl).href,
      referer: this.detailUrl,
    }
  }

  parseCoverSingle(dom: Document) {
    const cover = dom
      .querySelector('.container .bigImage img')
      ?.getAttribute('src')
    return cover
      ? {
          url: new URL(
            cover.replace('_b', '').replace('cover', 'thumb'),
            this.baseUrl,
          ).href,
          referer: this.searchUrl,
        }
      : undefined
  }

  parsePreview(dom: Document) {
    const previews = dom.querySelectorAll('#sample-waterfall a')
    return previews.length
      ? Array.from(previews)
          .map(preview => ({
            raw: preview.getAttribute('href') ?? undefined,
            thumbnail:
              preview.querySelector('img')?.getAttribute('src') ?? undefined,
          }))
          .filter(i => !!i.raw || !!i.thumbnail)
          .map((i) => {
            return {
              raw: i.raw,
              thumbnail: i.thumbnail
                ? new URL(i.thumbnail, this.baseUrl).href
                : undefined,
            }
          })
      : undefined
  }

  parseSeries() {
    const series = this.getLabel('系列', 'シリーズ', 'Series')?.parentElement?.querySelectorAll('a')
    return series?.length
      ? Array.from(series).map(i => ({
          name: i.textContent!,
          url: i.getAttribute('href') ?? undefined,
        }))
      : undefined
  }

  parseCategory() {
    const categories
      = this.getLabel('類別', 'ジャンル', 'Genre')?.nextElementSibling?.querySelectorAll('a')
    return categories?.length
      ? Array.from(categories).map(i => ({
          name: i.textContent!,
          url: i.getAttribute('href') ?? undefined,
        }))
      : undefined
  }

  parseComments() {
    return []
  }

  private getLabel(...keys: string[]): Element | undefined {
    for (const key of keys) {
      const hit = this.labels[key]
      if (hit)
        return hit
    }
    return undefined
  }
}
