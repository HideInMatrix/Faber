<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { isTauri } from '@tauri-apps/api/core'
import { useRouter } from 'vue-router'
import type { ChatBuiltinRequest } from '@micromatrix/control-plane'
import { chatApi, desktopApi } from '@/api/desktop'
import { updateInstallationLocked } from '@/composables/useAppUpdater'
import { t } from '@/composables/useLocale'
import { extensionStoreUrl, type SetupStep } from '@/lib/builtin-setup'
import { Button } from '@/components/ui/button'
import Confirmation from '../ai-elements/Confirmation.vue'

const props = defineProps<{ step: SetupStep; prompt: string; recovery: boolean; request: ChatBuiltinRequest | undefined }>()
const emit = defineEmits<{ check: [send: boolean, withoutRecording?: boolean]; cancel: []; changed: [] }>()
const router = useRouter()
const working = ref(false)
const busy = computed(() => working.value || props.step.kind === 'checking')
const failure = ref('')
const titles = {
  shell: '启用 Shell 工具',
  checking: '正在检测电脑控制…', failed: '电脑控制检测失败', unavailable: '电脑控制不可用',
  enable: '启用电脑控制工具', locked: '请先停止 Runtime 再修改插件设置', scope: '当前仅允许操作浏览器',
  extension: '未连接 Faber 浏览器扩展', paused: '浏览器扩展已暂停', configure: '连接浏览器扩展',
  permissions: '请检查 macOS 权限', ready: '电脑控制已就绪',
}
const title = computed(() => {
  if (props.request?.target === 'shell') {
    if (props.step.kind === 'checking') return t('正在检测 Shell 工具…')
    if (props.step.kind === 'failed') return t('Shell 工具检测失败')
    if (props.step.kind === 'ready') return t('Shell 工具已就绪')
  }
  return t(titles[props.step.kind])
})
const modeLabels = { 'browser-only': '仅浏览器', 'read-only': '只读', full: '完全控制' }
const modeDescriptions = { 'browser-only': '仅读写已连接浏览器网页', 'read-only': '仅观察屏幕与窗口元素', full: '可点击、输入与操作桌面窗口' }

function recheck() {
  if (busy.value) return
  failure.value = ''
  emit('check', false)
}
async function run(action: () => Promise<unknown>) {
  if (busy.value || updateInstallationLocked.value) return
  working.value = true
  failure.value = ''
  try {
    await action()
    emit('changed')
    emit('check', false)
  } catch (e) {
    failure.value = e instanceof Error ? e.message : t('操作失败，请重试。')
  } finally { working.value = false }
}

function apply() {
  const step = props.step
  if (step.kind === 'shell') {
    void run(async () => {
      const status = await chatApi.pluginStatus()
      if (!status.shellEnabled && !status.runtimeRunning) await desktopApi.setBodyPluginEnabled('shell', true)
    })
  } else if (step.kind === 'enable' || step.kind === 'configure') {
    void run(async () => {
      // A settings page may have changed the scope or origin list meanwhile.
      const latest = await desktopApi.computerUseStatus()
      if (latest.running) return
      if (step.kind === 'enable' && !latest.enabled) await desktopApi.setComputerUseEnabled(true, step.mode)
      if (step.kind === 'configure' && latest.enabled && !latest.browser) {
        await desktopApi.configureComputerUseBrowser({ mode: 'extension', channel: step.channel })
      }
    })
  } else if (step.kind === 'extension' && !step.locked) {
    void run(() => desktopApi.prepareComputerUseBrowserExtension(step.channel))
  } else if (step.kind === 'permissions') {
    void run(() => desktopApi.openComputerUseSettings())
  }
}
function install(event: MouseEvent) {
  if (isTauri()) {
    event.preventDefault()
    void desktopApi.openAuthorizationUrl(extensionStoreUrl).catch(() => { failure.value = t('无法打开 Chrome 应用商店。') })
  }
  apply()
}
onMounted(() => {
  window.addEventListener('focus', recheck)
  recheck()
})
onBeforeUnmount(() => window.removeEventListener('focus', recheck))
</script>

