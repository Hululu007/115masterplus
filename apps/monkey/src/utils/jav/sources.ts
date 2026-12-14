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

export interface CreateJavInfoSourcesOptions {
  enableFanza?: boolean
}

/** 为当前标识创建范围最窄的资料源列表。 */
export function createJavInfoSources(
  avNumber: string,
  options?: CreateJavInfoSourcesOptions,
): JavInfoSource[] {
  const baseSources: JavInfoSource[] = [
    new JavLibrary(),
    new JavBus(),
    new JavDB(),
    new R18Dev(),
    new Av123(),
    new MissAV(),
    new Jav321(),
    new AvBase(),
    new AVEntertainments(),
  ]

  if (isFd2PpvAvNumber(avNumber)) {
    return [
      new Fd2Ppv(),
      new Fc2Official(),
      new Av123(),
      new JavDB(),
      new MissAV(),
      new Jav321(),
      new AvBase(),
    ]
  }

  if (isAvEntertainmentsAvNumber(avNumber)) {
    return [
      new AVEntertainments(),
      new JavBus(),
      new JavDB(),
      new R18Dev(),
      new Av123(),
      new JavLibrary(),
      new MissAV(),
      new Jav321(),
      new AvBase(),
    ]
  }

  const sources: JavInfoSource[] = [...baseSources]
  if (isMgStageAvNumber(avNumber)) {
    const rest = sources.filter(item => !(item instanceof Av123))
    rest.unshift(new Av123(), new MGStage())
    if (options?.enableFanza)
      rest.unshift(new Fanza())
    return rest
  }
  if (options?.enableFanza)
    sources.unshift(new Fanza())
  return sources
}
