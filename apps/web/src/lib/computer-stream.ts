import { ref } from 'vue'
import type { ComputerStreamTarget } from '@micromatrix/control-plane'
import { t } from '../composables/useLocale'

// Keep credentials out of the rendered page when preview starts and while it is active.
export const streamPrivacyActive = ref(false)

export function targetName({ scope, label }: ComputerStreamTarget) {
  if (label) return label
  if (scope.startsWith('page:')) return t('浏览器') + ' · ' + scope.slice(5).split('/')[0]
  if (scope.startsWith('pid:') && !scope.includes('/window:')) return scope
  return scope.startsWith('display:')
    ? t('显示器 {id}', { id: scope.slice(8) })
    : t('窗口 {id}', { id: scope.split('/window:')[1] ?? '' })
}

const messages: Record<string, string> = {
  ACTIONS_DISABLED: '请启用电脑控制和操作权限',
  READ_ONLY: '请启用电脑控制和操作权限',
  RUNTIME_STOPPED: '电脑控制已断开',
  CAPTURE_UNAVAILABLE: '实时画面暂不可用',
  CAPTURE_FAILED: '实时画面暂不可用',
  COMPUTER_USE_FAILED: '实时画面暂不可用',
  TARGETS_EMPTY: '没有可用的窗口或显示器',
  VISUAL_SECURE_CONTENT: '受保护内容，无法预览',
  SECURE_INPUT_ACTIVE: '请退出密码输入后重试',
  DESKTOP_ACCESS_REQUIRED: '请先解锁桌面',
  TARGET_GONE: '目标已失效，请重新选择',
  STALE_OBSERVATION: '目标状态已变化，请重试',
  FOREGROUND_REQUIRED: '目标窗口未激活',
  WINDOW_FOCUS_REQUIRED: '目标窗口未激活',
  WINDOW_AX_SCOPE_UNAVAILABLE: '无法识别该应用窗口，请重试',
  SCREEN_RECORDING_PERMISSION_REQUIRED: '请授权屏幕录制',
  ACCESSIBILITY_PERMISSION_REQUIRED: '请授权辅助功能',
  VISUAL_UNSUPPORTED: '当前系统不支持预览',
  BUSY: '电脑控制正忙',
  'Computer Use busy': '电脑控制正忙',
  'Computer Use disconnected': '电脑控制已断开',
  'Computer Use unavailable': '电脑控制不可用',
  'Start Runtime with Computer Use enabled': '请启用电脑控制并启动 Runtime',
  'Stream authentication timeout': '连接超时',
  'Stream transport disconnected': '实时流已断开',
  'Stream changed': '会话已变更',
  'Stream close was not acknowledged': '未能确认关闭',
  'Stream close failed': '关闭失败',
  'Confirmation expired': '确认已过期',
  'Stream could not start': '启动失败，请重试',
}

export function streamMessage(code: string) {
  return t(Object.hasOwn(messages, code) ? messages[code]! : '实时画面暂不可用')
}
