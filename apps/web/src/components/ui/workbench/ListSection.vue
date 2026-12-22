<script setup lang="ts">
import { useId } from 'vue'
import { t } from '@/composables/useLocale'

defineProps<{ title: string; message?: string | undefined }>()
const headingId = useId()
</script>

<template>
  <section class="qc-section" :aria-labelledby="headingId">
    <header class="qc-section-head">
      <h2 :id="headingId" class="qc-section-title">{{ title }}</h2>
      <slot name="action" />
    </header>
    <div class="qc-panel qc-table-wrap" role="region" :aria-labelledby="headingId" tabindex="0">
      <table class="qc-table" :aria-labelledby="headingId">
        <thead><tr><th scope="col">{{ t('名称') }}</th><th scope="col">{{ t('状态') }}</th><th scope="col">{{ t('操作') }}</th></tr></thead>
        <tbody>
          <slot />
          <tr v-if="message"><td colspan="3" class="qc-detail-cell text-sm text-muted-foreground" role="status">{{ message }}</td></tr>
        </tbody>
        <slot name="extraRows" />
      </table>
    </div>
  </section>
</template>
