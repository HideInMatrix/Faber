<script setup lang="ts">
import { computed } from 'vue'
import { BookOpen, Bookmark, FileText, Globe, Sparkles } from '@lucide/vue'
import type { ChatSource } from '@micromatrix/control-plane'
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger } from '@/components/ui/trace'
import { t } from '@/composables/useLocale'

const props = defineProps<{ sources: ChatSource[] }>()
const references = computed(() => props.sources.filter(item => item.kind !== 'file' || item.action !== 'write'))
defineEmits<{ copy: [source: ChatSource] }>()

function description(source: ChatSource) {
  const kind = source.kind === 'file' ? '读取文件'
    : source.kind === 'skill' ? '读取 Skill' : source.kind === 'memory' ? '项目记忆' : '访问网页'
  return t(kind) + ' · ' + source.label
}
</script>

<template>
  <Trace v-if="references.length" data-sources class="mt-1 text-xs">
    <TraceCollapsible>
      <TraceCollapsibleTrigger class="gap-1.5 rounded-full border border-border px-2.5 py-1 hover:bg-accent">
        <BookOpen :size="13" aria-hidden="true" />
        {{ t('来源 · {count} 项', { count: references.length }) }}
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent class="ml-0 border-0 pl-0">
        <ul class="m-0 flex list-none flex-wrap gap-1.5 p-0">
          <li v-for="source in references" :key="source.kind + ':' + source.label" class="min-w-0 max-w-full">
            <component :is="source.kind === 'web' ? 'span' : 'button'"
              v-bind="source.kind === 'web' ? {} : { type: 'button', onClick: () => $emit('copy', source) }"
              :title="description(source)"
              :aria-label="source.kind === 'web' ? description(source) : t('复制 {source}', { source: description(source) })"
              class="inline-flex max-w-full items-center gap-1.5 rounded-md bg-secondary px-2 py-1 text-xs text-foreground"
              :class="{ 'cursor-pointer hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring': source.kind !== 'web' }">
              <component :is="source.kind === 'web' ? Globe : source.kind === 'skill' ? Sparkles
                : source.kind === 'memory' ? Bookmark : FileText"
                :size="13" class="shrink-0 text-muted-foreground" aria-hidden="true" />
              <span class="min-w-0 truncate">{{ source.label }}</span>
            </component>
          </li>
        </ul>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>
</template>
