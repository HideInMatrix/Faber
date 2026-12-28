<script setup lang="ts">
import { Select } from '@/components/ui/select'
import Disclosure from '@/components/ui/workbench/Disclosure.vue'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Ellipsis, ExternalLink, Globe, LockKeyhole, Monitor, Power, Puzzle, RefreshCw, Save, ShieldCheck } from '@lucide/vue'
import { t } from '../../composables/useLocale'

import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { isTauri } from '@tauri-apps/api/core'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form'
import { Switch } from '@/components/ui/switch'
import { computerPermissionLabel } from '../../lib/computer-use-permissions'
import { desktopApi } from '../../api/desktop'
import { updateInstallationLocked } from '../../composables/useAppUpdater'
import type { ComputerUseStatusDto, BrowserExtensionStatusDto } from '../../types'

const props = defineProps<{ locked?: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const status = ref<ComputerUseStatusDto | null>(null)
const busy = ref(false)
const expanded = ref(false)
const loadingError = ref('')
const browserEndpoint = ref('')
const browserMode = ref<'extension' | 'attach' | 'managed'>('extension')
const extensionStatus = ref<BrowserExtensionStatusDto | null>(null)
const browserChannel = ref<'chrome' | 'msedge' | 'chromium'>('chrome')
const browserProfile = ref('default')
const browserStartUrl = ref('')
const browserOrigins = ref('')
const browserRestrictOrigins = ref(false)
const browserDirty = ref(false)
const browserError = ref('')
function loadBrowser() {
  if (browserDirty.value) return
  const browser = status.value?.browser
  browserMode.value = !browser || browser.mode === 'extension' ? 'extension' : browser.mode === 'managed' ? 'managed' : 'attach'
  browserEndpoint.value = browser && (browser.mode === 'attach' || browser.mode === undefined) ? browser.endpoint : ''
  browserOrigins.value = browser?.allowedOrigins?.join('\n') ?? ''
  browserRestrictOrigins.value = browser?.restrictOrigins ?? false
  browserChannel.value = browser?.mode === 'managed' || browser?.mode === 'extension' ? browser.channel ?? 'chrome' : 'chrome'
  browserProfile.value = browser?.mode === 'managed' ? browser.profile ?? 'default' : 'default'
  browserStartUrl.value = browser?.mode === 'managed' ? browser.startUrl ?? '' : ''
}
const granted = computed(() => status.value?.platform === 'macos'
  ? status.value.permission?.accessibility === true : status.value?.permission?.interactiveDesktop === true)
const locked = computed(() => busy.value || props.locked || status.value?.running || updateInstallationLocked.value)
const needsMacAccess = computed(() => status.value?.platform === 'macos'
  && (!granted.value || status.value.permission?.screenRecording !== true))
const connectionLabel = computed(() => !extensionStatus.value?.connected ? '未连接' : extensionStatus.value.paused ? '已暂停' : '已连接')
const permissionLabel = computed(() => t(computerPermissionLabel(status.value, loadingError.value)))

async function refresh() {
  status.value = await desktopApi.computerUseStatus()
  loadingError.value = ''
  loadBrowser()
  if (browserMode.value === 'extension') await readExtensionStatus()
}
async function check(request = false) {
  status.value = await desktopApi.checkComputerUsePermissions(request)
  loadingError.value = ''
  loadBrowser()
}
async function action(work: () => Promise<void>, browser = false) {
  if (busy.value || updateInstallationLocked.value) return
  busy.value = true
  try { await work() }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (browser) browserError.value = message
    else loadingError.value = message
    toast.error(message)
  }
  finally { busy.value = false }
}
async function toggle(enabled: boolean, mode = status.value?.mode ?? 'read-only') {
  if (locked.value) return
  await action(async () => {
    status.value = await desktopApi.setComputerUseEnabled(enabled, mode)
    emit('changed')
    window.removeEventListener('focus', recheckAfterSetup)
    if (!enabled || mode === 'browser-only') return
    await check()
    if (mode === 'full' && needsMacAccess.value) {
      expanded.value = true
      if (isTauri()) await openPermissionSetup()
    }
  })
}

// Only recheck on return from a user-initiated setup. Never prompt on startup.
function recheckAfterSetup() {
  if (status.value?.enabled && needsMacAccess.value) void action(() => check())
}
async function openPermissionSetup() {
  await desktopApi.openComputerUseSettings()
  window.addEventListener('focus', recheckAfterSetup, { once: true })
}
onBeforeUnmount(() => window.removeEventListener('focus', recheckAfterSetup))

