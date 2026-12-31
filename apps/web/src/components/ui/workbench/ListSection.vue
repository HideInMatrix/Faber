<script setup lang="ts">
import { useId } from 'vue'
import { Card } from '@/components/ui/card'
import { t } from '@/composables/useLocale'

defineProps<{ title: string; message?: string | undefined }>()
const headingId = useId()
</script>

<template>
  <section class="mt-6 first:mt-0" :aria-labelledby="headingId">
    <header class="mb-2.5 flex items-center justify-between gap-2">
      <h2 :id="headingId" class="m-0 font-serif text-[17px] leading-[1.4] font-medium text-foreground">{{ title }}</h2>
      <slot name="action" />
    </header>
    <Card class="overflow-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" role="region" :aria-labelledby="headingId" tabindex="0">
      <table class="w-full min-w-[420px] border-collapse text-left [&_tbody:last-child_tr:last-child_td]:border-b-0 [&_td]:h-14 [&_td]:border-b [&_td]:border-border [&_td]:px-4 [&_td]:py-2 [&_td:last-child]:w-[132px] [&_td:last-child]:text-right [&_th]:h-10 [&_th]:border-b [&_th]:border-border [&_th]:bg-secondary [&_th]:px-4 [&_th]:py-2 [&_th]:text-xs [&_th]:font-medium [&_th]:text-muted-foreground [&_th:last-child]:w-[132px] [&_th:last-child]:text-right [&_th:nth-child(2)]:w-[152px]" :aria-labelledby="headingId">
        <thead><tr><th scope="col">{{ t('名称') }}</th><th scope="col">{{ t('状态') }}</th><th scope="col">{{ t('操作') }}</th></tr></thead>
        <tbody>
          <slot />
          <tr v-if="message"><td colspan="3" class="!w-auto !text-start text-sm text-muted-foreground" role="status">{{ message }}</td></tr>
        </tbody>
        <slot name="extraRows" />
      </table>
    </Card>
  </section>
</template>
