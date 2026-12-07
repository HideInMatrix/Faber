<script setup lang="ts">
import { inject, onBeforeUnmount, ref, useId, watchEffect } from 'vue'
import { X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { t } from '@/composables/useLocale'
import { approvalModalActive } from './context'

const props = defineProps<{ title: string; busy?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const panel = ref<HTMLDialogElement | null>(null)
const titleId = useId()
const closing = ref(false)
let closeTimer: ReturnType<typeof setTimeout> | undefined
const approval = inject(approvalModalActive, ref(false))

watchEffect(() => {
  const dialog = panel.value
  if (!dialog) return
  if (approval.value && dialog.open) dialog.close()
  else if (!approval.value && !dialog.open) dialog.showModal()
}, { flush: 'post' })

function finishDismiss() {
  if (closeTimer !== undefined) clearTimeout(closeTimer)
  closeTimer = undefined
  panel.value?.close()
  emit('close')
}
function dismiss() {
  if (props.busy || closing.value) return
  if (!panel.value?.open || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    finishDismiss()
    return
  }
  closing.value = true
  closeTimer = setTimeout(finishDismiss, 180)
}
function onAnimationEnd(event: AnimationEvent) {
  if (event.animationName === 'qc-drawer-out' && !event.pseudoElement) finishDismiss()
}
onBeforeUnmount(() => {
  if (closeTimer !== undefined) clearTimeout(closeTimer)
  panel.value?.close()
})
</script>

<template>
  <Teleport to="body">
    <dialog ref="panel" class="qc-drawer" :class="{ 'is-closing': closing }" :aria-labelledby="titleId" @cancel.prevent="dismiss" @animationend.self="onAnimationEnd">
      <header class="qc-drawer-head">
        <h2 :id="titleId" class="qc-section-title">{{ title }}</h2>
        <Button variant="ghost" size="icon" class="qc-drawer-close" :aria-label="t('关闭')" :disabled="busy || closing" @click="dismiss"><X :size="22" :stroke-width="2.15" aria-hidden="true" /></Button>
      </header>
      <div class="qc-drawer-body"><slot /></div>
      <footer v-if="$slots.footer" class="qc-drawer-foot"><slot name="footer" :dismiss="dismiss" :closing="closing" /></footer>
    </dialog>
  </Teleport>
</template>
