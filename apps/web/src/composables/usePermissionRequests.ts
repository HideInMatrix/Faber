import { t } from './useLocale'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import { desktopApi, onDesktopEvent } from '@/api/desktop'
import type { PermissionRequestDto } from '@/types'

function stringifyPermissionArguments(request: PermissionRequestDto | null) {
  if (!request) return ''
  try {
    return JSON.stringify(request.arguments, null, 2)
  } catch {
    return String(request.arguments)
  }
}

function createPermissionState() {
  const permissionRequests = ref<PermissionRequestDto[]>([])
  const permissionResponding = ref(false)
  const activePermissionRequest = computed(() => permissionRequests.value[0] || null)
  return {
    permissionFailure: ref(''),
    permissionRequests,
    permissionResponding,
    activePermissionRequest,
    permissionArguments: computed(() => stringifyPermissionArguments(activePermissionRequest.value)),
  }
}

function createPermissionActions(state: ReturnType<typeof createPermissionState>) {
  const { activePermissionRequest, permissionRequests, permissionResponding } = state
  let pending = false
  let refreshing = false
  let notifiedRequestId = ''

  async function refreshPermissionRequests(surfaceError = false) {
    if (refreshing) { pending = true; return }
    refreshing = true
    try {
      permissionRequests.value = await desktopApi.listPermissionRequests()
      toast.dismiss('permission-refresh')
      const requestId = activePermissionRequest.value?.request_id ?? ''
      if (requestId && requestId !== notifiedRequestId) {
        state.permissionFailure.value = ''
        notifiedRequestId = requestId
        try { await desktopApi.showPermissionPrompt() } catch {
          toast.error(t("有工具请求等待批准，但窗口提醒失败；请在当前弹窗确认。"), { id: 'permission-attention' })
        }
      }
      if (!requestId) {
        if (notifiedRequestId) {
          notifiedRequestId = ''
          void desktopApi.clearPermissionPrompt().catch(() => {})
        }
      }
    } catch (error) {
      if (surfaceError) {
        toast.error(t("审批连接失败，工具可能正在等待批准：{value0}", { value0: error instanceof Error ? error.message : String(error) }), { id: 'permission-refresh', duration: Infinity })
      }
    } finally {
      refreshing = false
      if (pending) { pending = false; void refreshPermissionRequests(true) }
    }
  }

  async function respondPermission(id: string, decision: 'deny' | 'once' | 'session') {
    const request = activePermissionRequest.value
    if (!request || request.request_id !== id || permissionResponding.value) return

    state.permissionFailure.value = ''
    permissionResponding.value = true
    try {
      const accepted = await desktopApi.respondPermissionRequest(request.request_id, decision)
      if (!accepted) toast.error(t("授权请求已过期或不再有效。"))
      else toast.success(t(decision === 'deny' ? '已拒绝' : '已批准') + ' · ' + request.tool_name, { id: 'approval-result' })
      if (!accepted) await refreshPermissionRequests(true)
    } catch {
      if (activePermissionRequest.value?.request_id === id) state.permissionFailure.value = t('审批提交失败，请重试。')
    } finally {
      permissionResponding.value = false
    }
  }

  return { refreshPermissionRequests, respondPermission }
}

export function usePermissionRequests() {
  const state = createPermissionState()
  const actions = createPermissionActions(state)
  let unsubscribe: () => void
  onMounted(() => {
    unsubscribe = onDesktopEvent('permissions', () => void actions.refreshPermissionRequests(true))
  })
  onBeforeUnmount(() => unsubscribe?.())

  return {
    ...state,
    ...actions,
  }
}
