import type { JavInfoSource } from './loadInfo'
import { Av123 } from './av123'
import { AvBase } from './avBase'
import { AVEntertainments, isAvEntertainmentsAvNumber } from './avEntertainments'
import { Fanza } from './fanza'
import { Fc2Official } from './fc2Official'
import { Fd2Ppv, isFd2PpvAvNumber } from './fd2Ppv'
import { Jav321 } from './jav321'
import { JavBus } from './javBus'
import { JavDB } from './javDB'
import { JavLibrary } from './javLibrary'
import { isMgStageAvNumber, MGStage } from './mgStage'
import { MissAV } from './missAV'
import { R18Dev } from './r18Dev'
import { isSourceCoolingDown } from './sourceRateLimiter'

export interface CreateJavInfoSourcesOptions {
  enableFanza?: boolean
  /** 轮转首发快稳主源的偏移量，用于并发刮削时分散打向不同域名 */
  preferredPrimaryOffset?: number
  /** 跳过当前处于熔断冷却期的数据源（全部都在冷却时自动保留原列表） */
  skipCoolingDownSources?: boolean
}

function finalizeSources(
  sources: JavInfoSource[],
  skipCoolingDownSources?: boolean,
): JavInfoSource[] {
  if (!skipCoolingDownSources)
    return sources
  const available = sources.filter(item => !isSourceCoolingDown(item.source))
  return available.length > 0 ? available : sources
}

/** 为当前标识创建范围最窄的资料源列表。 */
export function createJavInfoSources(
  avNumber: string,
  options?: CreateJavInfoSourcesOptions,
): JavInfoSource[] {
  const baseSources: JavInfoSource[] = [
    new JavBus(),
    new JavDB(),
    new R18Dev(),
    new Av123(),
    new JavLibrary(),
    new MissAV(),
    new Jav321(),
    new AvBase(),
    new AVEntertainments(),
  ]

  if (isFd2PpvAvNumber(avNumber)) {
    return finalizeSources([
      new Fd2Ppv(),
      new Fc2Official(),
      new Av123(),
      new JavDB(),
      new MissAV(),
      new Jav321(),
      new AvBase(),
    ], options?.skipCoolingDownSources)
  }

  if (isAvEntertainmentsAvNumber(avNumber)) {
    return finalizeSources([
      new AVEntertainments(),
      new JavBus(),
      new JavDB(),
      new R18Dev(),
      new Av123(),
      new JavLibrary(),
      new MissAV(),
      new Jav321(),
      new AvBase(),
    ], options?.skipCoolingDownSources)
  }

  const sources: JavInfoSource[] = [...baseSources]
  if (isMgStageAvNumber(avNumber)) {
    const rest = sources.filter(item => !(item instanceof Av123))
    rest.unshift(new Av123(), new MGStage())
    if (options?.enableFanza)
      rest.unshift(new Fanza())
    return finalizeSources(rest, options?.skipCoolingDownSources)
  }

  if (options?.preferredPrimaryOffset !== undefined && Number.isFinite(options.preferredPrimaryOffset)) {
    const fastPrimaryCount = 4
    const offset = ((Math.trunc(options.preferredPrimaryOffset) % fastPrimaryCount) + fastPrimaryCount) % fastPrimaryCount
    if (offset > 0) {
      const head = sources.slice(0, fastPrimaryCount)
      const tail = sources.slice(fastPrimaryCount)
      const rotated = [...head.slice(offset), ...head.slice(0, offset), ...tail]
      if (options.enableFanza)
        rotated.unshift(new Fanza())
      return finalizeSources(rotated, options.skipCoolingDownSources)
    }
  }

  if (options?.enableFanza)
    sources.unshift(new Fanza())
  return finalizeSources(sources, options?.skipCoolingDownSources)
}
