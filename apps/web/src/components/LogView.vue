<script setup lang="ts">
import { t } from '../composables/useLocale'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { desktopApi, onDesktopEvent } from '../api/desktop'
import type { LogEntryDto } from '../types'
import LogPanel from './LogPanel.vue'

type LogLevel = 'ALL' | 'INFO' | 'WARN' | 'ERROR'

const logs = ref<LogEntryDto[]>([])
const clearing = ref(false)
const levelFilter = ref<LogLevel>('ALL')
const searchQuery = ref('')
let cursor = 0
let unsubscribe: () => void
let refreshing = false
let pending = false

const levels: LogLevel[] = ['ALL', 'INFO', 'WARN', 'ERROR']

const filteredLogs = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return logs.value.filter(entry => {
    const match = /^\[(debug|info|warn|error)\] /.exec(entry.message)
    const lv = (match?.[1] ?? 'info').toUpperCase()
    if (levelFilter.value !== 'ALL' && lv !== levelFilter.value) return false
    if (q && !entry.message.toLowerCase().includes(q)) return false
    return true
  })
})

async function refreshLogs(surfaceError = false) {
  if (clearing.value || refreshing) { pending = true; return }
  refreshing = true
  const after = cursor
  try {
    const response = await desktopApi.logs(cursor)
    if (clearing.value || cursor !== after) return
    cursor = response.cursor
    logs.value.push(...response.entries)
    if (logs.value.length > 600) logs.value.splice(0, logs.value.length - 600)
  } catch (error) {
    if (surfaceError) toast.error(error instanceof Error ? error.message : String(error), { id: 'logs-refresh' })
  } finally {
    refreshing = false
    if (pending) { pending = false; void refreshLogs() }
  }
}

async function clearLogs() {
  if (clearing.value) return
  clearing.value = true
  try {
    cursor = await desktopApi.clearLogs()
    logs.value = []
    toast.success(t("运行日志已清除。"))
  } catch (error) {
    toast.error(error instanceof Error ? error.message : String(error))
  } finally {
    clearing.value = false
    void refreshLogs()
  }
}

onMounted(() => {
  unsubscribe = onDesktopEvent('logs', () => void refreshLogs())
  void refreshLogs(true)
})
onBeforeUnmount(() => unsubscribe?.())
</script>

<template>
  <section class="mx-auto max-w-[920px] space-y-4 px-4 pb-10 pt-6 sm:px-8">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="inline-flex items-center rounded-[9px] border border-border bg-secondary p-0.5" role="group" :aria-label="t('日志级别筛选')">
        <button
          v-for="lv in levels"
          :key="lv"
          type="button"
          class="cursor-pointer rounded-[7px] border-0 px-2.5 py-1 text-[12.5px] leading-[1.25] font-medium transition-colors"
          :class="levelFilter === lv
            ? 'bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.07)]'
            : 'bg-transparent text-muted-foreground hover:text-foreground'"
          @click="levelFilter = lv"
        >{{ lv === 'ALL' ? t('全部') : lv }}</button>
      </div>

      <div class="flex items-center gap-2">
        <input
          v-model="searchQuery"
          type="search"
          :placeholder="t('搜索日志')"
          :aria-label="t('搜索日志')"
          class="h-8 w-48 rounded-[10px] border border-border bg-secondary px-3 text-xs text-foreground transition-colors placeholder:text-text-muted focus:border-border-strong focus:bg-card focus:outline-none"
        />
        <Button
          size="sm"
          variant="secondary"
          :disabled="clearing || logs.length === 0"
          @click="clearLogs"
        >{{ t("清空") }}</Button>
      </div>
    </div>

    <LogPanel :logs="filteredLogs" />
  </section>
</template>
