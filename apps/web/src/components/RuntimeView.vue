<script setup lang="ts">
import { t } from '../composables/useLocale'

import RuntimeEditor from './services/RuntimeEditor.vue'
import { useRuntimeManager } from '../composables/useRuntimeManager'
import { computed } from 'vue'
import { Play, RefreshCw, Save, Square } from '@lucide/vue'
import { Button } from '@/components/ui/button'

const manager = useRuntimeManager()
const runtimeTone = computed(() => {
  if (manager.ready.value && manager.runtime.value?.exit_reason && !manager.running.value) return 'danger'
  if (manager.lifecycleAction.value || manager.runtime.value?.network_warning && manager.running.value) return 'warning'
  return manager.running.value ? 'success' : undefined
})
const runtimeLabel = computed(() => {
  if (!manager.ready.value) return t('加载中')
  if (manager.lifecycleAction.value === 'stop') return t('停止中…')
  if (manager.lifecycleAction.value === 'start') return t('启动中…')
  if (manager.running.value) return t(manager.runtime.value?.network_warning ? '运行中 · 公网异常' : '运行中')
  return t(manager.runtime.value?.exit_reason ? '异常' : '已停止')
})
</script>

<template>
  <section class="w-full min-w-0">
    <Teleport to="#page-actions">
      <span class="qc-badge" :data-tone="runtimeTone" role="status">{{ runtimeLabel }}</span>
      <div v-if="manager.ready.value" class="flex items-center gap-2">
        <Button size="sm" variant="outline" :disabled="manager.busy.value || manager.lifecycleBusy.value || manager.locked.value" @click="manager.saveRuntime" :aria-label="t('保存设置')"><Save :size="15" aria-hidden="true" />{{ t('保存') }}</Button>
        <Button size="sm" :variant="manager.running.value || manager.lifecycleAction.value === 'start' ? 'destructiveOutline' : 'default'" :disabled="manager.busy.value || manager.lifecycleAction.value === 'stop'" @click="manager.toggleRunning">
          <Square v-if="manager.running.value || manager.lifecycleAction.value === 'start'" :size="16" aria-hidden="true" /><Play v-else :size="16" aria-hidden="true" />
          {{ manager.lifecycleAction.value === 'stop' ? t('停止') : manager.lifecycleAction.value === 'start' ? t('取消') : manager.running.value ? t('停止') : t('启动') }}
        </Button>
      </div>
    </Teleport>
    <p v-if="manager.runtime.value?.exit_reason" role="alert" class="mb-4 rounded-lg bg-destructive/10 p-3 whitespace-pre-wrap text-sm leading-6 text-destructive [overflow-wrap:anywhere]">{{ manager.runtime.value.exit_reason }}</p>
    <p v-if="manager.runtime.value?.network_warning" role="status" class="mb-4 whitespace-pre-wrap text-xs text-muted-foreground">{{ manager.runtime.value.network_warning }}</p>

    <div v-if="!manager.ready.value" class="flex min-h-72 flex-col items-center justify-center gap-3 rounded-lg bg-card p-6 text-sm text-muted-foreground">
      <template v-if="manager.initializationError.value">
        <p role="alert" class="max-w-xl whitespace-pre-wrap text-center text-destructive">{{ manager.initializationError.value }}</p>
        <p>{{ t("Runtime 与 Tunnel 尚未启动。") }}</p>
        <Button variant="outline" size="sm" @click="manager.initialize" :aria-label="t('重新加载配置')"><RefreshCw :size="15" aria-hidden="true" />{{ t('重载') }}</Button>
      </template>
      <span v-else>{{ manager.initializing.value ? t("正在加载配置（不会启动 Runtime）…") : t("等待本地控制服务…") }}</span>
    </div>

    <RuntimeEditor
      v-if="manager.ready.value"
      v-model:draft="manager.draft.value"
      :locked="manager.locked.value"
      :hot-locked="manager.hotLocked.value"
      :running="manager.running.value"
      :saved-workspace="manager.runtime.value?.workspace ?? ''"
      :copied-url="manager.copiedUrl.value"
      :runtime-url="manager.runtimeUrl.value"
      :network-providers="manager.networkProviders.value"
      :project-memory-enabled="manager.runtime.value?.project_memory_enabled ?? true"
      :project-memory-editable="manager.projectMemoryEditable.value"
      @choose-workspace="manager.chooseWorkspace"
      @apply-workspace="manager.applyWorkspace()"
      @set-permission-mode="manager.setPermissionMode"
      @copy-url="manager.copyUrl"
      @set-project-memory="manager.setProjectMemory"
    />
  </section>
</template>
