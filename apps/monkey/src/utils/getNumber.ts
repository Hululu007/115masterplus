import { appLogger } from '@/utils/logger'

const logger = appLogger.sub('GetNumber')

interface AvNumberPattern {
  pattern: RegExp
  format: (match: RegExpMatchArray) => string
  weak?: boolean
}

interface AvNumberMatch {
  index: number
  match: RegExpMatchArray
  format: AvNumberPattern['format']
  weak?: boolean
}

const STANDARD_SEPARATOR = String.raw`[-_.\s]+`
const STRICT_SEPARATOR = String.raw`[-_.]+`
const SPACE_SEPARATOR = String.raw`\s+`
const STANDARD_SUFFIX = String.raw`(?:[-_\s]?(?:uncensored|mp4|hhb|uc|ch|ver|[a-z]))?`

/** 去掉恢复工具插入到粘连番号中的多余前导零，同时保留三位正式编号。 */
function normalizeCompactDigits(digits: string): string {
  let normalized = digits
  while (normalized.length > 3 && normalized.startsWith('0'))
    normalized = normalized.slice(1)
  return normalized
}

/** 只从恢复文件剥离工具附加的三位顺序号，合法数字开头系列保持不变。 */
function stripRecoverySequencePrefix(cleanName: string, normalizedName: string): string {
  /*
   * ================================================================================
   * 步骤1：识别恢复工具顺序号
   * ================================================================================
   * 目标：把 390JAC-089、483SGK-079 还原为真实番号，同时保留 140CM-18。
   * 数据源：清洗后的文件名和原始恢复标记。
   * 操作：
   * 1) 只接受 restored/stored 文件标记
   * 2) 只剥离紧贴三到六位字母前缀的三位顺序号
   */
  logger.info('开始检查恢复文件顺序号', cleanName)

  /** 1.1 恢复文件标记和无码整理标签都说明三位数字可能是抓取顺序号。 */
  const hasRecoveryMarker
    = /(?:^|[._\s-])(?:re)?stored(?:[._\s-]|$)/i.test(normalizedName)
      || /^\s*[【[]\s*(?:无码破解|无码流出)\s*[】\]]/.test(normalizedName)
  if (!hasRecoveryMarker) {
    logger.info('恢复文件顺序号检查完成，无恢复标记')
    return cleanName
  }

  /** 1.2 清洗中文后保留的括号属于标签边界，跳过它再剥离三位顺序号。 */
  const result = cleanName.replace(
    /^([^a-z0-9]*)\d{3}(?=[a-z]{3,6}[-_.\s]+\d{2,5}(?:[-_\s]?(?:uncensored|mp4|hhb|uc|ch|ver|[a-z]))?(?:[^a-z0-9]|$))/i,
    '$1',
  )
  logger.info('恢复文件顺序号检查完成', result)
  return result
}

