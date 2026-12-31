<script setup lang="ts">
import { t } from '../../composables/useLocale'
import type { RuntimeDraft } from '../../types'

const mode = defineModel<RuntimeDraft['permission_mode']>({ required: true })

defineProps<{
  disabled?: boolean
}>()

const options: Array<{
  value: RuntimeDraft['permission_mode']
  label: string
}> = [
  { value: 'safe', label: '请求批准' },
  { value: 'trusted', label: '帮我批准' },
  { value: 'dangerous', label: '完全访问权限' },
]
</script>

<template>
  <div class="grid gap-1.5">
    <span class="text-xs font-medium text-muted-foreground">{{ t('权限模式') }}</span>
    <div class="inline-grid w-full grid-cols-3 items-center rounded-[9px] border border-border bg-secondary p-0.5" role="radiogroup" :aria-label="t('权限模式')">
      <button
        v-for="item in options"
        :key="item.value"
        type="button"
        role="radio"
        :aria-checked="mode === item.value"
        :disabled="disabled"
        class="cursor-pointer truncate rounded-[7px] border-0 px-2.5 py-1 text-[12.5px] leading-[1.25] font-medium transition-all disabled:cursor-not-allowed disabled:opacity-45"
        :class="mode === item.value
          ? 'bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.07)]'
          : 'bg-transparent text-muted-foreground hover:text-foreground'"
        @click="mode = item.value"
      >{{ t(item.label) }}</button>
    </div>
  </div>
</template>
