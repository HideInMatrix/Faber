<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { DialogRoot, DialogPortal, DialogOverlay, DialogContent, DialogTitle, DialogClose, DialogTrigger } from 'reka-ui'
import { Image, Music, Video, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { t } from '@/composables/useLocale'
import type { MessageMedia } from '@/lib/message-media'

const props = defineProps<{ media: MessageMedia }>()
const loaded = ref(false)
const failed = ref(false)
const label = computed(() => props.media.name || t({ image: '图片', audio: '音频', video: '视频' }[props.media.kind]))
watch(() => props.media.src, () => { loaded.value = failed.value = false })
</script>

<template>
  <span class="my-2 block min-w-0 max-w-full">
    <Button v-if="media.host && !loaded" variant="outline" class="h-auto max-w-full flex-wrap justify-start py-2 text-xs"
      @click="loaded = true">
      <component :is="{ image: Image, audio: Music, video: Video }[media.kind]" />
      <span class="truncate">{{ t('加载媒体') }} · {{ label }}</span>
      <bdi class="whitespace-normal break-all text-muted-foreground">{{ media.host }}</bdi>
    </Button>
    <span v-else-if="failed" role="status" class="text-xs text-muted-foreground">{{ t('媒体加载失败') }} · {{ label }}</span>
    <DialogRoot v-else-if="media.kind === 'image'">
      <DialogTrigger as-child>
        <button type="button" class="block max-w-full cursor-zoom-in overflow-hidden rounded-lg" :aria-label="t('放大图片') + ' · ' + label">
          <img :src="media.src" :alt="label" loading="lazy" decoding="async" referrerpolicy="no-referrer" crossorigin="anonymous"
            class="max-h-80 max-w-full object-contain" @error="failed = true" />
        </button>
      </DialogTrigger>
      <DialogPortal>
        <DialogOverlay class="fixed inset-0 z-50 bg-black/80" />
        <DialogContent class="fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2" v-bind="{ 'aria-describedby': undefined }">
          <DialogTitle class="sr-only">{{ label }}</DialogTitle>
          <img :src="media.src" :alt="label" referrerpolicy="no-referrer" crossorigin="anonymous" class="max-h-[90dvh] max-w-[94vw] object-contain" />
          <DialogClose as-child>
            <Button variant="secondary" size="icon" class="absolute right-1 top-1 rounded-full" :aria-label="t('关闭')"><X /></Button>
          </DialogClose>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
    <component :is="media.kind" v-else :key="media.src" controls playsinline preload="metadata" crossorigin="anonymous"
      :src="media.src" :aria-label="label" class="max-h-[60vh] w-full max-w-full rounded-lg" @error="failed = true" />
  </span>
</template>
