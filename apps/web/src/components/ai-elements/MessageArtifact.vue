<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { Copy, Download } from '@lucide/vue'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { toast } from 'vue-sonner'
import { CodeBlock, CodeBlockContent, CodeBlockLine } from '@/components/ui/code-block'
import { Button } from '@/components/ui/button'
import { t } from '@/composables/useLocale'
import { downloadName, parseChart, staticPreview } from '@/lib/message-artifact'

const MessageChart = defineAsyncComponent(() => import('./MessageChart.vue'))
const props = defineProps<{ source: string; info: string }>()
const language = computed(() => props.info.split(/\s/)[0]!.toLowerCase())
const filename = computed(() => downloadName(props.info))
const html = computed(() => language.value === 'html' && props.source.length <= 512_000)
const chart = computed(() => language.value === 'chart' && parseChart(props.source))
const preview = ref(false)
watch(() => [props.info, props.source], () => { preview.value = !!chart.value }, { immediate: true })
const documentText = computed(() => html.value && preview.value ? staticPreview(props.source) : '')
const diff = computed(() => {
  if (!['diff', 'patch'].includes(language.value)) return
  const lines = props.source.split('\n')
  if (lines.length > 2000) return
  return lines.map(text => {
    const variant = /^\+(?!\+\+ )/.test(text) ? 'added' : /^-(?!-- )/.test(text) ? 'removed' : 'default'
    return { text, variant } as const
  })
})
async function copy() {
  try { await navigator.clipboard.writeText(props.source); toast.success(t('已复制')) }
  catch { toast.error(t('复制失败，请手动复制。')) }
}
async function download() {
  if (isTauri()) {
    try {
      const saved = await invoke<boolean>('save_chat_artifact', { name: filename.value, content: props.source })
      if (saved) toast.success(t('文件已保存'))
    } catch { toast.error(t('文件保存失败')) }
    return
  }
  const url = URL.createObjectURL(new Blob([props.source], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename.value
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
</script>

<template>
  <CodeBlock class="my-2" size="sm">
    <div class="flex min-w-0 items-center gap-1 bg-muted/50 px-2 py-1 text-xs text-muted-foreground">
      <span class="mr-auto truncate font-mono">{{ language === 'file' ? filename : language }}</span>
      <Button v-if="html || chart" variant="ghost" size="sm" :aria-pressed="preview" @click="preview = !preview">
        {{ preview ? t('源码') : t('预览') }}
      </Button>
      <Button size="icon" variant="ghost" class="size-7" :aria-label="t('复制代码')" :title="t('复制代码')" @click="copy"><Copy /></Button>
      <Button size="icon" variant="ghost" class="size-7" :aria-label="t('下载文件')" :title="filename" @click="download"><Download /></Button>
    </div>
    <iframe v-if="documentText" sandbox="" referrerpolicy="no-referrer" :srcdoc="documentText"
      :title="t('静态 HTML 预览')" class="h-80 w-full bg-white" />
    <MessageChart v-else-if="preview && chart" :chart="chart" />
    <CodeBlockContent v-else class="max-h-[60vh]">
      <template v-if="diff">
        <CodeBlockLine v-for="(line, i) in diff" :key="i" :variant="line.variant"
          class="after:hidden data-[variant=added]:bg-green-500/15">{{ line.text }}</CodeBlockLine>
      </template>
      <template v-else>{{ source }}</template>
    </CodeBlockContent>
  </CodeBlock>
</template>
