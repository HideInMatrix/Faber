<script setup lang="ts">
import { computed } from 'vue'
import { Copy, FileDiff, FilePenLine, FilePlus2, Folder } from '@lucide/vue'
import type { ChatSource, ChatTurn } from '@micromatrix/control-plane'
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger } from '@/components/ui/trace'
import { t } from '@/composables/useLocale'

const props = defineProps<{ turn: ChatTurn }>()
defineEmits<{ copy: [source: ChatSource] }>()
type Change = '新建' | '修改' | '写入'
interface FileChange { path: string; name: string; action: Change }

const sensitive = /(?:bearer|basic)\s+\S+|(?:password|passwd|token|api[ _-]?key|secret|authorization|cookie|密码|密钥|令牌)["']?\s*[:=：]\s*\S|\b(?:sk-|gh[pousr]_|github_pat_|AKIA)[\w-]{12,}|\beyJ[\w-]+\.[\w-]+\./i

// Old activities may predate sources, and the source list itself is capped.
function relativePath(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096
    || /^(?:[\\/]|~[\\/])|[\x00-\x1f:?#]|%(?:2e|2f|5c)|\[PASSWORD\]/i.test(value) || sensitive.test(value.normalize('NFKC'))) return
  const parts = value.split(/[\\/]/)
  if (parts.includes('..')) return
  return parts.filter(part => part && part !== '.').join('/')
}

const changes = computed(() => {
  const files = new Map<string, Change>()
  for (const item of props.turn.activities ?? []) {
    if (item.kind !== 'tool' || item.status !== 'complete' || !item.input
      || (item.name !== 'write' && item.name !== 'edit')) continue
    let path: string | undefined
    try { path = relativePath(JSON.parse(item.input)?.path) } catch { continue }
    if (!path || files.has(path)) continue
    const action = item.name === 'edit' || item.output?.startsWith('Successfully updated ') ? '修改'
      : item.output?.startsWith('Successfully created ') ? '新建' : '写入'
    files.set(path, action)
  }
  for (const source of props.turn.sources ?? []) {
    if (source.kind !== 'file' || source.action !== 'write') continue
    const path = relativePath(source.target)
    if (path && !files.has(path)) files.set(path, '写入')
  }
  const groups = new Map<string, FileChange[]>()
  for (const [path, action] of files) {
    const split = path.lastIndexOf('/')
    const directory = split < 0 ? '.' : path.slice(0, split)
    const group = groups.get(directory) ?? []
    group.push({ name: path.slice(split + 1), path, action })
    groups.set(directory, group)
  }
  return { groups, count: files.size }
})
</script>

<template>
  <Trace v-if="changes.count" data-file-changes class="mt-1 text-xs">
    <TraceCollapsible>
      <TraceCollapsibleTrigger class="gap-1.5 rounded-full border border-border px-2.5 py-1 hover:bg-accent">
        <FileDiff :size="13" aria-hidden="true" />{{ t('已变更 {count} 个文件', { count: changes.count }) }}
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent class="ml-0 max-h-64 overflow-y-auto border-0 pl-0">
        <div v-for="[directory, files] of changes.groups" :key="directory" class="mb-1">
          <div class="flex items-center gap-1.5 px-2 py-1">
            <Folder :size="13" class="shrink-0" aria-hidden="true" />
            <span class="truncate font-mono" :title="directory">{{ directory }}</span>
          </div>
          <button v-for="file in files" :key="file.path" type="button"
            class="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md py-1 pl-6 pr-2 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            :title="file.path" :aria-label="t('复制 {source}', { source: file.path })"
            @click="$emit('copy', { kind: 'file', target: file.path, label: file.name, action: 'write' })">
            <component :is="file.action === '新建' ? FilePlus2 : FilePenLine" :size="13" class="shrink-0" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate font-mono text-foreground">{{ file.name }}</span>
            <span :class="{ 'text-success': file.action === '新建' }">{{ t(file.action) }}</span>
            <Copy :size="12" class="shrink-0" aria-hidden="true" />
          </button>
        </div>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>
</template>
