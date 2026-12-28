<script setup lang="ts">
import { t } from './composables/useLocale'

import { computed, onMounted, onBeforeUnmount, provide, ref, watch } from 'vue'
import { Check, ChevronRight, Moon, ShieldCheck, Sun, X } from '@lucide/vue'
import { useAppUpdater } from './composables/useAppUpdater'
import { RouterView, useRoute } from 'vue-router'
import { darkAppearance, toggleAppearance } from './composables/useAppearance'
import { approvalModalActive } from './components/ui/drawer/context'
import { Toaster } from 'vue-sonner'
import 'vue-sonner/style.css'
import { Button } from '@/components/ui/button'
import ComputerStreamPanel from './components/services/ComputerStreamPanel.vue'
import AppSidebar from './components/AppSidebar.vue'
import { usePermissionRequests } from './composables/usePermissionRequests'

const route = useRoute()
const workBody = ref<HTMLElement | null>(null)
const pageName = computed(() => ({ chat: t('对话'), runtime: 'Runtime', plugins: t('插件'), logs: t('运行日志'), settings: t('设置'), about: t('关于') })[String(route.name) as 'chat' | 'runtime' | 'plugins' | 'logs' | 'settings' | 'about'] ?? 'Runtime')
watch(() => route.name, () => { if (workBody.value) workBody.value.scrollTop = 0 })

const updater = useAppUpdater()
let updateTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  // Never replace a development shell with a production release.
  if (!updater.native || import.meta.env.DEV) return
  void updater.check()
  updateTimer = setInterval(() => void updater.check(), 24 * 60 * 60 * 1000)
})
onBeforeUnmount(() => { if (updateTimer) clearInterval(updateTimer) })

const {
  permissionResponding,
  activePermissionRequest,
  permissionArguments,
  respondPermission,
} = usePermissionRequests()
provide(approvalModalActive, computed(() => Boolean(activePermissionRequest.value)))
</script>

<template>
  <div class="qc-shell">
    <AppSidebar />
    <main class="qc-work" aria-labelledby="current-page-title">
      <header class="qc-top">
        <div class="flex min-w-0 items-center gap-2 text-sm">
          <span class="text-muted-foreground">{{ t('工作台') }}</span>
          <ChevronRight :size="14" class="text-muted-foreground" aria-hidden="true" />
          <h1 id="current-page-title" class="m-0 truncate text-sm font-semibold">{{ pageName }}</h1>
        </div>
        <div class="flex shrink-0 items-center gap-2">
          <ComputerStreamPanel />
          <div id="page-actions" class="flex items-center gap-2 empty:hidden" />
          <Button variant="ghost" size="icon" :aria-label="t(darkAppearance ? '切换为浅色' : '切换为深色')" :title="t(darkAppearance ? '切换为浅色' : '切换为深色')" @click="toggleAppearance">
            <Sun v-if="darkAppearance" :size="16" aria-hidden="true" /><Moon v-else :size="16" aria-hidden="true" />
          </Button>
        </div>
      </header>
      <div ref="workBody" class="qc-work-body">
        <div :class="route.name === 'chat' ? 'h-full' : 'qc-page'"><RouterView /></div>
      </div>
    </main>
  </div>

  <Toaster position="top-center" :duration="4000" rich-colors close-button />

  <div
    v-if="activePermissionRequest"
    class="fixed inset-0 z-[1000] flex items-center justify-center bg-black/40 p-6 backdrop-blur-[2px]"
  >
    <section
      class="max-h-[min(680px,calc(100vh-48px))] w-[min(560px,100%)] overflow-auto rounded-[10px] bg-background p-[18px] shadow-[0_18px_50px_rgb(0_0_0/0.2)]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="permission-dialog-title"
    >
      <header class="flex items-start justify-between gap-4">
        <h2 id="permission-dialog-title" class="m-0 text-[13px] leading-5 font-semibold text-destructive">{{ t("需要授权") }}</h2>
        <span class="max-w-[220px] flex-none overflow-hidden text-ellipsis whitespace-nowrap rounded-full bg-secondary px-[7px] py-[3px] text-[10px] leading-[15px] text-muted-foreground" :title="activePermissionRequest.client_id || activePermissionRequest.runtime_name">{{ activePermissionRequest.client_name || activePermissionRequest.runtime_name }}</span>
      </header>

      <p v-if="activePermissionRequest.permission.startsWith('computer_')" class="mt-3 text-xs leading-5 text-muted-foreground">
        {{ t(activePermissionRequest.reason) }}
      </p>
      <dl class="mt-3.5 mb-0 grid grid-cols-2 gap-2">
        <div class="min-w-0 rounded-[7px] bg-secondary px-2.5 py-2">
          <dt class="text-[9px] leading-[13px] text-muted-foreground">{{ t("工具") }}</dt>
          <dd class="mt-0.5 mb-0 font-mono text-[11px] leading-4 text-foreground [overflow-wrap:anywhere]">{{ activePermissionRequest.tool_name }}</dd>
        </div>
        <div class="min-w-0 rounded-[7px] bg-secondary px-2.5 py-2">
          <dt class="text-[9px] leading-[13px] text-muted-foreground">{{ t("权限") }}</dt>
          <dd class="mt-0.5 mb-0 font-mono text-[11px] leading-4 text-foreground [overflow-wrap:anywhere]">{{ activePermissionRequest.permission }}</dd>
        </div>
        <div class="col-span-2 min-w-0 rounded-[7px] bg-secondary px-2.5 py-2">
          <dt class="text-[9px] leading-[13px] text-muted-foreground">{{ t("客户端身份") }}</dt>
          <dd class="mt-0.5 mb-0 font-mono text-[11px] leading-4 text-foreground [overflow-wrap:anywhere]">{{ activePermissionRequest.client_name }} · {{ activePermissionRequest.authentication }}</dd>
        </div>
      </dl>

      <div class="mt-3.5">
        <span class="text-[10px] leading-[15px] text-muted-foreground">{{ t("本次调用参数（敏感字段已脱敏）") }}</span>
        <pre class="mt-1.5 mb-0 max-h-[220px] overflow-auto whitespace-pre-wrap rounded-[7px] bg-secondary p-2.5 text-[10px] leading-4 text-foreground [overflow-wrap:anywhere]">{{ permissionArguments }}</pre>
      </div>

      <footer class="mt-4 flex justify-end gap-2">
        <Button variant="outline" size="sm" :disabled="permissionResponding" @click="respondPermission('deny')" :aria-label="t('拒绝')"><X :size="15" aria-hidden="true" />{{ t('拒绝') }}</Button>
        <Button variant="outline" size="sm" :disabled="permissionResponding" @click="respondPermission('once')" :aria-label="t('仅允许本次')"><Check :size="15" aria-hidden="true" />{{ t('单次') }}</Button>
        <Button v-if="activePermissionRequest.can_grant_session" size="sm" :disabled="permissionResponding" @click="respondPermission('session')" :aria-label="t('本次客户端会话允许')"><ShieldCheck :size="15" aria-hidden="true" />{{ t('会话') }}</Button>
      </footer>
    </section>
  </div>
</template>
