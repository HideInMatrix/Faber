<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CheckCircle2, Circle, ListChecks, MinusCircle, XCircle } from '@lucide/vue'
import type { ChatPlan, ChatPlanStepStatus } from '@micromatrix/control-plane'
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger } from '@/components/ui/trace'
import { t } from '@/composables/useLocale'
import ThinkingDots from './ThinkingDots.vue'

const props = defineProps<{ plan: ChatPlan; streaming: boolean; stopping: boolean }>()
const labels: Record<ChatPlanStepStatus, string> = {
  pending: '待执行', in_progress: '进行中', done: '已完成', failed: '执行失败', skipped: '已跳过',
}
const done = computed(() => props.plan.steps.filter(step => step.status === 'done').length)
const failed = computed(() => props.plan.steps.some(step => step.status === 'failed'))
const open = ref(true)
// Keep manual choices across snapshots. Only reset at a change of phase.
watch(() => props.streaming, streaming => {
  open.value = streaming || done.value !== props.plan.steps.length
}, { immediate: true })
</script>

<template>
  <Trace data-plan class="rounded-xl border border-border bg-card text-[13px]">
    <TraceCollapsible v-model:open="open">
      <TraceCollapsibleTrigger class="w-full gap-2 rounded-xl px-3 py-2.5 hover:bg-accent/50">
        <ListChecks :size="16" class="shrink-0" aria-hidden="true" />
        <span class="sr-only">{{ t('任务计划') }}</span>
        <span class="min-w-0 flex-1 font-medium text-foreground [overflow-wrap:anywhere]">{{ plan.title }}</span>
        <span role="status" class="shrink-0 text-xs tabular-nums" :class="{ 'text-danger': failed }">
          {{ t('已完成 {done} / {total}', { done, total: plan.steps.length }) }}
        </span>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent class="m-0 border-0 px-3 pb-3">
        <ol class="m-0 flex list-none flex-col gap-2 p-0">
          <li v-for="step in plan.steps" :key="step.id" :data-status="step.status"
            class="flex min-w-0 items-start gap-2 leading-5">
            <span class="flex h-5 w-4 shrink-0 items-center justify-center">
              <CheckCircle2 v-if="step.status === 'done'" :size="14" class="text-success/80" aria-hidden="true" />
              <ThinkingDots v-else-if="step.status === 'in_progress'" :size="13" phase="executing" :paused="stopping" :class="{ 'plan-idle': !streaming }" />
              <XCircle v-else-if="step.status === 'failed'" :size="14" class="text-danger" aria-hidden="true" />
              <MinusCircle v-else-if="step.status === 'skipped'" :size="14" class="text-text-muted" aria-hidden="true" />
              <Circle v-else :size="13" class="text-text-muted" aria-hidden="true" />
            </span>
            <span class="sr-only">{{ t(labels[step.status]) }}</span>
            <span class="min-w-0 [overflow-wrap:anywhere]"
              :class="{ 'text-text-muted': step.status === 'skipped', 'text-foreground': step.status === 'in_progress' }">
              {{ step.title }}
              <span v-if="step.status === 'in_progress' && !streaming" class="ml-1 text-xs text-text-muted">{{ t('结束时仍在进行') }}</span>
            </span>
          </li>
        </ol>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>
</template>

<style scoped>
.plan-idle :deep(.qc-phase-orbit) {
  animation-play-state: paused;
}
</style>
