<script setup lang="ts">
import { t } from './composables/useLocale'
import { computed, onMounted, onBeforeUnmount, provide, ref, watch } from 'vue'
import { provideMarkdownProvider, useDarkDetector } from 'vue-stream-markdown'
import { LoaderCircle, Menu, Monitor, Moon, Sun } from '@lucide/vue'
import { useAppUpdater } from './composables/useAppUpdater'
import { RouterView, useRoute, useRouter } from 'vue-router'
import { appearanceMode, darkAppearance, setAppearance, type AppearanceMode } from './composables/useAppearance'
import { approvalModalActive } from './components/ui/drawer/context'
import { Toaster } from 'vue-sonner'
import 'vue-sonner/style.css'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import Confirmation from './components/ai-elements/Confirmation.vue'
import ComputerStreamPanel from './components/services/ComputerStreamPanel.vue'
import AppSidebar from './components/AppSidebar.vue'
import { usePermissionRequests } from './composables/usePermissionRequests'
import { useRuntimeManager } from './composables/useRuntimeManager'

const route = useRoute()
const router = useRouter()
const workBody = ref<HTMLElement | null>(null)
const mobileMenuOpen = ref(false)
const runtimeManager = useRuntimeManager()

const isChat = computed(() => route.name === 'chat')
const pageName = computed(() => ({
  chat: t('对话'),
  runtime: 'Runtime',
  plugins: t('插件'),
  logs: t('运行日志'),
  settings: t('模型服务商'),
  about: t('关于 Faber'),
})[String(route.name) as 'chat' | 'runtime' | 'plugins' | 'logs' | 'settings' | 'about'] ?? 'Runtime')

const pillText = computed(() => {
  if (!runtimeManager.ready.value) return t('Runtime 加载中')
  if (runtimeManager.lifecycleAction.value === 'stop') return t('Runtime 停止中')
  if (runtimeManager.lifecycleAction.value === 'start') return t('Runtime 启动中')
  if (runtimeManager.running.value) return t('Runtime 运行中')
  return t(runtimeManager.runtime.value?.exit_reason ? 'Runtime 异常' : 'Runtime 已停止')
})

const pillDotClass = computed(() => {
  if (runtimeManager.running.value) return 'bg-success'
  if (runtimeManager.lifecycleAction.value) return 'bg-warning'
  if (runtimeManager.ready.value && runtimeManager.runtime.value?.exit_reason) return 'bg-danger'
  return 'bg-text-muted'
})

watch(() => route.name, () => { if (workBody.value) workBody.value.scrollTop = 0 })

const appearanceLabel = computed(() => {
  if (appearanceMode.value === 'light') return t('浅色')
  if (appearanceMode.value === 'dark') return t('深色')
  return t('跟随系统')
})
function onSelectAppearance(value: unknown) {
  if (value === 'light' || value === 'dark' || value === 'system') {
    setAppearance(value as AppearanceMode)
  }
}

const markdownDark = computed(() => darkAppearance.value)
const markdownCssVariables = computed<Record<string, string>>(() => ({}))
const { isDark: resolvedMarkdownDark, stop: stopMarkdownDark } = useDarkDetector(markdownDark, markdownCssVariables)
provideMarkdownProvider({
  cssVariables: markdownCssVariables,
  extensions: computed(() => undefined),
  isDark: resolvedMarkdownDark,
})

const updater = useAppUpdater()
let updateTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  // Never replace a development shell with a production release.
  if (!updater.native || import.meta.env.DEV) return
  void updater.check()
  updateTimer = setInterval(() => void updater.check(), 24 * 60 * 60 * 1000)
})
onBeforeUnmount(() => {
  if (updateTimer) clearInterval(updateTimer)
  stopMarkdownDark()
})

const {
  permissionResponding,
  permissionFailure,
  activePermissionRequest,
  permissionArguments,
  respondPermission,
} = usePermissionRequests()
provide(approvalModalActive, computed(() => Boolean(activePermissionRequest.value)))
</script>