/** 常见番号格式；特殊系列必须排在通用规则前面。 */
const AV_NUMBER_PATTERNS: AvNumberPattern[] = [
  {
    pattern: /(?<![a-z0-9])fc2(?:[\s._-]*ppv)?[\s._-]*(\d{5,8})(?!\d)/i,
    format: match => `FC2-PPV-${match[1]}`,
  },
  {
    pattern: /(?<![a-z0-9])heyzo(?:[\s._-]*(?:fhd|uhd|hd|sd|bd|lt|1080p|720p))?[\s._-]*(\d{4})(?!\d)/i,
    format: match => `HEYZO-${match[1]}`,
  },
  {
    pattern: /(?<![a-z0-9])(mdx|mky|md)(?:[\s_-]*(ns))?[\s_-]*(\d{3,4})(?![a-z0-9])/i,
    format: (match) => {
      const prefix = match[1]!.toUpperCase()
      return `${prefix}${match[2] ? '-NS' : ''}-${match[3]}`
    },
  },
  {
    pattern: /(?<![a-z0-9])(mkbd|mkb|mkd|lafbd|laf|cwpbd|cwp|smbd|smd|s2mbd|s2m|mcbd|mcd|kibd|kid|skyhd|sky|drgbd|drg|cw3d2dbd|cw3d2d|red|pt|bt)[-_\s]*s(\d{2,4})(?![a-z0-9])/i,
    format: match => `${match[1]!.toUpperCase()}-S${match[2]}`,
  },
  {
    pattern: /(?<!\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(\d{2})([\s_-]+)(\d{2,3})(?!\d)/,
    format: (match) => {
      const sep = match[4]!.includes('-') && !match[4]!.includes('_') ? '-' : '_'
      return `${match[1]}${match[2]}${match[3]}${sep}${match[5]}`
    },
  },
  {
    pattern: /(?<![a-z0-9])heydouga[\s_-]+(\d{4})[\s_-]+(\d{3,4})(?!\d)/i,
    format: match => `${match[1]}-${match[2]}`,
  },
  {
    pattern: /(?<![a-z0-9])(?:carib|caribbean)[a-z]*[\s_-]*(\d{3,6})[\s_-]+(\d{3})(?!\d)/i,
    format: match => `CARIB-${match[1]}-${match[2]}`,
  },
  {
    pattern: /(?<![a-z0-9])tokyo[\s_-]*hot[\s_-]*([a-z])(\d{4})(?![a-z0-9])/i,
    format: match => `TOKYO-HOT-${match[1]!.toUpperCase()}${match[2]}`,
  },
  {
    pattern: /(?<![a-z0-9])([nk][01]\d{3})(?![a-z0-9])/i,
    format: match => match[1]!.toUpperCase(),
  },
  {
    pattern: /(?<![a-z0-9])([a-z]{1,6}\d{1,2})-(\d{3})(?![a-z0-9])/i,
    format: match => `${match[1]!.toUpperCase()}-${match[2]}`,
  },
  {
    pattern: new RegExp(
      String.raw`(?<![a-z0-9])(\d{3}[a-z]{2,6})${STANDARD_SEPARATOR}(\d{2,5})${STANDARD_SUFFIX}(?![a-z0-9])`,
      'i',
    ),
    format: match => `${match[1]!.toUpperCase()}-${match[2]}`,
  },
  {
    pattern: new RegExp(
      String.raw`(?<![a-z0-9])1([a-z]{2,5})${STANDARD_SEPARATOR}(\d{2,5})${STANDARD_SUFFIX}(?![a-z0-9])`,
      'i',
    ),
    format: match => `${match[1]!.toUpperCase()}-${match[2]}`,
  },
  {
    pattern: /(?<![A-Za-z0-9])([A-Za-z]{2,5})[-_.\s]+(\d{2,5})(?=[A-Z]{2,5}[~～])/,
    format: match => `${match[1]!.toUpperCase()}-${match[2]}`,
  },
  {
    pattern: new RegExp(
      String.raw`(?<![a-z0-9])([a-z]{6,12})${STRICT_SEPARATOR}(\d{2,5})${STANDARD_SUFFIX}(?![a-z0-9])`,
      'i',
    ),
    format: match => `${match[1]!.toUpperCase()}-${match[2]}`,
  },
  {
    pattern: new RegExp(
      String.raw`(?<![a-z0-9])([a-z]{2,5})${STRICT_SEPARATOR}(\d{2,5})${STANDARD_SUFFIX}(?![a-z0-9])`,
      'i',
    ),
    format: match => `${match[1]!.toUpperCase()}-${match[2]}`,
  },
  {
    pattern: new RegExp(
      String.raw`(?<![a-z0-9])([a-z]{2,5})(\d{2,5})${STANDARD_SUFFIX}(?![a-z0-9])`,
      'i',
    ),
    format: match => `${match[1]!.toUpperCase()}-${normalizeCompactDigits(match[2]!)}`,
  },
  {
    pattern: new RegExp(
      String.raw`(?<![a-z0-9])([a-z]{6,12})${SPACE_SEPARATOR}(\d{2,5})${STANDARD_SUFFIX}(?![a-z0-9])`,
      'i',
    ),
    format: match => `${match[1]!.toUpperCase()}-${match[2]}`,
    weak: true,
  },
  {
    pattern: new RegExp(
      String.raw`(?<![a-z0-9])([a-z]{2,5})${SPACE_SEPARATOR}(\d{2,5})${STANDARD_SUFFIX}(?![a-z0-9])`,
      'i',
    ),
    format: match => `${match[1]!.toUpperCase()}-${match[2]}`,
    weak: true,
  },
]

/** 在所有格式中选择文件名位置最靠前的候选，同位置仍保留特殊格式优先级。 */
function findAvNumberMatch(cleanName: string): AvNumberMatch | undefined {
  /*
   * ================================================================================
   * 步骤1：收集并排序番号候选
   * ================================================================================
   * 目标：标题后半段的 140CM-18 不能覆盖开头的 NCYF-014。
   * 数据源：全部特殊系列和通用番号规则。
   * 操作：
   * 1) 每条规则各取第一个匹配
   * 2) 选择字符位置最靠前的结果，同位置保持规则优先级
   */
  logger.info('开始定位最靠前番号候选', cleanName)

  let bestMatch: AvNumberMatch | undefined
  AV_NUMBER_PATTERNS.forEach(({ pattern, format, weak }) => {
    /** 1.1 正则均不带 global 标记，每次 exec 都从文件名开头独立查找。 */
    const match = pattern.exec(cleanName)
    if (!match || match.index === undefined)
      return
    if (!bestMatch) {
      bestMatch = { index: match.index, match, format, weak }
      return
    }
    const bestWeak = Boolean(bestMatch.weak)
    const currWeak = Boolean(weak)
    if (bestWeak && !currWeak) {
      bestMatch = { index: match.index, match, format, weak }
      return
    }
    if (!bestWeak && currWeak)
      return
    if (match.index < bestMatch.index)
      bestMatch = { index: match.index, match, format, weak }
  })

  logger.info('最靠前番号候选定位完成', bestMatch?.match[0] ?? '')
  return bestMatch
}

/** 统一兼容字符、移除零宽字符并规范化连字符 */
export function normalizeFilenameForIdentity(filename: string): string {
  return filename
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
}

/** 清理用于创作者平台判定的前导站点域名、BBCode 与扩展名 */
export function stripLeadingSiteTags(normalizedName: string): string {
  return normalizedName
    .replace(/\[\/?url(?:=[^\]]+)?\]/gi, '')
    .replace(/\.\w+$/, '')
    .replace(/^\[?(?:[\w-]+\.)+[a-z]{2,}\]?@?/i, '')
    .replace(/@\w+@/g, '')
    .trim()
}