const extensionBrowser = () => browserChannel.value === 'msedge' ? 'msedge' as const : 'chrome' as const
async function readExtensionStatus() {
  browserError.value = ''
  if (extensionStatus.value?.browser !== extensionBrowser()) extensionStatus.value = null
  extensionStatus.value = await desktopApi.computerUseBrowserExtensionStatus(extensionBrowser())
}
function changeBrowserMode() {
  browserDirty.value = true
  browserError.value = ''
  if (browserMode.value === 'extension') {
    browserChannel.value = extensionBrowser()
    void action(readExtensionStatus, true)
  }
}
const storeUrl = 'https://chromewebstore.google.com/detail/faber/ninapmjihifjbcfigcbhnddnlbakgoji?hl=zh-cn'

async function connectExtension() {
  if (locked.value || extensionStatus.value?.connected) return
  await action(async () => {
    browserError.value = ''
    extensionStatus.value = await desktopApi.prepareComputerUseBrowserExtension(extensionBrowser())
    browserDirty.value = true
  }, true)
}

function openStore(event: MouseEvent) {
  // Web follows the link directly. The desktop WebView uses the system browser.
  if (isTauri()) {
    event.preventDefault()
    void desktopApi.openAuthorizationUrl(storeUrl).catch(() => toast.error(t('无法打开 Chrome 应用商店。')))
  }
  // The store installs the extension. The signed local host still needs
  // registration for the selected browser, only on an explicit user action.
  void connectExtension()
}
async function saveBrowser(clear = false) {
  if (locked.value) return
  await action(async () => {
    browserError.value = ''
    const endpoint = browserEndpoint.value.trim()
    const restrictOrigins = browserRestrictOrigins.value
    const allowedOrigins = restrictOrigins ? [...new Set(browserOrigins.value.split(/\r?\n/).map(value => value.trim()).filter(Boolean))] : []
    if (!clear && restrictOrigins && !allowedOrigins.length) throw new Error(t("至少填写一个允许的网站"))
    if (!clear && browserMode.value === 'attach' && !endpoint) throw new Error(t("填写本地浏览器连接地址"))
    const startUrl = browserStartUrl.value.trim()
    status.value = await desktopApi.configureComputerUseBrowser(clear ? null : browserMode.value === 'extension'
      ? { mode: 'extension', channel: extensionBrowser(), restrictOrigins, allowedOrigins }
      : browserMode.value === 'managed'
      ? { mode: 'managed', channel: browserChannel.value, profile: browserProfile.value.trim(), restrictOrigins, allowedOrigins, ...(startUrl ? { startUrl } : {}) }
      : { mode: 'attach', endpoint, restrictOrigins, allowedOrigins })
    browserDirty.value = false
    loadBrowser()
    if (clear) await readExtensionStatus()
    emit('changed')
    toast.success(clear ? t("已关闭浏览器通道") : t("浏览器配置已保存"))
  }, true)
}
// Mount reads cached metadata only.
onMounted(() => { void action(refresh) })
defineExpose({ refresh: () => action(refresh) })
</script>

