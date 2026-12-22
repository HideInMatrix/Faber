<script setup lang="ts">
import Disclosure from '@/components/ui/workbench/Disclosure.vue'
import { t } from '../composables/useLocale'

import { onMounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import { Box, RefreshCw } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { desktopApi } from '../api/desktop'
import type { BodyPluginDto } from '../types'
import PiExtensionManager from './services/PiExtensionManager.vue'
import ComputerUseSettings from './services/ComputerUseSettings.vue'
import ListSection from './ui/workbench/ListSection.vue'

const plugins = ref<BodyPluginDto[]>([])
const tools = ref<string[]>([])
const busy = ref(false)
const refreshFailed = ref(false)
const togglingId = ref('')
const runtimeRunning = ref(false)
const computerUse = ref<InstanceType<typeof ComputerUseSettings> | null>(null)
const extensions = ref<InstanceType<typeof PiExtensionManager> | null>(null)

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

onMounted(refresh)
</script>

<template>
  <section class="w-full min-w-0">
    <Teleport to="#page-actions">
      <Button size="sm" variant="outline" :disabled="busy" @click="refreshAll"><RefreshCw :size="15" aria-hidden="true" />{{ t('刷新') }}</Button>
    </Teleport>
    <ListSection :title="t('内置工具')" :message="refreshFailed ? t('读取插件失败，请刷新重试。') : !plugins.length ? t(busy ? '加载中' : '没有已注册插件') : undefined">
      <template #action><span v-if="runtimeRunning" class="text-xs text-muted-foreground">{{ t('运行中 · 内置工具已锁定') }}</span></template>
      <tr v-for="plugin in plugins" :key="plugin.id">
        <td><div class="qc-identity"><div class="qc-tile"><Box :size="16" aria-hidden="true" /></div><strong class="font-semibold">{{ plugin.name }}</strong></div></td>
        <td><span class="qc-badge" :data-tone="plugin.enabled && !plugin.required ? 'success' : undefined">{{ t(plugin.required ? '必需' : plugin.enabled ? '已启用' : '已停用') }}</span></td>
        <td><div class="flex justify-end"><Switch :model-value="plugin.enabled" :disabled="runtimeRunning || plugin.required || Boolean(togglingId)" :aria-label="t(plugin.enabled ? '停用 {name}' : '启用 {name}', { name: plugin.name })" @update:model-value="value => togglePlugin(plugin, value)" /></div></td>
      </tr>
      <template #extraRows>
        <ComputerUseSettings ref="computerUse" :locked="runtimeRunning" @changed="refresh" />
      </template>
    </ListSection>
    <PiExtensionManager ref="extensions" @changed="refresh" />

    <Disclosure class="border-y border-border mt-6 text-sm">
      <template #title>{{ t("工具目录 ·") }} {{ tools.length }}</template>
      <ul class="flex flex-wrap gap-2">
        <li v-for="name in tools" :key="name" class="rounded-md bg-secondary px-2 py-1 font-mono text-xs">{{ name }}</li>
      </ul>
    </Disclosure>
  </section>
</template>
