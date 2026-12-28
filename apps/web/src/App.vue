<script setup lang="ts">
import { t } from './composables/useLocale'

import { computed, onMounted, onBeforeUnmount, provide, ref, watch } from 'vue'
import { ChevronRight, Moon, Sun } from '@lucide/vue'
import { useAppUpdater } from './composables/useAppUpdater'
import { RouterView, useRoute } from 'vue-router'
import { darkAppearance, toggleAppearance } from './composables/useAppearance'
import { approvalModalActive } from './components/ui/drawer/context'
import { Toaster } from 'vue-sonner'
import 'vue-sonner/style.css'
import { Button } from '@/components/ui/button'
import Confirmation from './components/ai-elements/Confirmation.vue'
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
  permissionFailure,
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

  <Confirmation v-if="activePermissionRequest" :key="activePermissionRequest.request_id"
    :request="activePermissionRequest" :busy="permissionResponding" :summary="permissionArguments"
    :failure="permissionFailure" @decide="respondPermission" />
</template>
