import type { ToastContainerContext } from './types'
import { inject, provide } from 'vue'

export const TOAST_CONTAINER_KEY = Symbol('toastContainer')

/** 全局回退：不在 ToastContainer 子树中的命令式调用也能访问 */
let globalContainer: ToastContainerContext | undefined

export function useToastContainerProvide(provideValues: ToastContainerContext) {
  provide(TOAST_CONTAINER_KEY, provideValues)
  globalContainer = provideValues
}

export function useToastContainer(): ToastContainerContext | undefined {
  return inject<ToastContainerContext | null>(TOAST_CONTAINER_KEY, null) ?? globalContainer
}

/** 非 setup 环境（如后台任务队列）读取全局 ToastContainer，未挂载时返回 undefined */
export function getGlobalToastContainer(): ToastContainerContext | undefined {
  return globalContainer
}
