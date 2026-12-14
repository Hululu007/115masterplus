import { h, ref, shallowRef } from 'vue'
import { useAppDialog } from '@/app/dialog'
import { useToast } from '@/components'
import { useDriveSpaceInfoStore } from '@/store/driveSpaceInfo'
import { drive115 } from '@/utils/drive115Instance'

const emptying = shallowRef(false)

/** 清空 115 回收站（按账号 rb_pass 设置决定是否必填安全密码，成功后刷新网盘容量） */
export function useEmptyRecycleBin() {
  const dialog = useAppDialog()
  const toast = useToast()
  const spaceInfo = useDriveSpaceInfoStore()

  async function emptyRecycleBin(): Promise<boolean> {
    if (emptying.value)
      return false

    emptying.value = true
    try {
      const listRes = await drive115.file.getRbList({
        aid: 7,
        cid: 0,
        offset: 0,
        limit: 1,
        format: 'json',
      })

      if (!listRes.state) {
        toast.error(listRes.error || '查询 115 回收站状态失败，请稍后重试')
        return false
      }

      const totalCount = Number(listRes.count ?? 0)
      if (!Number.isFinite(totalCount) || totalCount <= 0) {
        toast.info('115 回收站当前为空，无需清空')
        return false
      }

      const requiresPassword = Boolean(listRes.rb_pass)
      const passwordDraft = ref('')

      const confirmed = await dialog.confirm({
        title: '清空 115 回收站',
        confirmText: '彻底清空',
        cancelText: '取消',
        content: () => h('div', { class: 'flex flex-col gap-3 py-1 text-sm' }, [
          h('p', { class: 'text-error leading-relaxed' }, `回收站当前共有 ${totalCount} 项文件或目录。清空后将彻底删除，无法恢复！`),
          h('div', { class: 'flex flex-col gap-1.5' }, [
            h('label', { class: 'text-base-content/75 text-xs' }, requiresPassword
              ? '当前账号已开启回收站安全密码，请输入后继续：'
              : '当前账号未开启回收站安全密码，可直接留空清空；如已开启可在此填入：'),
            h('input', {
              type: 'password',
              autocomplete: 'off',
              autofocus: true,
              class: 'input input-sm input-bordered w-full rounded-xl',
              placeholder: requiresPassword
                ? '请输入 115 回收站安全密码（通常为 6 位数字）'
                : '留空即可（可选）',
              value: passwordDraft.value,
              onInput: (event: Event) => {
                passwordDraft.value = (event.target as HTMLInputElement).value
              },
            }),
          ]),
        ]),
      })

      if (!confirmed)
        return false

      const password = passwordDraft.value.trim()
      if (requiresPassword && !password) {
        toast.warning('请输入 115 回收站安全密码')
        return false
      }

      const cleanRes = await drive115.file.cleanAllRbFiles({ password })
      if (!cleanRes.state) {
        toast.error(cleanRes.error || cleanRes.error_msg || cleanRes.message || '清空回收站失败，请检查安全密码是否正确')
        return false
      }

      toast.success('已清空 115 回收站')
      void spaceInfo.execute()
      return true
    }
    catch (error) {
      toast.error(error instanceof Error ? error.message : '清空回收站时发生异常')
      return false
    }
    finally {
      emptying.value = false
    }
  }

  return {
    emptyingRecycleBin: emptying,
    emptyRecycleBin,
  }
}
