import { t } from '@/composables/useLocale'

const names: Record<string,string> = {
  faber_memory_search: '搜索项目记忆', faber_memory_record: '记录项目记忆', faber_memory_save: '更新项目记忆',
  capabilities_search: '搜索可用能力', skills_read: '读取 Skill', mcp_call: '调用插件', mcp_connect: '连接插件',
  request_builtin: '请求启用内置工具', bash: '运行命令', read: '读取文件', ls: '列出目录', write: '写入文件', edit: '编辑文件', find: '查找文件', grep: '搜索文件内容',
  computer_capabilities: '检查电脑能力', computer_targets: '查找窗口和显示器', computer_observe: '观察目标',
  computer_application: '管理应用', computer_batch: '执行批量操作', computer_act: '操作电脑',
  computer_session: '管理电脑会话', computer_open_url: '打开网页', computer_run: '执行电脑操作',
  computer_stream_open: '开始实时操控', computer_stream_close: '结束实时操控', computer_stream_push: '发送操控动作',
  computer_stream_status: '检查实时画面', computer_stream_inspect: '读取窗口控件',
  computer_stream_act: '操作窗口控件', computer_stream_batch: '批量操作控件',
}

export function toolLabel(name: string) {
  return Object.hasOwn(names, name) ? t(names[name]!) : name
}

export function elapsedLabel(ms: number) {
  return ms < 1000 ? t('{count} 毫秒', { count: ms }) : t('{seconds} 秒', { seconds: (ms / 1000).toFixed(1) })
}

export function formatWorkDuration(ms: number, options?: { live?: boolean }) {
  const safeMs = Math.max(0, ms)
  const totalSeconds = Math.floor(safeMs / 1000)
  if (!options?.live && safeMs > 0 && totalSeconds === 0) return t('< 1 秒')
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (days > 0) return t('{days} 天 {hours} 时 {minutes} 分 {seconds} 秒', { days, hours, minutes, seconds })
  if (hours > 0) return t('{hours} 时 {minutes} 分 {seconds} 秒', { hours, minutes, seconds })
  if (minutes > 0) return t('{minutes} 分 {seconds} 秒', { minutes, seconds })
  return t('{seconds} 秒', { seconds })
}