<template>
  <Confirmation inline :summary="title" :busy="busy" :failure="failure">
    <p v-if="request" class="mb-2 text-foreground">{{ t('AI 请求使用 {name}', { name: request.target === 'shell' ? 'Shell' : request.target === 'browser' ? t('浏览器') : t('电脑控制') }) }} · {{ request.reason }}</p>
    <p v-else class="mb-2 line-clamp-2">{{ prompt }}</p>
    <p v-if="step.kind === 'shell'">{{ t('按权限策略在本机执行受控 Shell 命令') }}</p>
    <p v-if="step.kind === 'shell' || step.kind === 'enable'">{{ t('启用会更改全局插件设置，具体操作仍按权限策略执行。') }}</p>
    <template v-if="step.kind === 'enable'">{{ t(modeDescriptions[step.mode]) }}</template>
    <template v-else-if="step.kind === 'extension'">
      {{ t('请在 {browser} 安装 Faber 扩展。已安装？请打开浏览器并确认扩展已启用。', { browser: step.channel === 'chrome' ? 'Chrome' : 'Edge' }) }}
      <p v-if="step.locked">{{ t('请先停止 Runtime 再修改插件设置') }}</p>
    </template>
    <template v-else-if="step.kind === 'paused'">{{ t('请在浏览器中恢复 Faber 扩展后重新检测。') }}</template>
    <template v-else-if="step.kind === 'configure'">{{ t('允许连接 Chrome。若需限制网站，请先在插件设置中配置。') }}</template>
    <template v-else-if="step.kind === 'permissions'">
      {{ t('请在「系统设置 → 隐私与安全性」中为 Faber 开启以下权限。') }}
      <p v-if="step.accessibility">{{ t('辅助功能') }}</p>
      <p v-if="step.recording">{{ t('屏幕录制') }}</p>
    </template>
    <template v-else-if="step.kind === 'scope'">{{ t('请在插件设置中选择允许桌面操作的模式。') }}</template>
    <template v-else-if="step.kind === 'unavailable'">{{ t('请在插件设置中检查电脑控制是否可用。') }}</template>
    <template #actions>
      <Button v-if="step.kind === 'ready' && recovery" size="sm" @click="emit('cancel')">{{ t('返回对话') }}</Button>
      <Button v-else-if="step.kind === 'ready'" size="sm" :disabled="busy" @click="emit('check', true)">{{ t(request ? '继续之前的任务' : '发送') }}</Button>
      <template v-else-if="!updateInstallationLocked && !busy">
        <Button v-if="step.kind === 'shell'" size="sm" @click="apply">{{ t('启用 Shell 工具') }}</Button>
        <Button v-else-if="step.kind === 'enable'" size="sm" @click="apply">{{ t('启用') }} · {{ t(modeLabels[step.mode]) }}</Button>
        <template v-else-if="step.kind === 'extension'">
          <Button size="sm" as-child>
            <a :href="extensionStoreUrl" target="_blank" rel="noopener noreferrer" @click="install">{{ t('去商店安装') }}</a>
          </Button>
          <Button v-if="!step.locked" size="sm" variant="secondary" @click="apply">{{ t('已安装，连接扩展') }}</Button>
        </template>
        <Button v-else-if="step.kind === 'configure'" size="sm" @click="apply">{{ t('连接浏览器扩展') }}</Button>
        <template v-else-if="step.kind === 'permissions'">
          <Button v-if="isTauri()" size="sm" @click="apply">{{ t('打开系统权限设置') }}</Button>
          <Button v-if="!step.accessibility && !recovery" variant="secondary" size="sm" @click="emit('check', true, true)">{{ t('暂不录屏，发送消息') }}</Button>
        </template>
      </template>
      <Button v-if="step.kind !== 'ready'" size="sm" variant="secondary" :disabled="busy" @click="recheck">{{ t('重新检测') }}</Button>
      <Button v-if="!busy && step.kind !== 'ready'" size="sm" variant="ghost" @click="router.push({ name: 'plugins' })">{{ t('插件设置') }}</Button>
      <Button v-if="!recovery || step.kind !== 'ready'" size="sm" variant="ghost" :disabled="working" @click="emit('cancel')">{{ t(request && (step.kind === 'shell' || step.kind === 'enable') ? '暂不开启' : '取消') }}</Button>
    </template>
  </Confirmation>
</template>
