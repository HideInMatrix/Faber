<script setup lang="ts">
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block'
import type { ChatToolActivity } from '@micromatrix/control-plane'
import { t } from '@/composables/useLocale'
defineProps<{ item: ChatToolActivity }>()
</script>
<template>
  <CodeBlock size="sm" class="bg-secondary">
    <CodeBlockContent wrap class="max-h-64 whitespace-pre-wrap [overflow-wrap:anywhere]">
      {{ '$ ' + (item.detail || t('命令已隐藏')) + (item.output ? '\n' + item.output : '') }}
    </CodeBlockContent>
  </CodeBlock>
  <div v-if="item.count !== undefined" class="mt-1 text-muted-foreground">{{ t('输出 {count} 行，仅展示安全片段', {count: item.count}) }}</div>
</template>
