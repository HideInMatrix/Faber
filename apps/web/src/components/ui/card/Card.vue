<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { Primitive, type PrimitiveProps } from 'reka-ui'
import { cn } from '@/lib/utils'
import { cardVariants } from '.'

interface Props extends /* @vue-ignore */ HTMLAttributes {
  as?: Exclude<PrimitiveProps['as'], undefined>
  asChild?: boolean
  class?: HTMLAttributes['class']
}

const props = withDefaults(defineProps<Props>(), {
  as: 'div',
  asChild: false,
})
</script>

<template>
  <Primitive
    data-slot="card"
    :as="props.as"
    :as-child="props.asChild"
    :class="cn(cardVariants(), props.class)"
  >
    <slot />
  </Primitive>
</template>
