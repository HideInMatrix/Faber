<script setup lang="ts">
import Disclosure from '@/components/ui/workbench/Disclosure.vue'
import { t } from '../composables/useLocale'
import { onMounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import { RefreshCw } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { desktopApi } from '../api/desktop'
import { useRuntimeManager } from '../composables/useRuntimeManager'
import type { BodyPluginDto } from '../types'
import PiExtensionManager from './services/PiExtensionManager.vue'
import ComputerUseSettings from './services/ComputerUseSettings.vue'

const plugins = ref<BodyPluginDto[]>([])
const tools = ref<string[]>([])
const busy = ref(false)
const refreshFailed = ref(false)
const togglingId = ref('')
const runtimeRunning = ref(false)
const computerUse = ref<InstanceType<typeof ComputerUseSettings> | null>(null)
const extensions = ref<InstanceType<typeof PiExtensionManager> | null>(null)
const runtimeManager = useRuntimeManager()

async function refreshAll() {
  // Refresh in place on user request; never remount cards or discard editors.
  await Promise.all([refresh(), computerUse.value?.refresh(), extensions.value?.refresh()])
}

async function refresh() {
  busy.value = true
  try {
    const [bodyPlugins, capabilityCatalog, runtime] = await Promise.all([
      desktopApi.listBodyPlugins(),
      desktopApi.capabilityCatalog(),
      desktopApi.runtime(),
    ])
    refreshFailed.value = false
    plugins.value = bodyPlugins
    tools.value = capabilityCatalog.tools
    runtimeRunning.value = runtime.running
  } catch (reason) {
    refreshFailed.value = true
    toast.error(reason instanceof Error ? reason.message : String(reason), { id: 'plugins-refresh' })
  } finally {
    busy.value = false
  }
}

async function stopRuntimeForEdit() {
  if (!runtimeManager.running.value || runtimeManager.lifecycleBusy.value) return
  await runtimeManager.toggleRunning()
  await refreshAll()
}

async function togglePlugin(plugin: BodyPluginDto, enabled: boolean) {
  if (plugin.required || togglingId.value || runtimeRunning.value) return
  togglingId.value = plugin.id
  try {
    await desktopApi.setBodyPluginEnabled(plugin.id, enabled)
    await refresh()
    toast.success(t("{value0} 已{value1}。", { value0: plugin.name, value1: t(enabled ? '启用' : '停用') }))
  } catch (reason) {
    toast.error(reason instanceof Error ? reason.message : String(reason))
  } finally {
    togglingId.value = ''
  }
}

const pluginDescriptions: Readonly<Record<string, string>> = {
  workspace: '读写与检索当前工作目录内的代码和文档',
  shell: '按权限策略在本机执行受控 Shell 命令',
}

onMounted(refresh)
</script>

<template>
  <section class="mx-auto max-w-[920px] space-y-6 px-4 pb-10 pt-6 sm:px-8">
    <Teleport to="#page-actions">
      <Button size="sm" variant="subtle" :disabled="busy" @click="refreshAll">
        <RefreshCw :size="13" :class="{ 'animate-spin': busy }" aria-hidden="true" />
        {{ t('刷新') }}
      </Button>
    </Teleport>

    <!-- Built-in Tools Card -->
    <Card as="section" class="overflow-hidden">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border px-6 py-4">
        <h2 class="m-0 font-serif text-[17px] leading-[1.4] font-medium text-foreground">{{ t('内置工具') }}</h2>
        <div v-if="runtimeRunning" class="flex items-center gap-2">
          <span class="text-xs text-text-muted">{{ t('运行中 · 内置工具已锁定') }}</span>
          <Button
            variant="subtle"
            size="sm"
            class="h-7 px-2.5 text-[11px]"
            :disabled="runtimeManager.lifecycleBusy.value || runtimeManager.busy.value"
            @click="stopRuntimeForEdit"
          >{{ t('停止 Runtime 修改') }}</Button>
        </div>
        <span v-else class="text-xs text-text-muted">{{ t('已解锁 · 可修改内置工具与电脑控制配置') }}</span>
      </div>

      <div class="divide-y divide-border">
        <div v-if="refreshFailed" class="px-6 py-6 text-center text-xs text-danger" role="status">
          {{ t('读取插件失败，请刷新重试。') }}
        </div>
        <div v-else-if="!plugins.length" class="px-6 py-6 text-center text-xs text-text-muted" role="status">
          {{ t(busy ? '加载中' : '没有已注册插件') }}
        </div>

        <div
          v-for="plugin in plugins"
          :key="plugin.id"
          class="flex flex-wrap items-center justify-between gap-4 px-6 py-4"
        >
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-sm font-medium text-foreground">{{ plugin.name }}</span>
              <Badge v-if="plugin.required">{{ t('必需') }}</Badge>
              <Badge v-else :variant="plugin.enabled ? 'success' : 'default'">{{ t(plugin.enabled ? '已启用' : '已停用') }}</Badge>
            </div>
            <p v-if="pluginDescriptions[plugin.id]" class="mt-0.5 text-xs text-muted-foreground">
              {{ t(pluginDescriptions[plugin.id]!) }}
            </p>
          </div>
          <Switch
            :model-value="plugin.enabled"
            :disabled="runtimeRunning || plugin.required || Boolean(togglingId)"
            :aria-label="t(plugin.enabled ? '停用 {name}' : '启用 {name}', { name: plugin.name })"
            @update:model-value="value => togglePlugin(plugin, value)"
          />
        </div>

        <ComputerUseSettings ref="computerUse" :locked="runtimeRunning" @changed="refresh" />
      </div>
    </Card>

    <PiExtensionManager ref="extensions" @changed="refresh" />

    <!-- Registered Tool Catalog -->
    <Card class="p-5">
      <Disclosure class="text-sm">
        <template #title>
          <span class="text-sm font-medium text-foreground">{{ t("已注册工具目录 ·") }} {{ tools.length }}</span>
        </template>
        <div class="mt-2 flex flex-wrap gap-1.5">
          <span v-for="name in tools" :key="name" class="rounded-lg bg-secondary px-2 py-0.5 font-mono text-xs text-muted-foreground">{{ name }}</span>
        </div>
      </Disclosure>
    </Card>
  </section>
</template>
