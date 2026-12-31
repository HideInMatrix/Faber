<script setup lang="ts">
import { Select } from '@/components/ui/select'
import {
  Check, ChevronDown, ChevronUp, ExternalLink, Globe, LoaderCircle, LockKeyhole,
  Power, Puzzle, RefreshCw, Save, ShieldCheck, SlidersHorizontal,
} from '@lucide/vue'
import { t } from '../../composables/useLocale'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { isTauri } from '@tauri-apps/api/core'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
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

const scopeOptions = [
  { id: 'read-only' as const, label: '只读', desc: '仅观察屏幕与窗口元素' },
  { id: 'browser-only' as const, label: '仅浏览器', desc: '仅读写已连接浏览器网页' },
  { id: 'full' as const, label: '完全控制', desc: '可点击、输入与操作桌面窗口' },
]

const scopeLabel = computed(() => {
  if (!status.value?.enabled) return t('已停用')
  return t(status.value.mode === 'read-only' ? '只读' : status.value.mode === 'browser-only' ? '仅浏览器' : '完全控制')
})

const browserBadgeLabel = computed(() => {
  if (!status.value?.browser) return t('未配置浏览器')
  const mode = status.value.browser.mode
  if (mode === 'extension') return t('浏览器扩展')
  if (mode === 'managed') return t('独立窗口')
  return t('连接 CDP')
})

const summarySubtext = computed(() => {
  if (!status.value) return loadingError.value || t('正在读取配置')
  if (!status.value.enabled) return t('已停用 · 启用后可配置系统权限与浏览器连接')
  if (status.value.mode === 'browser-only') return t('仅允许读写网页，通过浏览器通道操作页面')
  if (needsMacAccess.value) return t('系统权限待授权 · 点击展开完成 macOS 权限与浏览器配置')
  return permissionLabel.value
})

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
  if (isTauri()) {
    event.preventDefault()
    void desktopApi.openAuthorizationUrl(storeUrl).catch(() => toast.error(t('无法打开 Chrome 应用商店。')))
  }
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

onMounted(() => { void action(refresh) })
defineExpose({ refresh: () => action(refresh) })
</script>