/** 判断规范化文件名是否包含显式 MyFans 平台或账号特征 */
export function isExplicitMyFansFilename(normalizedName: string): boolean {
  return /myfans(?:\.jp)?|マイファン[ズス]/i.test(normalizedName)
    || /\(@?[a-z][a-z0-9.]*_[\w.-]+\)/i.test(normalizedName)
    || /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}][^()]{0,32}\([a-z][a-z0-9.]{2,}\)/u.test(normalizedName)
}

/** 判断规范化文件名是否包含显式 OnlyFans 平台或 @handle 特征 */
export function isExplicitOnlyFansFilename(normalizedName: string): boolean {
  const cleaned = stripLeadingSiteTags(normalizedName)
  if (!cleaned)
    return false
  return /(?<![a-z0-9])only\s*fans(?:\.com)?(?![a-z0-9])/i.test(cleaned)
    || /(?:^|[\s._-])[[【(（]\s*OF\s*[\]】)）]/i.test(cleaned)
    || /(?:^|[\s._-])OF[-_](?=[a-z0-9@])/i.test(cleaned)
    || /(?:^|[\s([【（])@[a-z][\w.]{2,29}(?=$|[\s)\]】）])/i.test(cleaned)
}

/**
 * 提取番号
 * @param filename 文件名
 * @returns 提取到的番号，如果没有找到则返回null
 */
