import type { JavInfo } from './jav'
import dayjs from 'dayjs'
import { cleanActorName } from '@/utils/actressNameMatcher'
import { appLogger } from '@/utils/logger'
import { GMRequest } from '@/utils/request/gmRequest'
import { Jav, JAV_SOURCE } from './jav'

const logger = appLogger.sub('R18Dev')

interface R18DevLookupResponse {
  content_id?: string
}

interface R18DevPerson {
  name_kanji?: string
  name_romaji?: string
  image_url?: string
}

interface R18DevCategory {
  name_ja?: string
  name_en?: string
}

interface R18DevGalleryItem {
  image_full?: string
  image_thumb?: string
}

interface R18DevCombinedResponse {
  content_id?: string
  dvd_id?: string
  title_ja?: string
  title_en?: string
  release_date?: string
  runtime_mins?: number
  jacket_full_url?: string
  jacket_thumb_url?: string
  maker_name_ja?: string
  maker_name_en?: string
  label_name_ja?: string
  label_name_en?: string
  actresses?: R18DevPerson[]
  directors?: R18DevPerson[]
  categories?: R18DevCategory[]
  gallery?: R18DevGalleryItem[]
}

function buildActressImageUrl(imageUrl?: string): string | undefined {
  const trimmed = imageUrl?.trim()
  if (!trimmed)
    return undefined
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://'))
    return trimmed
  return `https://pics.dmm.co.jp/mono/actjpgs/${trimmed}`
}

/** R18.dev 番号资料源（不锁 IP 的纯 JSON API，DMM 图片 CDN 直连可用）。 */
export class R18Dev extends Jav {
  source = JAV_SOURCE.R18DEV
  baseUrl = 'https://r18.dev'
  detailUrl = ''
  searchUrl = ''
  request = new GMRequest({
    redirect: 'follow',
    timeout: 10000,
  })

  async getInfoByAvNumber(avNumber: string): Promise<JavInfo | undefined> {
    const code = avNumber.trim().toUpperCase()
    const lookupUrl = `${this.baseUrl}/videos/vod/movies/detail/-/dvd_id=${encodeURIComponent(code)}/json`
    this.detailUrl = lookupUrl
    this.searchUrl = lookupUrl

    logger.info('开始请求 R18.dev 番号资料', code)
    const lookupRes = await this.request.get(lookupUrl)
    if (lookupRes.status === 404) {
      throw new Jav.NotFound()
    }
    if (lookupRes.status !== 200) {
      throw new Jav.PageError()
    }

    let lookupData: R18DevLookupResponse
    try {
      lookupData = JSON.parse(await lookupRes.text()) as R18DevLookupResponse
    }
    catch {
      throw new Jav.PageError()
    }

    const contentId = lookupData.content_id?.trim()
    if (!contentId) {
      throw new Jav.NotFound()
    }

    const combinedUrl = `${this.baseUrl}/videos/vod/movies/detail/-/combined=${encodeURIComponent(contentId)}/json`
    this.detailUrl = combinedUrl
    const combinedRes = await this.request.get(combinedUrl)
    if (combinedRes.status === 404) {
      throw new Jav.NotFound()
    }
    if (combinedRes.status !== 200) {
      throw new Jav.PageError()
    }

    let data: R18DevCombinedResponse
    try {
      data = JSON.parse(await combinedRes.text()) as R18DevCombinedResponse
    }
    catch {
      throw new Jav.PageError()
    }

    const releaseTs = data.release_date ? dayjs(data.release_date).valueOf() : Number.NaN
    const actors = (data.actresses ?? [])
      .map((person) => {
        const name = cleanActorName(person.name_kanji || person.name_romaji || '')
        if (!name)
          return null
        const face = buildActressImageUrl(person.image_url)
        return face ? { name, face } : { name }
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)

    const director = (data.directors ?? [])
      .map(person => (person.name_kanji || person.name_romaji)?.trim())
      .filter((name): name is string => Boolean(name))
      .map(name => ({ name }))

    const category = (data.categories ?? [])
      .map(cat => (cat.name_ja || cat.name_en)?.trim())
      .filter((name): name is string => Boolean(name))
      .map(name => ({ name }))

    const preview = (data.gallery ?? [])
      .filter(item => Boolean(item.image_full || item.image_thumb))
      .map(item => ({
        raw: item.image_full,
        thumbnail: item.image_thumb,
      }))

    const studioName = (data.maker_name_ja || data.maker_name_en)?.trim()
    const publisherName = (data.label_name_ja || data.label_name_en)?.trim()

    return {
      source: this.source,
      baseUrl: this.baseUrl,
      detailUrl: combinedUrl,
      searchUrl: lookupUrl,
      avNumber: (data.dvd_id || code).trim().toUpperCase(),
      title: (data.title_ja || data.title_en)?.trim() || undefined,
      date: Number.isFinite(releaseTs) ? releaseTs : undefined,
      duration: typeof data.runtime_mins === 'number' && data.runtime_mins > 0 ? data.runtime_mins : undefined,
      cover: data.jacket_full_url ? { url: data.jacket_full_url } : undefined,
      coverSingle: data.jacket_thumb_url ? { url: data.jacket_thumb_url } : undefined,
      actors: actors.length > 0 ? actors : undefined,
      director: director.length > 0 ? director : undefined,
      studio: studioName ? [{ name: studioName }] : undefined,
      publisher: publisherName ? [{ name: publisherName }] : undefined,
      category: category.length > 0 ? category : undefined,
      preview: preview.length > 0 ? preview : undefined,
    }
  }

  parseAvNumber(): undefined {
    return undefined
  }

  parseTitle(): undefined {
    return undefined
  }

  parseDate(): undefined {
    return undefined
  }

  parseDuration(): undefined {
    return undefined
  }

  parseDirector(): undefined {
    return undefined
  }

  parseActor(): undefined {
    return undefined
  }

  parseStudio(): undefined {
    return undefined
  }

  parsePublisher(): undefined {
    return undefined
  }

  parseCover(): undefined {
    return undefined
  }

  parseCoverSingle(): undefined {
    return undefined
  }

  parsePreview(): undefined {
    return undefined
  }

  parseSeries(): undefined {
    return undefined
  }

  parseCategory(): undefined {
    return undefined
  }
}