<template>
  <div>
    <!-- Summary Row -->
    <div
      class="flex cursor-pointer flex-wrap items-center justify-between gap-4 px-6 py-4 transition-colors hover:bg-black/[0.015] dark:hover:bg-white/[0.02]"
      @click="expanded = !expanded"
    >
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm font-medium text-foreground">{{ t('Computer Use 电脑控制') }}</span>
          <Badge :variant="status?.enabled ? 'success' : 'default'">
            {{ !status ? t(loadingError ? '异常' : '加载中') : scopeLabel }}
          </Badge>
          <Badge v-if="status">{{ browserBadgeLabel }}</Badge>
        </div>
        <p class="mt-0.5 text-xs text-muted-foreground">{{ summarySubtext }}</p>
      </div>
      <div class="flex items-center gap-2" @click.stop>
        <Button
          variant="subtle"
          size="sm"
          class="h-8 gap-1 px-2.5 text-xs"
          :aria-expanded="expanded"
          :title="t('Computer Use 设置')"
          @click="expanded = !expanded"
        >
          <SlidersHorizontal :size="13" aria-hidden="true" />
          <span>{{ t('设置') }}</span>
          <ChevronUp v-if="expanded" :size="13" aria-hidden="true" />
          <ChevronDown v-else :size="13" aria-hidden="true" />
        </Button>
        <Switch
          :model-value="status?.enabled ?? false"
          :disabled="locked || !status || (!status.enabled && (!status.supported || !status.available || status.conflict))"
          :title="status?.running ? t('停止 Runtime 后可修改') : t('启用电脑控制工具')"
          :aria-label="t('启用内置 Computer Use')"
          @update:model-value="toggle"
        />
      </div>
    </div>

    <!-- Expanded Inline Settings Panel -->
    <section
      v-if="expanded"
      id="computer-use-settings"
      class="space-y-5 border-t border-border bg-sidebar px-6 py-5"
      :aria-label="t('内置 Computer Use')"
    >
      <p v-if="!status" class="flex items-center gap-1.5 text-xs text-muted-foreground">
        <LoaderCircle v-if="!loadingError" :size="12" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
        {{ loadingError || t("正在读取配置") }}
      </p>
      <p v-else-if="!status.supported || !status.available || status.conflict" role="alert" class="text-xs text-danger">
        {{ status.conflict ? t("computer_use ID 已被占用，请先为外部 MCP 改名。") : t("原生 helper 缺失或系统不支持，请安装完整的桌面包。") }}
      </p>

      <template v-else>
        <!-- Scope Selection Cards -->
        <div class="space-y-2">
          <div class="text-xs font-medium text-muted-foreground">{{ t('权限范围') }}</div>
          <div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              v-for="opt in scopeOptions"
              :key="opt.id"
              type="button"
              :disabled="locked"
              class="flex w-full flex-col items-stretch justify-start gap-0.5 rounded-xl border px-3.5 py-2.5 text-left transition-all disabled:cursor-not-allowed disabled:opacity-45"
              :class="status.mode === opt.id
                ? 'border-terracotta bg-card text-foreground shadow-xs ring-1 ring-terracotta'
                : 'border-transparent bg-[var(--subtle-surface-bg)] text-muted-foreground hover:bg-[var(--subtle-surface-hover)] hover:text-foreground'"
              @click="toggle(!!status?.enabled, opt.id)"
            >
              <div class="flex w-full items-center justify-between gap-2">
                <span class="text-xs font-medium text-foreground">{{ t(opt.label) }}</span>
                <Check v-if="status.mode === opt.id" :size="14" class="shrink-0 text-terracotta" aria-hidden="true" />
              </div>
              <div class="text-[11px] leading-snug text-text-muted">{{ t(opt.desc) }}</div>
            </button>
          </div>
          <p v-if="status.mode === 'browser-only'" class="text-xs text-text-muted">
            {{ t('仅允许读写网页，请在下方配置浏览器连接。') }}
          </p>
        </div>

        <!-- System Permissions Bar -->
        <div
          v-if="status.enabled && status.mode !== 'browser-only'"
          class="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-4 py-3"
        >
          <ShieldCheck :size="15" class="shrink-0 text-muted-foreground" aria-hidden="true" />
          <span class="text-xs font-medium text-foreground">{{ t('系统权限') }}</span>
          <template v-if="status.platform === 'macos'">
            <Badge :variant="granted ? 'success' : 'warning'">
              {{ t('辅助功能') }} · {{ t(granted ? '已授权' : '待授权') }}
            </Badge>
            <Badge :variant="status.permission?.screenRecording ? 'success' : 'warning'">
              {{ t('屏幕录制') }} · {{ t(status.permission?.screenRecording ? '已授权' : '待授权') }}
            </Badge>
          </template>
          <div class="ml-auto flex flex-wrap items-center gap-2">
            <Button
              v-if="needsMacAccess && status.allowActions"
              size="sm"
              class="h-7 px-3 text-xs"
              :disabled="busy || updateInstallationLocked"
              @click="action(openPermissionSetup)"
            >{{ t('授权') }}</Button>
            <Button
              size="sm"
              variant="secondary"
              class="h-7 px-2.5 text-xs"
              :disabled="busy || updateInstallationLocked"
              @click="action(() => check(false))"
            >
              <RefreshCw :size="12" aria-hidden="true" />{{ t('重新检测') }}
            </Button>
          </div>
        </div>

        <p v-if="loadingError || status.error" role="alert" class="whitespace-pre-wrap text-xs text-danger">{{ loadingError || status.error }}</p>
      </template>

      <!-- Browser Connection Card -->
      <div v-if="status" class="space-y-4 rounded-xl border border-border bg-card p-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <Globe :size="15" class="text-muted-foreground" aria-hidden="true" />
            <span class="text-xs font-medium text-foreground">{{ t('浏览器连接') }}</span>
            <Badge :variant="status.browser ? 'success' : 'default'">{{ t(status.browser ? '已配置' : '未启用') }}</Badge>
          </div>
          <span v-if="browserDirty" class="text-[11px] font-medium text-terracotta">{{ t('有未保存更改') }}</span>
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField :label="t('连接方式')">
            <Select
              v-model="browserMode"
              :disabled="locked"
              class="h-9 text-xs"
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
              class="h-9 text-xs"
              @update:model-value="changeBrowserMode"
              :options="[
                { value: 'chrome', label: 'Google Chrome' },
                { value: 'msedge', label: 'Microsoft Edge' },
                ...(browserMode === 'managed' ? [{ value: 'chromium' as const, label: t('Chromium（需安装）') }] : []),
              ]"
            />
          </FormField>
          <FormField v-else :label="t('CDP 地址')">
            <input
              id="computer-browser-endpoint"
              v-model="browserEndpoint"
              class="font-mono text-xs"
              :disabled="locked"
              placeholder="ws://127.0.0.1:9222/…"
              @input="browserDirty = true"
            />
          </FormField>
          <template v-if="browserMode === 'managed'">
            <FormField :label="t('会话名')">
              <input v-model="browserProfile" class="text-xs" :disabled="locked" maxlength="64" placeholder="default" @input="browserDirty = true" />
            </FormField>
            <FormField :label="t('起始地址（可选）')">
              <input v-model="browserStartUrl" class="font-mono text-xs" :disabled="locked" placeholder="https://example.com/" @input="browserDirty = true" />
            </FormField>
          </template>
        </div>

        <!-- Extension Status Strip -->
        <template v-if="browserMode === 'extension'">
          <div class="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-sidebar px-3 py-2.5">
            <Puzzle :size="14" class="shrink-0 text-muted-foreground" aria-hidden="true" />
            <span class="text-xs text-foreground">{{ t('浏览器扩展') }}</span>
            <Badge
              role="status"
              :variant="extensionStatus?.paused ? 'warning' : extensionStatus?.connected ? 'success' : 'default'"
            >{{ t(connectionLabel) }}</Badge>
            <span v-if="extensionStatus?.paused" class="text-xs text-muted-foreground">{{ t('对 AI 说“继续”') }}</span>
            <div class="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
              <Button
                as-child
                size="sm"
                class="h-7 px-2.5 text-[11px]"
                :variant="extensionStatus?.connected ? 'secondary' : 'default'"
              >
                <a :href="storeUrl" target="_blank" rel="noopener noreferrer" @click="openStore">
                  <ExternalLink :size="12" aria-hidden="true" />
                  {{ t(extensionStatus?.connected ? '在商店查看' : '从 Chrome 应用商店安装') }}
                </a>
              </Button>
              <Button
                v-if="!extensionStatus?.connected"
                size="sm"
                variant="secondary"
                class="h-7 px-2.5 text-[11px]"
                :disabled="locked"
                @click="connectExtension"
              >{{ t('连接已安装的扩展') }}</Button>
              <Button
                size="icon"
                variant="subtle"
                class="size-7 bg-[var(--subtle-surface-bg)] text-muted-foreground hover:bg-[var(--subtle-surface-hover)] hover:text-foreground"
                :disabled="busy || updateInstallationLocked"
                :aria-label="t('刷新连接状态')"
                :title="t('刷新连接状态')"
                @click="action(readExtensionStatus, true)"
              >
                <RefreshCw :size="12" aria-hidden="true" />
              </Button>
            </div>
          </div>
          <p v-if="!extensionStatus?.connected" class="text-xs text-text-muted">
            {{ t(status.running ? '停止 Runtime 后可配置浏览器连接。' : '请在所选浏览器中安装 Faber，然后刷新连接状态。') }}
          </p>
          <p v-if="extensionStatus?.prepared && !extensionStatus.connected && extensionStatus.reason"
            class="text-xs text-muted-foreground" role="status">{{ t(extensionStatus.reason) }}</p>
        </template>

        <div class="space-y-2.5 pt-1">
          <div class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-2">
              <LockKeyhole :size="14" class="text-muted-foreground" aria-hidden="true" />
              <label for="computer-browser-site-restriction" class="text-xs text-foreground">{{ t('仅允许指定网站') }}</label>
            </div>
            <Switch
              id="computer-browser-site-restriction"
              v-model="browserRestrictOrigins"
              :disabled="!!locked"
              :aria-label="t('仅允许指定网站')"
              @update:model-value="browserDirty = true"
            />
          </div>
          <FormField v-if="browserRestrictOrigins" :label="t('允许的网站（每行一个）')">
            <textarea
              id="computer-browser-origins"
              v-model="browserOrigins"
              class="font-mono text-xs"
              :disabled="locked"
              :rows="3"
              placeholder="https://example.com"
              @input="browserDirty = true"
            />
          </FormField>
        </div>

        <p v-if="browserError" role="alert" class="whitespace-pre-wrap text-xs text-danger">{{ browserError }}</p>

        <div v-if="!status.running && !props.locked" class="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
          <Button v-if="status.browser" size="sm" variant="subtle" class="bg-[var(--subtle-surface-bg)] text-muted-foreground hover:bg-[var(--subtle-surface-hover)] hover:text-foreground" :disabled="locked" @click="saveBrowser(true)">
            <Power :size="13" aria-hidden="true" />{{ t('关闭通道') }}
          </Button>
          <Button size="sm" :disabled="locked || !browserDirty" @click="saveBrowser()">
            <Save :size="13" aria-hidden="true" />{{ t('保存') }}
          </Button>
        </div>
      </div>
    </section>
  </div>
</template>