<template>
  <div class="flex h-full w-full overflow-hidden bg-background">
    <AppSidebar v-model:mobile-open="mobileMenuOpen" />
    <div class="relative flex min-w-0 flex-1 flex-col bg-background">
      <header
        class="relative z-20 flex h-[54px] shrink-0 items-center justify-between gap-3 border-b bg-background px-4 sm:px-6"
        :class="isChat ? 'border-transparent' : 'border-border'"
      >
        <div class="flex min-w-0 items-center gap-2">
          <Button
            variant="subtle"
            size="icon"
            class="size-8 lg:hidden"
            :aria-label="t('打开菜单')"
            @click="mobileMenuOpen = true"
          >
            <Menu :size="16" aria-hidden="true" />
          </Button>
          <h1
            id="current-page-title"
            :class="isChat ? 'sr-only' : 'm-0 truncate font-serif text-[17px] font-medium text-foreground'"
          >{{ pageName }}</h1>
        </div>

        <!-- Centered Runtime Status Pill (Chat view only) -->
        <div
          v-if="isChat"
          class="hidden items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-[12px] text-muted-foreground sm:flex"
        >
          <LoaderCircle
            v-if="!runtimeManager.ready.value || runtimeManager.lifecycleAction.value"
            :size="12"
            class="flex-none animate-spin motion-reduce:animate-none"
            :class="runtimeManager.lifecycleAction.value ? 'text-warning' : 'text-text-muted'"
            aria-hidden="true"
          />
          <span v-else class="size-1.5 flex-none rounded-full" :class="pillDotClass" aria-hidden="true" />
          <span>{{ pillText }}</span>
          <span class="text-border-strong">·</span>
          <button
            type="button"
            class="cursor-pointer border-0 bg-transparent p-0 text-[12px] font-medium text-link hover:underline"
            @click="router.push({ name: 'runtime' })"
          >{{ t('管理') }}</button>
        </div>

        <div class="flex shrink-0 items-center gap-1.5">
          <ComputerStreamPanel />
          <div id="page-actions" class="flex items-center gap-1.5 empty:hidden" />
          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <Button
                variant="subtle"
                size="icon"
                class="size-8"
                :aria-label="t('外观模式') + ' · ' + appearanceLabel"
                :title="t('外观模式') + ' · ' + appearanceLabel"
              >
                <Monitor v-if="appearanceMode === 'system'" :size="14" aria-hidden="true" />
                <Moon v-else-if="appearanceMode === 'dark'" :size="14" aria-hidden="true" />
                <Sun v-else :size="14" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              :collision-padding="8"
              class="z-50 min-w-36 rounded-xl border border-border bg-card p-1 text-foreground shadow-[0_10px_28px_rgba(0,0,0,0.12)]"
            >
              <DropdownMenuRadioGroup :model-value="appearanceMode" @update:model-value="onSelectAppearance">
                <DropdownMenuRadioItem value="light" class="cursor-pointer rounded-lg text-xs">
                  <Sun class="size-3.5 text-muted-foreground" aria-hidden="true" />
                  <span>{{ t('浅色') }}</span>
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="dark" class="cursor-pointer rounded-lg text-xs">
                  <Moon class="size-3.5 text-muted-foreground" aria-hidden="true" />
                  <span>{{ t('深色') }}</span>
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="system" class="cursor-pointer rounded-lg text-xs">
                  <Monitor class="size-3.5 text-muted-foreground" aria-hidden="true" />
                  <span>{{ t('跟随系统') }}</span>
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <main ref="workBody" class="min-h-0 min-w-0 flex-1 overflow-y-auto" aria-labelledby="current-page-title">
        <div :class="isChat ? 'h-full' : 'w-full min-w-0'"><RouterView /></div>
      </main>
    </div>
  </div>

  <Toaster position="top-center" :duration="4000" rich-colors close-button />

  <Confirmation
    v-if="activePermissionRequest"
    :key="activePermissionRequest.request_id"
    :request="activePermissionRequest"
    :busy="permissionResponding"
    :summary="permissionArguments"
    :failure="permissionFailure"
    @decide="respondPermission"
  />
</template>
