const DEFAULT_SOURCE_MIN_INTERVAL_MS = 1100
const CHALLENGE_COOLDOWN_MS = 5 * 60 * 1000
const RATE_LIMIT_COOLDOWN_MS = 2 * 60 * 1000

interface SourceLimiterState {
  chain: Promise<void>
  lastStartedAt: number
  cooldownUntil: number
}

const sourceStates = new Map<string, SourceLimiterState>()

function getOrCreateState(sourceName: string): SourceLimiterState {
  let state = sourceStates.get(sourceName)
  if (!state) {
    state = {
      chain: Promise.resolve(),
      lastStartedAt: 0,
      cooldownUntil: 0,
    }
    sourceStates.set(sourceName, state)
  }
  return state
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0)
    return Promise.resolve()
  return new Promise(resolve => globalThis.setTimeout(resolve, ms))
}

/** 标记指定数据源触发验证或限流，仅冷却该源而不中断其他正常数据源。 */
export function markSourceBlocked(
  sourceName: string,
  kind: 'challenge' | 'rate_limited',
  now = Date.now(),
): void {
  if (!sourceName)
    return
  const state = getOrCreateState(sourceName)
  const duration = kind === 'challenge' ? CHALLENGE_COOLDOWN_MS : RATE_LIMIT_COOLDOWN_MS
  const nextUntil = now + duration
  if (nextUntil > state.cooldownUntil)
    state.cooldownUntil = nextUntil
}

/** 判断指定数据源当前是否处于熔断冷却期。 */
export function isSourceCoolingDown(sourceName: string, now = Date.now()): boolean {
  if (!sourceName)
    return false
  const state = sourceStates.get(sourceName)
  if (!state || state.cooldownUntil <= 0)
    return false
  if (now >= state.cooldownUntil) {
    state.cooldownUntil = 0
    return false
  }
  return true
}

/** 对同一数据源串行限速（并发 = 1 + 最小启动间隔），不同数据源之间完全并行。 */
export function runWithSourceLimit<T>(
  sourceName: string,
  task: () => Promise<T>,
  options?: { minIntervalMs?: number },
): Promise<T> {
  const minIntervalMs = options?.minIntervalMs ?? DEFAULT_SOURCE_MIN_INTERVAL_MS
  const state = getOrCreateState(sourceName)

  const run = async (): Promise<T> => {
    const waitMs = state.lastStartedAt > 0
      ? Math.max(0, state.lastStartedAt + minIntervalMs - Date.now())
      : 0
    if (waitMs > 0)
      await sleep(waitMs)
    state.lastStartedAt = Date.now()
    return await task()
  }

  const next = state.chain.then(run, run)
  state.chain = next.then(() => undefined, () => undefined)
  return next
}

/** 重置全部单源限速与冷却状态（供单元测试使用）。 */
export function resetSourceLimiterState(): void {
  sourceStates.clear()
}
