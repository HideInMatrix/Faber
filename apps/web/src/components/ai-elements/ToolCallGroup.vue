<script setup lang="ts">
import { computed } from 'vue'
import { ChevronDown, Folder, Monitor, Plug, Search, Sparkles, Terminal, Wrench } from '@lucide/vue'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { t } from '@/composables/useLocale'

interface ToolGroup {
  key: string
  kind: 'computer' | 'workspace' | 'shell' | 'mcp' | 'skill' | 'search' | 'other'
  title: string
  steps: string[]
}

const props = defineProps<{
  tools: string[]
  running?: boolean
}>()

const WORKSPACE_NAMES = new Set(['read', 'write', 'edit', 'ls', 'grep', 'find'])

function classify(raw: string): { key: string; kind: ToolGroup['kind']; title: string } {
  const space = raw.indexOf(' ')
  const name = space >= 0 ? raw.slice(0, space) : raw
  const arg = space >= 0 ? raw.slice(space + 1).trim() : ''
  if (name.startsWith('computer_')) {
    return { key: 'computer', kind: 'computer', title: 'Computer' }
  }
  if (name === 'mcp_call' || name === 'mcp_connect') {
    const slash = arg.indexOf('/')
    const service = (slash >= 0 ? arg.slice(0, slash) : arg).replace(/^mcp:/, '') || 'MCP'
    return { key: `mcp:${service}`, kind: 'mcp', title: service }
  }
  if (name === 'skills_read') {
    const skill = arg || 'Skill'
    return { key: `skill:${skill}`, kind: 'skill', title: `Skill · ${skill}` }
  }
  if (name === 'bash') {
    return { key: 'shell', kind: 'shell', title: 'Shell' }
  }
  if (WORKSPACE_NAMES.has(name)) {
    return { key: 'workspace', kind: 'workspace', title: 'Workspace' }
  }
  if (name === 'capabilities_search') {
    return { key: 'search', kind: 'search', title: t('能力检索') }
  }
  return { key: `other:${name}`, kind: 'other', title: name }
}

const groups = computed<ToolGroup[]>(() => {
  const list: ToolGroup[] = []
  const byKey = new Map<string, ToolGroup>()
  for (const step of props.tools) {
    const info = classify(step)
    const existing = byKey.get(info.key)
    if (existing) {
      existing.steps.push(step)
    } else {
      const group: ToolGroup = { ...info, steps: [step] }
      byKey.set(info.key, group)
      list.push(group)
    }
  }
  return list
})

function iconFor(kind: ToolGroup['kind']) {
  switch (kind) {
    case 'computer': return Monitor
    case 'workspace': return Folder
    case 'shell': return Terminal
    case 'mcp': return Plug
    case 'skill': return Sparkles
    case 'search': return Search
    default: return Wrench
  }
}
</script>

<template>
  <div v-if="groups.length" class="grid gap-1.5">
    <Collapsible v-for="(group, index) in groups" :key="group.key" v-slot="{ open }">
      <div class="ai-tool-card">
        <CollapsibleTrigger as-child>
          <button type="button" class="ai-tool-trigger">
            <component :is="iconFor(group.kind)" :size="14" class="shrink-0 text-muted-foreground" aria-hidden="true" />
            <span class="font-medium leading-none text-foreground">{{ group.title }}</span>
            <span v-if="group.kind === 'computer'" class="text-xs leading-none text-muted-foreground">{{ t('电脑') }}</span>
            <span class="ml-auto text-xs leading-none text-muted-foreground">
              {{ running && index === groups.length - 1 ? t('执行中…') : t('{count} 步操作', { count: group.steps.length }) }}
            </span>
            <ChevronDown
              :size="14"
              class="shrink-0 text-muted-foreground transition-transform duration-150"
              :class="{ 'rotate-180': open }"
              aria-hidden="true"
            />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div class="ai-tool-steps">
            <div v-for="(step, idx) in group.steps" :key="idx" class="ai-tool-step">
              <span class="text-muted-foreground/70">{{ idx + 1 }}.</span>
              <span class="min-w-0 flex-1 break-all">{{ step }}</span>
            </div>
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  </div>
</template>

<style scoped>
.ai-tool-card {
  width: min(100%, 520px);
  border-radius: 10px;
  background: oklch(var(--qc-chat-tool));
  border: 1px solid oklch(var(--border));
  overflow: hidden;
}
.ai-tool-trigger {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 11px;
  font-size: 12.5px;
  background: transparent;
  border: 0;
  text-align: left;
}
.ai-tool-trigger:hover {
  background: oklch(var(--accent));
}
.ai-tool-steps {
  display: grid;
  gap: 4px;
  padding: 6px 11px 9px;
  border-top: 1px solid oklch(var(--border));
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11.5px;
  line-height: 1.5;
  color: oklch(var(--muted-foreground));
}
.ai-tool-step {
  display: flex;
  gap: 6px;
}
</style>
