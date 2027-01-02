import type { ChatActivity, ChatToolActivity } from '@micromatrix/control-plane'

export type ThinkingPhase =
  | 'thinking'
  | 'searching'
  | 'executing'
  | 'approval'
  | 'responding'
  | 'stopping'

const SEARCH_TOOLS = new Set([
  'capabilities_search',
  'faber_memory_search',
  'skills_read',
  'read',
  'ls',
  'find',
  'grep',
  'computer_capabilities',
  'computer_targets',
  'computer_observe',
  'computer_stream_status',
  'computer_stream_inspect',
])

export function classifyToolPhase(activity: ChatToolActivity): ThinkingPhase {
  if (activity.approvals?.some(item => item.status === 'queued' || item.status === 'reviewing')) {
    return 'approval'
  }
  if (SEARCH_TOOLS.has(activity.name) || activity.name.endsWith('_search')) {
    return 'searching'
  }
  return 'executing'
}

export function classifyActivityPhase(activity: ChatActivity): ThinkingPhase {
  if (activity.kind === 'reasoning') return 'thinking'
  return classifyToolPhase(activity)
}
