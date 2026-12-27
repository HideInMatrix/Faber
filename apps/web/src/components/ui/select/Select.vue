<script setup lang="ts" generic="T extends string">
import { computed, onMounted, ref, shallowRef, type HTMLAttributes } from 'vue'
import { Check, ChevronDown } from '@lucide/vue'
import {
  SelectContent, SelectIcon, SelectItem, SelectItemIndicator, SelectItemText,
  SelectPortal, SelectRoot, SelectTrigger, SelectValue, SelectViewport,
} from 'reka-ui'
import { cn } from '@/lib/utils'

defineOptions({ inheritAttrs: false })
interface Props extends /* @vue-ignore */ HTMLAttributes {
  modelValue: T | undefined
  options: readonly { value: NoInfer<T>; label: string }[]
  disabled?: boolean | undefined
  compact?: boolean
  class?: HTMLAttributes['class']
}
const props = defineProps<Props>()
const emit = defineEmits<{ 'update:modelValue': [value: T] }>()
const value = computed<string>({
  get: () => props.modelValue ?? '',
  set(next) {
    const option = props.options.find(item => item.value === next)
    if (option) emit('update:modelValue', option.value)
  },
})
const selected = computed(() => props.options.find(option => option.value === props.modelValue))
const trigger = ref<{ $el: HTMLElement }>()
const portal = shallowRef<HTMLElement | string>('body')
onMounted(() => {
  // A modal dialog makes content portalled outside it inert.
  portal.value = trigger.value?.$el.closest('dialog') ?? 'body'
})
</script>

<template>
  <SelectRoot v-model="value" :disabled="!!disabled">
    <SelectTrigger
      ref="trigger"
      v-bind="$attrs"
      data-slot="select-trigger"
      :class="cn(
        'qc-field flex h-9 w-full min-w-0 cursor-pointer items-center rounded-lg font-normal leading-none',
        compact ? 'justify-center px-1 text-xs' : 'justify-between gap-2 px-2.5 text-sm',
        props.class,
      )"
    >
      <SelectValue class="inline-flex min-w-0 items-center truncate leading-none"><slot>{{ selected?.label }}</slot></SelectValue>
      <SelectIcon v-if="!compact" as-child><ChevronDown class="size-4 shrink-0 opacity-60" /></SelectIcon>
    </SelectTrigger>
    <SelectPortal :to="portal">
      <SelectContent
        data-slot="select-content"
        position="popper" align="start" :side-offset="4" :collision-padding="8"
        class="qc-menu overflow-hidden text-sm font-normal"
        style="min-width: var(--reka-select-trigger-width); max-width: var(--reka-select-content-available-width)"
      >
        <SelectViewport style="max-height: min(18rem, calc(var(--reka-select-content-available-height) - 8px))">
          <SelectItem
            v-for="option in options" :key="option.value" :value="option.value"
            data-slot="select-item"
            class="relative flex cursor-pointer select-none items-center rounded-lg py-2 pl-2.5 pr-8 outline-none"
          >
            <SelectItemText>{{ option.label }}</SelectItemText>
            <SelectItemIndicator class="absolute right-2 flex"><Check class="size-4" /></SelectItemIndicator>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
