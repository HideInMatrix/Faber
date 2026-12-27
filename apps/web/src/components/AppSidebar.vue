<script setup lang="ts">
import { Select } from '@/components/ui/select'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Boxes, Info, MessageSquare, Languages, PanelLeftClose, PanelLeftOpen, ScrollText, Server, Settings } from '@lucide/vue'
import { RouterLink } from 'vue-router'
import { workbenchMode } from '../router'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { locale, setLocale, t } from '../composables/useLocale'
import { useAppUpdater } from '../composables/useAppUpdater'

const narrowViewport = window.matchMedia('(max-width: 1020px)')
const narrow = ref(narrowViewport.matches)
const manual = ref<boolean>()
const collapsed = computed(() => manual.value ?? narrow.value)
const updater = useAppUpdater()
const modes = [
  { name: 'runtime', label: 'Runtime', icon: Server },
  { name: 'chat', label: '对话', icon: MessageSquare },
] as const
const navigation = [
  { name: 'plugins', label: '插件', icon: Boxes },
  { name: 'logs', label: '运行日志', icon: ScrollText },
  { name: 'settings', label: '设置', icon: Settings },
] as const

function resize(event: MediaQueryListEvent) {
  narrow.value = event.matches
  manual.value = undefined
}
onMounted(() => {
  try {
    const stored = window.localStorage.getItem('app-sidebar-collapsed')
    if (!narrow.value && stored !== null) manual.value = stored === '1'
  } catch { /* Use the viewport default. */ }
  narrowViewport.addEventListener('change', resize)
})
onUnmounted(() => narrowViewport.removeEventListener('change', resize))

function setOpen(open: boolean) {
  manual.value = !open
  if (!narrow.value) {
    try { window.localStorage.setItem('app-sidebar-collapsed', manual.value ? '1' : '0') }
    catch { /* Keep the in-memory preference. */ }
  }
}
const linkClass = computed(() => [
  'flex min-h-9 items-center gap-2 rounded-lg text-sm text-muted-foreground no-underline transition-colors duration-150 ease-out hover:bg-accent hover:text-foreground',
  collapsed.value ? 'justify-center px-0' : 'px-2',
])
</script>

<template>
  <Collapsible as="aside" class="qc-sidebar" :open="!collapsed" @update:open="setOpen">
    <div class="flex min-h-9 items-center gap-2" :class="collapsed ? 'justify-center' : 'justify-between px-2'">
      <CollapsibleContent class="min-w-0">
        <div class="flex items-center gap-2">
          <div class="qc-logo"><img src="/workbench-mark.svg" alt="" /></div>
          <span class="text-lg font-semibold">Faber</span>
        </div>
      </CollapsibleContent>
      <CollapsibleTrigger as-child>
        <Button variant="ghost" size="icon" :title="t(collapsed ? '展开侧边栏' : '收起侧边栏')" :aria-label="t(collapsed ? '展开侧边栏' : '收起侧边栏')">
          <PanelLeftOpen v-if="collapsed" :size="16" aria-hidden="true" /><PanelLeftClose v-else :size="16" aria-hidden="true" />
        </Button>
      </CollapsibleTrigger>
    </div>
    <nav class="mode-switch" :aria-label="t('工作模式')">
      <RouterLink v-for="mode in modes" :key="mode.name" :to="{ name: mode.name }"
        :class="{ selected: workbenchMode === mode.name }" :aria-label="t(mode.label)" :title="collapsed ? t(mode.label) : undefined">
        <component :is="mode.icon" :size="15" aria-hidden="true" />
        <span v-if="!collapsed">{{ t(mode.label) }}</span>
      </RouterLink>
    </nav>
    <nav id="app-sidebar-navigation" class="grid gap-1" :aria-label="t('主导航')">
      <span v-if="!collapsed" class="mb-1 px-2 text-xs text-muted-foreground">{{ t('工作台') }}</span>
      <RouterLink v-for="item in navigation" :key="item.name" :to="{ name: item.name }" :class="linkClass" :aria-label="t(item.label)" :title="collapsed ? t(item.label) : undefined">
        <component :is="item.icon" class="flex-none" :size="16" :stroke-width="1.65" aria-hidden="true" />
        <span v-if="!collapsed">{{ t(item.label) }}</span>
      </RouterLink>
    </nav>
    <div class="mt-auto grid gap-1 border-t border-sidebar-border pt-2">
      <div class="flex min-w-0 items-center gap-2" :class="{ 'px-2': !collapsed }">
        <Languages v-if="!collapsed" :size="16" class="flex-none text-muted-foreground" aria-hidden="true" />
        <Select
          id="app-language" :model-value="locale" :compact="collapsed"
          :aria-label="t('界面语言')" :title="t('界面语言')"
          :options="[{ value: 'zh-CN', label: '简体中文' }, { value: 'en', label: 'English' }]"
          @update:model-value="setLocale"
        >
          <template v-if="collapsed" #default><Languages :size="16" aria-hidden="true" /></template>
        </Select>
      </div>
      <RouterLink :to="{ name: 'about' }" :class="linkClass" :aria-label="t('关于')" :title="collapsed ? t('关于') : undefined">
        <Info class="flex-none" :size="16" :stroke-width="1.65" aria-hidden="true" />
        <span v-if="!collapsed">{{ t('关于') }}</span>
        <span v-if="updater.updateAvailable.value" class="size-1.5 flex-none rounded-full bg-destructive" role="status" :aria-label="t('有新版本可更新')" />
      </RouterLink>
    </div>
  </Collapsible>
</template>

<style scoped>
.mode-switch { display: grid; grid-template-columns: 1fr 1fr; gap: 3px; padding: 3px; border-radius: 10px; background: oklch(var(--sidebar-accent)); }
.qc-sidebar[data-state=closed] .mode-switch { grid-template-columns: 1fr; }
.mode-switch a { display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 34px; color: oklch(var(--muted-foreground)); text-decoration: none; font-size: 13px; border-radius: 7px; }
.mode-switch a:hover { color: oklch(var(--foreground)); }
.qc-sidebar .mode-switch a.selected { background: oklch(var(--background)); box-shadow: 0 1px 4px #0001; color: oklch(var(--foreground)); }
</style>