export function getAvNumber(filename: string): string | null {
  /*
   * ================================================================================
   * 步骤1：规范化文件名
   * ================================================================================
   * 目标：移除域名、扩展名和标题文字，同时保留番号与相邻数字的边界。
   * 数据源：115 文件名。
   * 操作：
   * 1) 把中日文替换为空格，避免删除后把标题数字粘到番号末尾
   * 2) 清除常见站点前缀和恢复文件标记
   */
  logger.info('开始提取番号', filename)

  /** 1.1 统一兼容字符并移除会切断番号的零宽字符。 */
  const normalizedName = normalizeFilenameForIdentity(filename)

  /** 1.1.5 显式 FC2-PPV 番号优先识别，避免被后续创作者规则拦截。 */
  const fc2Match = normalizedName.match(/(?<![a-z0-9])fc2(?:[\s._-]*ppv)?[\s._-]*(\d{5,8})(?!\d)/i)
  if (fc2Match) {
    const result = `FC2-PPV-${fc2Match[1]}`
    logger.info('番号格式匹配完成', result)
    return result
  }

  /** 1.2 MyFans 与 OnlyFans 来源不生成番号，避免误走普通番号来源。 */
  if (isExplicitMyFansFilename(normalizedName) || isExplicitOnlyFansFilename(normalizedName)) {
    logger.info('番号格式匹配完成，忽略创作者平台文件')
    return null
  }

  /** 1.2.5 连续剧分集/分季文件（S01E01 / EP02 / 第01集 / 第一季 等）不提取番号。 */
  if (
    /\bS\d{1,2}\s*E\d{1,3}\b/i.test(normalizedName)
    || /(?:^|[\s._-])EP\d{1,3}(?=$|[\s._-])/i.test(normalizedName)
    || /第\s*\d{1,3}\s*[集话話]/.test(normalizedName)
    || /第\s*[一二三四五六七八九十\d]+\s*季/.test(normalizedName)
  ) {
    logger.info('番号格式匹配完成，忽略剧集分集文件')
    return null
  }
  /** 1.3 清理文件名中的干扰字符，并用分隔符保留文字两侧边界，防止跨词拼接成假番号。 */
  const cleanName = normalizedName
  // 清除 BBCode URL 标签，避免标签挡住开头的站点域名清理。
    .replace(/\[\/?url(?:=[^\]]+)?\]/gi, '')
    // 先移除文件扩展名(.mp4)，避免 011015_780.mp4 被域名正则误删
    .replace(/\.\w+$/, '')
  // 清楚域名(hjd2048.com)
    .replace(/^\[?(\w+\.)+[A-Z]+\]?@?/gi, '')
  // 清除嵌套在中文站点前缀后的域名（如 [电影天堂www.dytt89.com] -> DYTT-89）
    .replace(
      /(?<![a-z0-9])(?:https?:\/\/)?(?:www\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|net|org|cn|tv|cc|la|me|xyz|top|vip|info|pw|io|gg|app|co|jp|uk|tw|hk|club|site|online|live|pro|biz|fun|icu|work|shop|store|mobi|asia|wang|xin|pub|ink|red|kim|blue|run|ltd|link|space|tech|wiki|dev|ai|so|to|be|de|fr|ru|eu|us|ca|au|kr|in|ch|nl|se|no|fi|dk|es|it|pl|cz|tr|br|mx|sg|my|th|vn|id|ph|ws|bz|vc|ag|fm|am|im|sh|cx|sx|gs|ms|tc|vg|ac|st|nu|tk|ml|ga|cf|gq)(?:\.[a-z]{2})?(?![a-z0-9])@?/gi,
      ' | ',
    )
  // 清除恢复工具和转码工具追加的来源尾标，避免 prob43、iris31 被当成番号。
    .replace(/[._-](?:re)?stored\d*(?:[._-].*)?$/i, '')
    .replace(/[\^._-]+wm(?:\d+|[._-].*)?$/i, '')
  // 清除中文（保留硬分隔符，避免跨汉字的英文与年份被拼接为假番号如 AI-2023）
    .replace(/[\u4E00-\u9FA5]+/g, ' | ')
  // 清除日语
    .replace(/[\u3040-\u309F\u30A0-\u30FF]+/g, ' | ')
  // 电影常用格式/分辨率/帧率/编码名称
    .replace(
      /(?<![a-z0-9])(?:BDRIP|HDRIP|WEBRIP|WEB[-_.]?DL|BLURAY|BLU-RAY|REMUX|HDR10\+?|HEVC|DVDRIP|HDTVRIP|HDTV|AC3|AAC\d?(?:\.\d)?|YYETS|BDYS|AV1|VP9|DTS[-_.\s]?HD|\d{3,4}x\d{3,4}|(?:FULL[-_.\s]?HD|FHD|UHD|QHD|WQHD|BD|HD|SD)[-_.\s]?(?:4320|2160|1440|1080|720|540|480|360)[pi]?|(?:4320|2160|1440|1080|720|540|480|360)[pi]|(?:H|X)[-_.\s]?26[45]|(?:FPS|FRAME)[-_.\s]?(?:24|25|30|50|60|120)|(?:24|25|30|50|60|120)[-_.\s]?FPS|UHD|FHD)(?![a-z0-9])/gi,
      ' | ',
    )
  // 清除@SIS001@
    .replace(/@\w+@/, '')
  // 清除 share_db86f06fdfbf31573ca6828ac0716d22
    .replace(/share_\w{32}/, '')
  // 清除站点域名后附带的四位发布批次，如 0629mide661
    .replace(/^[-_.]?\d{4}(?=[a-z]{2,5}\d{2,5}(?:[^a-z0-9]|$))/i, '')

  /**
   * ================================================================================
   * 步骤2：按格式优先级匹配番号
   * ================================================================================
   * 目标：优先识别特殊站点格式，再处理通用字母数字番号。
   * 数据源：规范化后的文件名。
   * 操作：
   * 1) 依次尝试格式规则
   * 2) 返回首个结果；全部失败时返回 null
   */
  const candidateName = stripRecoverySequencePrefix(cleanName, normalizedName)
  logger.info('开始匹配番号格式', candidateName)

  /** 2.1 选择最靠前候选，避免标题数字抢走文件名开头的番号。 */
  const candidate = findAvNumberMatch(candidateName)
  if (candidate) {
    const result = candidate.format(candidate.match)
    logger.info('番号格式匹配完成', result)
    return result
  }

  logger.info('番号格式匹配完成，未识别', filename)
  return null
}
