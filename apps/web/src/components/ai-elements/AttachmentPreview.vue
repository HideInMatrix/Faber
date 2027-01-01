<script setup lang="ts">
import { computed } from 'vue'
import { DialogRoot, DialogPortal, DialogOverlay, DialogContent, DialogTitle, DialogClose, DialogTrigger } from 'reka-ui'
import { File, Play, Video, X } from '@lucide/vue'
import type { ChatAttachment } from '@micromatrix/control-plane'
import { Button } from '@/components/ui/button'
import { t } from '@/composables/useLocale'

const props = defineProps<{ file: ChatAttachment; compact?: boolean }>()
const preview = computed(() => {
  const file = props.file
  if ('data' in file) return `data:${file.mimeType};base64,${file.data}`
  if ('poster' in file && file.poster) return 'data:image/jpeg;base64,' + file.poster
  return undefined
})
</script>

<template>
  <span v-if="preview" class="relative inline-flex min-w-0" :title="file.name">
    <img v-if="compact" :src="preview" :alt="file.name"
      class="size-16 rounded-lg border border-border bg-muted object-contain" />
    <DialogRoot v-else>
      <DialogTrigger as-child>
        <button type="button" class="block max-w-full cursor-zoom-in overflow-hidden rounded-lg" :aria-label="t('放大图片') + ' · ' + file.name">
          <img :src="preview" :alt="file.name" loading="lazy" decoding="async"
            class="max-h-80 max-w-full object-contain" />
        </button>
      </DialogTrigger>
      <DialogPortal>
        <DialogOverlay class="fixed inset-0 z-50 bg-black/80" />
        <DialogContent class="fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2" v-bind="{ 'aria-describedby': undefined }">
          <DialogTitle class="sr-only">{{ file.name }}</DialogTitle>
          <img :src="preview" :alt="file.name" class="max-h-[90dvh] max-w-[94vw] object-contain" />
          <DialogClose as-child>
            <Button variant="secondary" size="icon" class="absolute right-1 top-1 rounded-full" :aria-label="t('关闭')"><X /></Button>
          </DialogClose>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
    <span v-if="'kind' in file && file.kind === 'video'" class="pointer-events-none absolute inset-0 grid place-items-center">
      <Play class="size-6 rounded-full bg-black/65 fill-white p-1.5 text-white" />
    </span>
  </span>
  <span v-else class="inline-flex min-w-0 items-center gap-1.5">
    <Video v-if="'kind' in file && file.kind === 'video'" :size="15" class="shrink-0" />
    <File v-else :size="15" class="shrink-0" />
    <span class="max-w-44 truncate" :title="file.name">{{ file.name }}</span>
  </span>
</template>
