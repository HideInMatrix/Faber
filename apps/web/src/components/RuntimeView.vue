<script setup lang="ts">
import { t } from '../composables/useLocale'
import RuntimeEditor from './services/RuntimeEditor.vue'
import { useRuntimeManager } from '../composables/useRuntimeManager'
import { computed } from 'vue'
import { LoaderCircle, RefreshCw } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'

const manager = useRuntimeManager()
const runtimeTone = computed(() => {
  if (manager.ready.value && manager.runtime.value?.exit_reason && !manager.running.value) return 'danger'
  if (manager.lifecycleAction.value || (manager.runtime.value?.network_warning && manager.running.value)) return 'warning'
  return manager.running.value ? 'success' : undefined
})
const runtimeLabel = computed(() => {
  if (!manager.ready.value) return t('加载中')
  if (manager.lifecycleAction.value === 'stop') return t('停止中')
  if (manager.lifecycleAction.value === 'start') return t('启动中')
  if (manager.running.value) return t(manager.runtime.value?.network_warning ? '运行中 · 公网异常' : '运行中')
  return t(manager.runtime.value?.exit_reason ? '异常' : '已停止')
})
</script>

<template>
  <section class="mx-auto max-w-[920px] space-y-6 px-4 pb-10 pt-6 sm:px-8">
    <Teleport to="#page-actions">
      <div v-if="manager.ready.value" class="flex items-center gap-1.5">
        <Button
          size="sm"
          variant="secondary"
          :disabled="manager.busy.value || manager.lifecycleBusy.value || manager.locked.value"
          :aria-label="t('保存设置')"
          @click="manager.saveRuntime"
        >{{ t('保存') }}</Button>
        <Button
          size="sm"
          :variant="manager.running.value || manager.lifecycleAction.value === 'start' ? 'destructive' : 'default'"
          :disabled="manager.busy.value || manager.lifecycleAction.value === 'stop'"
          @click="manager.toggleRunning"
        >
          {{ manager.lifecycleAction.value === 'stop' ? t('停止') : manager.lifecycleAction.value === 'start' ? t('取消') : manager.running.value ? t('停止') : t('启动') }}
        </Button>
      </div>
    </Teleport>

    <p v-if="manager.runtime.value?.exit_reason" role="alert" class="rounded-xl bg-danger-bg px-4 py-3 whitespace-pre-wrap text-sm leading-6 text-danger [overflow-wrap:anywhere]">{{ manager.runtime.value.exit_reason }}</p>
    <p v-if="manager.runtime.value?.network_warning" role="status" class="rounded-xl bg-warning-bg px-4 py-2.5 whitespace-pre-wrap text-xs text-warning">{{ manager.runtime.value.network_warning }}</p>

    <Card v-if="!manager.ready.value" class="flex min-h-72 flex-col items-center justify-center gap-3 p-6 text-sm text-muted-foreground">
      <template v-if="manager.initializationError.value">
        <p role="alert" class="max-w-xl whitespace-pre-wrap text-center text-danger">{{ manager.initializationError.value }}</p>
        <p>{{ t("Runtime 与 Tunnel 尚未启动。") }}</p>
        <Button variant="secondary" size="sm" @click="manager.initialize" :aria-label="t('重新加载配置')"><RefreshCw :size="14" aria-hidden="true" />{{ t('重载') }}</Button>
      </template>
      <span v-else class="inline-flex items-center gap-1.5">
        <LoaderCircle :size="14" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
        {{ manager.initializing.value ? t("正在加载配置（不会启动 Runtime）") : t("等待本地控制服务") }}
      </span>
    </Card>

    <RuntimeEditor
      v-if="manager.ready.value"
      v-model:draft="manager.draft.value"
      :locked="manager.locked.value"
      :hot-locked="manager.hotLocked.value"
      :running="manager.running.value"
      :status-label="runtimeLabel"
      :status-tone="runtimeTone"
      :status-loading="!manager.ready.value || Boolean(manager.lifecycleAction.value)"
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
