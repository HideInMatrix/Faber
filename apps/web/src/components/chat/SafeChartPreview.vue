<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'
import type { CodeBlockNode } from 'vue-stream-markdown'
import { parseChart } from '@/lib/message-artifact'

const MessageChart = defineAsyncComponent(() => import('../ai-elements/MessageChart.vue'))
const props = defineProps<{ node: CodeBlockNode }>()
const chart = computed(() => parseChart(props.node.value))
</script>

<template>
  <MessageChart v-if="chart" :chart="chart" />
  <pre v-else class="overflow-x-auto p-4 font-mono text-xs text-muted-foreground"><code>{{ node.value }}</code></pre>
</template>
