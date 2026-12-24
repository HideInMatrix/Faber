<script setup lang="ts">
import { Select } from '@/components/ui/select'
import { t } from '../../composables/useLocale'

import { FormField } from '@/components/ui/form'
import type { RuntimeDraft } from '../../types'

const mode = defineModel<RuntimeDraft['permission_mode']>({ required: true })

defineProps<{
  disabled?: boolean
}>()

const options: Array<{
  value: RuntimeDraft['permission_mode']
  label: string
}> = [
  {
    value: 'safe',
    label: '请求批准',
  },
  {
    value: 'trusted',
    label: '帮我批准',
  },
  {
    value: 'dangerous',
    label: '完全访问权限',
  },
]

</script>

<template>
  <FormField :label="t('权限模式')">
    <Select
      v-model="mode"
      :disabled="disabled"
      :options="options.map(item => ({ value: item.value, label: t(item.label) }))"
    />
  </FormField>
</template>