<template>
  <Collapsible v-model:open="expanded" as="tbody">
    <tr class="qc-tall">
      <td><div class="qc-identity">
        <div class="qc-tile"><Monitor :size="16" aria-hidden="true" /></div>
        <div class="min-w-0">
          <strong class="font-semibold">Computer Use</strong>
          <div class="text-xs text-muted-foreground">{{ status?.enabled ? status.mode === 'browser-only' ? t('仅浏览器') : permissionLabel : !status ? loadingError || t('正在读取配置…') : '' }}</div>
          <div v-if="status?.enabled && status.mode === 'read-only'" class="text-xs text-muted-foreground">{{ t('只读') }}</div>
        </div>
      </div></td>
      <td><span class="qc-badge" :data-tone="status?.enabled ? 'success' : undefined">{{ t(!status ? loadingError ? '异常' : '加载中' : status.enabled ? '已启用' : '已停用') }}</span></td>
      <td><div class="flex items-center justify-end gap-2">
        <CollapsibleTrigger as-child>
          <Button variant="ghost" size="icon" :aria-label="t('Computer Use 设置')" :title="t('Computer Use 设置')"><Ellipsis :size="16" aria-hidden="true" /></Button>
        </CollapsibleTrigger>
        <Switch :model-value="status?.enabled ?? false" :disabled="locked || !status || (!status.enabled && (!status.supported || !status.available || status.conflict))"
          :title="status?.running ? t('停止 Runtime 后可修改') : t('启用电脑控制工具')" :aria-label="t('启用内置 Computer Use')" @update:model-value="toggle" />
      </div></td>
    </tr>
    <CollapsibleContent as="tr"><td colspan="3" class="qc-detail-cell">
      <section id="computer-use-settings" class="pb-3" :aria-label="t('内置 Computer Use')">
      <p v-if="!status" class="mt-3 text-xs text-muted-foreground">{{ loadingError || t("正在读取配置…") }}</p>
      <p v-else-if="!status.supported || !status.available || status.conflict" role="alert" class="mt-3 text-xs text-destructive">{{ status.conflict ? t("computer_use ID 已被占用，请先为外部 MCP 改名。") : t("原生 helper 缺失或系统不支持，请安装完整的桌面包。") }}</p>
      <div v-else class="mt-3 space-y-3">
        <FormField :label="t('权限范围')">
          <Select :model-value="status.mode" :disabled="locked"
            :options="[
              { value: 'read-only', label: t('只读') },
              { value: 'browser-only', label: t('仅浏览器') },
              { value: 'full', label: t('完全控制') },
            ]"
            @update:model-value="mode => toggle(!!status?.enabled, mode)" />
        </FormField>
        <p v-if="status.mode === 'browser-only'" class="text-xs text-muted-foreground">
          {{ t('仅允许读写网页，请在下方配置浏览器连接。') }}
        </p>
        <template v-if="status.enabled && status.mode !== 'browser-only'">
        <div class="settings-row">
          <ShieldCheck :size="16" aria-hidden="true" />
          <strong>{{ t('系统权限') }}</strong>
          <template v-if="status.platform === 'macos'">
            <span class="qc-badge" :data-tone="granted ? 'success' : 'warning'">{{ t('辅助功能') }} · {{ t(granted ? '已授权' : '待授权') }}</span>
            <span class="qc-badge" :data-tone="status.permission?.screenRecording ? 'success' : 'warning'">{{ t('屏幕录制') }} · {{ t(status.permission?.screenRecording ? '已授权' : '待授权') }}</span>
            <Button v-if="needsMacAccess && status.allowActions" size="sm" :disabled="busy || updateInstallationLocked" @click="action(openPermissionSetup)">{{ t('授权') }}</Button>
          </template>
          <Button size="sm" variant="outline" class="ml-auto" :disabled="busy || updateInstallationLocked" @click="action(() => check(false))">
            <RefreshCw :size="14" />{{ t('重新检测') }}
          </Button>
        </div>
        </template>
        <p v-if="loadingError || status.error" role="alert" class="whitespace-pre-wrap text-xs text-destructive">{{ loadingError || status.error }}</p>
      </div>

      <Disclosure v-if="status" class="mt-3 border-t border-border pt-1">
        <template #title>
          <Globe :size="16" aria-hidden="true" />
          <strong>{{ t('浏览器连接') }}</strong>
          <span v-if="status.browser" class="qc-badge">{{ t('已配置') }}</span>
        </template>
        <div class="browser-settings space-y-3">
          <div class="fields">
            <FormField :label="t('连接方式')">
              <Select
                v-model="browserMode"
                :disabled="locked"
                @update:model-value="changeBrowserMode"
                :options="[
                  { value: 'extension', label: t('当前浏览器（扩展）') },
                  { value: 'managed', label: t('独立窗口') },
                  { value: 'attach', label: t('连接 CDP') },
                ]"
              />
            </FormField>
            <FormField v-if="browserMode !== 'attach'" :label="t('浏览器')">
              <Select
                v-model="browserChannel"
                :disabled="locked"
                @update:model-value="changeBrowserMode"
                :options="[
                  { value: 'chrome', label: 'Google Chrome' },
                  { value: 'msedge', label: 'Microsoft Edge' },
                  ...(browserMode === 'managed' ? [{ value: 'chromium' as const, label: t('Chromium（需安装）') }] : []),
                ]"
              />
            </FormField>
            <FormField v-else :label="t('CDP 地址')">
              <input id="computer-browser-endpoint" v-model="browserEndpoint" :disabled="locked" placeholder="ws://127.0.0.1:9222/…" @input="browserDirty = true" />
            </FormField>
            <template v-if="browserMode === 'managed'">
              <FormField :label="t('会话名')">
                <input v-model="browserProfile" :disabled="locked" maxlength="64" placeholder="default" @input="browserDirty = true" />
              </FormField>
              <FormField :label="t('起始地址（可选）')">
                <input v-model="browserStartUrl" :disabled="locked" placeholder="https://example.com/" @input="browserDirty = true" />
              </FormField>
            </template>
          </div>

          <template v-if="browserMode === 'extension'">
            <div class="settings-row">
              <Puzzle :size="15" aria-hidden="true" />{{ t('浏览器扩展') }}
              <span class="qc-badge" role="status" :data-tone="extensionStatus?.paused ? 'warning' : extensionStatus?.connected ? 'success' : undefined">
                {{ t(connectionLabel) }}
              </span>
              <span v-if="extensionStatus?.paused" class="text-xs text-muted-foreground">{{ t('对 AI 说“继续”') }}</span>
              <div class="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1">
                <Button as-child size="sm" class="h-auto min-h-8 max-w-full whitespace-normal py-1" :variant="extensionStatus?.connected ? 'outline' : 'default'">
                  <a :href="storeUrl" target="_blank" rel="noopener noreferrer" @click="openStore">
                    <ExternalLink :size="14" aria-hidden="true" />
                    {{ t(extensionStatus?.connected ? '在商店查看' : '从 Chrome 应用商店安装') }}
                  </a>
                </Button>
                <Button v-if="!extensionStatus?.connected" size="sm" class="h-auto min-h-8 max-w-full whitespace-normal py-1" variant="outline" :disabled="locked" @click="connectExtension">
                  {{ t('连接已安装的扩展') }}
                </Button>
                <Button size="icon" variant="ghost" :disabled="busy || updateInstallationLocked" :aria-label="t('刷新连接状态')" :title="t('刷新连接状态')" @click="action(readExtensionStatus, true)">
                  <RefreshCw :size="15" />
                </Button>
              </div>
            </div>
            <p v-if="!extensionStatus?.connected" class="text-xs text-muted-foreground">
              {{ t(status.running ? '停止 Runtime 后可配置浏览器连接。' : '请在所选浏览器中安装 Faber，然后刷新连接状态。') }}
            </p>
            <p v-if="extensionStatus?.prepared && !extensionStatus.connected && extensionStatus.reason"
              class="text-xs text-muted-foreground" role="status">{{ t(extensionStatus.reason) }}</p>
          </template>

          <div class="settings-row">
            <LockKeyhole :size="15" aria-hidden="true" />
            <label for="computer-browser-site-restriction">{{ t('仅允许指定网站') }}</label>
            <Switch id="computer-browser-site-restriction" v-model="browserRestrictOrigins" :disabled="!!locked" :aria-label="t('仅允许指定网站')" @update:model-value="browserDirty = true" />
          </div>
          <FormField v-if="browserRestrictOrigins" :label="t('允许的网站（每行一个）')">
            <textarea id="computer-browser-origins" v-model="browserOrigins" :disabled="locked" :rows="3" placeholder="https://example.com" @input="browserDirty = true" />
          </FormField>
          <p v-if="browserError" role="alert" class="whitespace-pre-wrap text-xs text-destructive">{{ browserError }}</p>
          <div v-if="!status.running && !props.locked" class="flex flex-wrap justify-end gap-2">
            <Button v-if="status.browser" size="sm" variant="outline" :disabled="locked" @click="saveBrowser(true)"><Power :size="14" />{{ t('关闭通道') }}</Button>
            <Button size="sm" :disabled="locked || !browserDirty" @click="saveBrowser()"><Save :size="14" />{{ t('保存') }}</Button>
          </div>
        </div>
      </Disclosure>
      </section>
    </td></CollapsibleContent>
  </Collapsible>
</template>

<style scoped>
/* The plugin table can scroll sideways. Keep the expanded form in its visible area. */
:global(.qc-table-wrap:has(#computer-use-settings)) { container-type: inline-size; }
#computer-use-settings {
  position: sticky; inset-inline-start: 16px; max-width: calc(100cqw - 32px);
  text-align: start; font-size: 13px; overflow-wrap: anywhere;
}
.settings-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.browser-settings { container-type: inline-size; }
.fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
@container (max-width: 440px) { .fields { grid-template-columns: minmax(0, 1fr); } }
.fields > label { min-width: 0; }
</style>
