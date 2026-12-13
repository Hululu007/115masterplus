import { reactive, readonly } from 'vue'
import { notifyGlobalToast } from '@/components/Toast/useToast'
import { appLogger } from '@/utils/logger'

const logger = appLogger.sub('DriveBackgroundQueue')

const DEFAULT_MAX_CONCURRENCY = 2

interface QueuedDriveTask {
  label: string
  task: () => Promise<void>
  resolve: () => void
}

const state = reactive({
  pendingCount: 0,
  runningCount: 0,
  currentLabel: '',
})

const pendingQueue: QueuedDriveTask[] = []

function pumpQueue(maxConcurrency = DEFAULT_MAX_CONCURRENCY) {
  while (state.runningCount < maxConcurrency && pendingQueue.length > 0) {
    const item = pendingQueue.shift()!
    state.pendingCount = pendingQueue.length
    state.runningCount += 1
    state.currentLabel = item.label

    void item.task()
      .catch((error) => {
        logger.warn('后台网盘任务执行异常', item.label, error)
        /** 兜底：任务内部未处理的异常也要告知用户，即使已切换到其它页面 */
        const reason = error instanceof Error && error.message ? `：${error.message}` : ''
        notifyGlobalToast('error', `后台任务「${item.label}」执行失败${reason}`)
      })
      .finally(() => {
        state.runningCount = Math.max(0, state.runningCount - 1)
        if (state.runningCount === 0 && pendingQueue.length === 0)
          state.currentLabel = ''
        item.resolve()
        pumpQueue(maxConcurrency)
      })
  }
}

/** 只读后台网盘任务队列状态 */
export const backgroundDriveQueueState = readonly(state)

/**
 * 将原生 115 网盘操作放入受控并发的后台队列，不阻塞当前页面交互
 */
export function enqueueBackgroundDriveTask(
  label: string,
  task: () => Promise<void>,
): Promise<void> {
  return new Promise<void>((resolve) => {
    pendingQueue.push({ label, task, resolve })
    state.pendingCount = pendingQueue.length
    pumpQueue()
  })
}
