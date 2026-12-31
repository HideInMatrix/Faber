<script setup lang="ts">
import Disclosure from '@/components/ui/workbench/Disclosure.vue'
import { FileText, Info, RefreshCw, Save, X } from '@lucide/vue'
import { t } from '../../composables/useLocale'
import { onMounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { desktopApi } from '../../api/desktop'

const emit = defineEmits<{ changed: [] }>()
const skills = ref<Array<{ id: string; description: string }>>([])
const editor = ref<Awaited<ReturnType<typeof desktopApi.readPiSkill>> | null>(null)
const busy = ref(false)

async function action(work: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  try { await work() } catch (error) { toast.error(error instanceof Error ? error.message : String(error)) }
  finally { busy.value = false }
}
async function refresh() { await action(async () => { skills.value = await desktopApi.piSkillDocuments() }) }
async function edit(id: string) { await action(async () => { editor.value = await desktopApi.readPiSkill(id) }) }
async function save() {
  await action(async () => {
    if (!editor.value) return
    await desktopApi.editPiSkill(editor.value.id, editor.value.document, editor.value.revision)
    editor.value = await desktopApi.readPiSkill(editor.value.id)
    skills.value = await desktopApi.piSkillDocuments()
    toast.success(t("Skill 已保存。")); emit('changed')
  })
}
onMounted(() => { void refresh() })
</script>

<template>
  <Card as="section" class="p-5">
    <div class="flex items-center justify-between gap-3">
      <h3 class="m-0 font-serif text-[16px] font-medium text-foreground">{{ t("Skill 文档") }}</h3>
      <Button size="sm" variant="subtle" :disabled="busy" @click="refresh" :aria-label="t('刷新文档')">
        <RefreshCw :size="13" aria-hidden="true" />{{ t('刷新') }}
      </Button>
    </div>

    <div v-if="skills.length" class="mt-3 divide-y divide-border rounded-xl border border-border">
      <div v-for="skill in skills" :key="skill.id" class="flex items-center justify-between gap-3 px-4 py-2.5">
        <span class="min-w-0 truncate text-xs font-medium text-foreground" :title="skill.description">{{ skill.id }}</span>
        <Button size="sm" variant="secondary" class="h-7 px-2.5 text-xs" :disabled="busy" @click="edit(skill.id)" :aria-label="t('打开文档')">
          <FileText :size="13" aria-hidden="true" />{{ t('打开') }}
        </Button>
      </div>
    </div>

    <div v-if="editor" class="mt-4 space-y-3 border-t border-border pt-4">
      <h4 class="flex items-center gap-2 text-sm font-medium text-foreground">
        <FileText class="shrink-0" :size="15" aria-hidden="true" />
        <span class="truncate font-mono">{{ editor.id }} / SKILL.md</span>
      </h4>
      <p class="flex items-center gap-2 text-xs text-muted-foreground">
        <Info class="shrink-0" :size="14" aria-hidden="true" />
        {{ t("保存会修改原文件，请保留 frontmatter 和 name。") }}
      </p>
      <textarea v-model="editor.document" :disabled="busy" class="h-72 w-full rounded-xl border border-border bg-secondary p-3 font-mono text-xs text-foreground transition-colors focus:border-border-strong focus:bg-card focus:outline-none disabled:cursor-not-allowed disabled:opacity-55" :aria-label="t('完整 Skill 文档')" />
      <Disclosure v-if="editor.files.length" class="text-xs text-muted-foreground">
        <template #title>{{ t("支持文件 ·") }} {{ editor.files.length }}</template>
        <div class="mt-2 space-y-1"><div v-for="file in editor.files" :key="file.path" class="break-all font-mono">{{ file.path }} · {{ file.size }} bytes</div></div>
      </Disclosure>
      <div class="flex items-center justify-end gap-2">
        <Button size="sm" variant="subtle" :disabled="busy" @click="editor = null" :aria-label="t('关闭文档')"><X :size="13" aria-hidden="true" />{{ t('关闭') }}</Button>
        <Button size="sm" :disabled="busy" @click="save" :aria-label="t('保存文档')"><Save :size="13" aria-hidden="true" />{{ t('保存') }}</Button>
      </div>
    </div>
  </Card>
</template>
