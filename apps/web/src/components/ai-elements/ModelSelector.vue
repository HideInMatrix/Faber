<script setup lang="ts">
import { ChevronDownIcon } from '@lucide/vue'
import { computed } from 'vue'
import type { AcceptableValue } from 'reka-ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { InputGroupButton } from '@/components/ui/chat-input-group'
import type { ChatModel, ChatThinkingEffort, ChatThinkingLevel } from '@micromatrix/control-plane'
import { t } from '@/composables/useLocale'

// Both menus are copied from shadcn-vue's ModelSelectorDemo.vue (see docs/shadcn-vue.md).
// The surrounding InputGroup / InputGroupAddon and editor live in PromptInput.
const props = defineProps<{
  options: readonly (ChatModel & { value: string })[]
  allowedEfforts: readonly ChatThinkingEffort[] | null
  disabled: boolean
  refreshing: boolean
}>()
const emit = defineEmits<{ open: [] }>()
const selectedModel = defineModel<string>('model', { required: true })
const selectedEffort = defineModel<ChatThinkingEffort>('effort', { required: true })

const providers = computed(() => {
  const groups = new Map<string, { id: string; name: string; models: { id: string; name: string }[] }>()
  for (const item of props.options) {
    let group = groups.get(item.provider)
    if (!group) {
      group = { id: item.provider, name: item.providerName || item.provider, models: [] }
      groups.set(item.provider, group)
    }
    group.models.push({ id: item.value, name: item.model })
  }
  return [...groups.values()]
})
const effortLabels = {
  low: '低', medium: '中', high: '高', xhigh: '极高',
} satisfies Record<ChatThinkingLevel, string>
const efforts = computed(() => (Object.keys(effortLabels) as ChatThinkingLevel[])
  .filter(id => !props.allowedEfforts || props.allowedEfforts.includes(id))
  .map(id => ({ id, name: t(effortLabels[id]) })))
// Reka also emits non-string values. Accept only entries in the active menu.
const model = computed<string, AcceptableValue>({
  get: () => selectedModel.value,
  set(value) {
    const match = props.options.find(item => item.value === value)
    if (match) selectedModel.value = match.value
  },
})
const effort = computed<ChatThinkingEffort, AcceptableValue>({
  get: () => selectedEffort.value,
  set(value) {
    const match = efforts.value.find(item => item.id === value)
    if (match) selectedEffort.value = match.id
  },
})
const currentModel = computed(() => props.options.find(item => item.value === model.value))
const currentEffort = computed(() => {
  if (effort.value === 'default') return t('默认')
  if (effort.value === 'none') return t('关')
  return t(effortLabels[effort.value])
})
const modelTitle = computed(() => {
  const item = currentModel.value
  return item ? (item.providerName || item.provider) + ' · ' + item.model : t('选择模型')
})
const modelLabel = computed(() => {
  const item = currentModel.value
  if (!item || props.options.some(other => other.model === item.model && other.provider !== item.provider)) {
    return modelTitle.value
  }
  return item.model
})
</script>

<template>
  <DropdownMenu @update:open="open => { if (open) emit('open') }">
    <DropdownMenuTrigger as-child>
      <InputGroupButton
        size="sm"
        variant="ghost"
        :aria-label="t('选择模型')"
        :title="modelTitle"
        v-bind="{ 'aria-description': modelTitle }"
        :disabled="disabled || refreshing"
        class="ai-model-select h-8 min-w-0 max-w-[140px] rounded-[9px] bg-secondary px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <span class="truncate">{{ modelLabel }}</span>
        <ChevronDownIcon :size="13" />
      </InputGroupButton>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" :collision-padding="8" class="z-40 max-h-[50vh] w-60 max-w-[calc(100vw-16px)] overflow-y-auto rounded-xl border border-border bg-card p-1 text-foreground shadow-[0_10px_28px_rgba(0,0,0,0.12)]">
      <DropdownMenuRadioGroup v-model="model">
        <template v-for="(provider, index) in providers" :key="provider.id">
          <DropdownMenuSeparator v-if="index > 0" />
          <DropdownMenuGroup v-bind="{ 'aria-label': provider.name }">
            <DropdownMenuLabel class="truncate text-xs text-muted-foreground">
              <span :title="provider.name">{{ provider.name }}</span>
            </DropdownMenuLabel>
            <DropdownMenuRadioItem
              v-for="item in provider.models"
              :key="item.id"
              :value="item.id"
            >
              <span class="truncate" :title="item.name">{{ item.name }}</span>
            </DropdownMenuRadioItem>
          </DropdownMenuGroup>
        </template>
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>
  <DropdownMenu v-if="efforts.length">
    <DropdownMenuTrigger as-child>
      <InputGroupButton
        size="sm"
        variant="ghost"
        :aria-label="t('思考强度')"
        v-bind="{ 'aria-description': currentEffort }"
        :disabled="disabled || refreshing"
        class="ai-effort-select h-8 min-w-0 rounded-[9px] bg-secondary px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        {{ currentEffort }}
        <ChevronDownIcon :size="13" />
      </InputGroupButton>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" :collision-padding="8" class="z-40 max-h-[50vh] w-36 overflow-y-auto rounded-xl border border-border bg-card p-1 text-foreground shadow-[0_10px_28px_rgba(0,0,0,0.12)]">
      <DropdownMenuRadioGroup v-model="effort" v-bind="{ 'aria-label': t('思考强度') }">
        <DropdownMenuRadioItem
          v-for="item in efforts"
          :key="item.id"
          :value="item.id"
        >
          {{ item.name }}
        </DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>
</template>

<style scoped>
:is(.ai-model-select, .ai-effort-select):focus-visible {
  color: oklch(var(--foreground));
  background: oklch(var(--accent));
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>
