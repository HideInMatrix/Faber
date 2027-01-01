<script setup lang="ts">
import { computed } from 'vue'
import type { CodeBlockNode } from 'vue-stream-markdown'
import { t } from '@/composables/useLocale'
import { staticPreview } from '@/lib/message-artifact'

const props = defineProps<{ node: CodeBlockNode }>()
const documentText = computed(() => {
  if (props.node.value.length > 512_000) return ''
  return staticPreview(props.node.value)
})
</script>

<template>
  <iframe
    v-if="documentText"
    sandbox=""
    referrerpolicy="no-referrer"
    :srcdoc="documentText"
    :title="t('静态 HTML 预览')"
    class="h-80 w-full border-0 bg-white"
  />
  <p v-else class="px-3 py-2 text-xs text-muted-foreground">{{ t('内容过长，无法预览。') }}</p>
</template>
