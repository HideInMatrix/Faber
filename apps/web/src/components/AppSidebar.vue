<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  Blocks, Check, ChevronDown, ChevronRight, Folder, Languages, ListFilter,
  PanelLeft, Plus, ScrollText, Server, SlidersHorizontal, X,
} from '@lucide/vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import FaberMark from '@/components/FaberMark.vue'
import { locale, setLocale, t } from '@/composables/useLocale'
import { useAppUpdater } from '@/composables/useAppUpdater'
import { useChat } from '@/composables/useChat'
import { useRuntimeManager } from '@/composables/useRuntimeManager'
import { chatApi, desktopApi } from '@/api/desktop'
import { MENTION_PATTERN } from '@/components/ai-elements/wysiwyg'
import type { ChatThread } from '@micromatrix/control-plane'

const mobileOpen = defineModel<boolean>('mobileOpen', { default: false })

const route = useRoute()
const router = useRouter()
const updater = useAppUpdater()
const runtimeManager = useRuntimeManager()
const {
  workspace, threads, thread, turns, pluginStatus, busy,
  load: loadChat, newThread, open: openThread, remove: removeThread,
} = useChat()

const collapsed = ref(false)
const projectCollapsed = ref(false)
const searchOpen = ref(false)
const searchQuery = ref('')
const searchInput = ref<HTMLInputElement | null>(null)
const searchResults = ref<ChatThread[]>()
const deletingId = ref('')
const appVersion = ref('')

const navItemClass = 'flex w-full cursor-pointer items-center justify-start gap-2.5 rounded-[9px] border-0 bg-transparent px-2.5 py-[7.5px] text-left text-[13.5px] font-[450] text-foreground no-underline transition-colors duration-130 hover:bg-accent aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-[550]'
const sidebarSubtleBtn = 'bg-[var(--subtle-surface-bg)] text-muted-foreground hover:bg-[var(--subtle-surface-hover)] hover:text-foreground'

const narrowViewport = window.matchMedia('(max-width: 1023px)')
function onViewportChange(event: MediaQueryListEvent) {
  if (!event.matches) mobileOpen.value = false
}

onMounted(async () => {
  try {
    const stored = window.localStorage.getItem('app-sidebar-collapsed')
    if (stored !== null) collapsed.value = stored === '1'
  } catch { /* ignore */ }
  narrowViewport.addEventListener('change', onViewportChange)
  void desktopApi.appVersion().then(v => { appVersion.value = v }).catch(() => {})
  if (!workspace.value) void loadChat()
})
onUnmounted(() => narrowViewport.removeEventListener('change', onViewportChange))

function toggleCollapsed() {
  collapsed.value = !collapsed.value
  try { window.localStorage.setItem('app-sidebar-collapsed', collapsed.value ? '1' : '0') }
  catch { /* ignore */ }
}

function toggleSearch() {
  searchOpen.value = !searchOpen.value
  if (searchOpen.value) {
    nextTick(() => searchInput.value?.focus())
  } else {
    searchQuery.value = ''
    searchResults.value = undefined
  }
}

watch(searchQuery, (value, _, cleanup) => {
  searchResults.value = undefined
  if (!searchOpen.value || !value.trim()) return
  let cancelled = false
  const timer = window.setTimeout(async () => {
    try {
      const data = await chatApi.list(value)
      if (!cancelled && data.workspace === workspace.value) searchResults.value = data.threads
    } catch { /* fall back to local filter */ }
  }, 200)
  cleanup(() => { cancelled = true; window.clearTimeout(timer) })
})

const mentionLabels = computed(() => new Map(
  pluginStatus.value?.plugins.map(item => ['@' + item.mention, '@' + (item.name || item.mention)]),
))
function formatTitle(title: string) {
  return title.replace(MENTION_PATTERN, (_, prefix, mention) => prefix + (mentionLabels.value.get(mention) ?? mention))
}

const projectName = computed(() => {
  const clean = workspace.value.replace(/\\/g, '/').replace(/\/+$/, '')
  return clean.split('/').pop() || workspace.value || 'Faber'
})

const visibleThreads = computed(() => {
  if (searchResults.value) return searchResults.value
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return threads.value
  return threads.value.filter(item => formatTitle(item.title).toLowerCase().includes(q))
})

const isNewChatActive = computed(() => route.name === 'chat' && turns.value.length === 0)
const shortVersion = computed(() => {
  if (!appVersion.value) return ''
  const parts = appVersion.value.split('.')
  return parts.length >= 2 ? `v${parts[0]}.${parts[1]}` : `v${appVersion.value}`
})

const runtimeDotClass = computed(() => {
  if (runtimeManager.running.value) return 'bg-success'
  if (runtimeManager.lifecycleAction.value) return 'bg-warning'
  return 'bg-text-muted'
})

function closeMobile() {
  mobileOpen.value = false
}

function handleNewChat() {
  if (!busy.value) newThread()
  closeMobile()
  if (route.name !== 'chat') void router.push({ name: 'chat' })
}

async function handleOpenThread(item: ChatThread) {
  if (busy.value) return
  await openThread(item)
  closeMobile()
  if (route.name !== 'chat') void router.push({ name: 'chat' })
}

async function handleDeleteThread(id: string) {
  if (busy.value) return
  await removeThread(id)
  deletingId.value = ''
  toast.success(t('已删除对话'))
}

function toggleLanguage() {
  const next = locale.value === 'zh-CN' ? 'en' : 'zh-CN'
  setLocale(next)
  toast(next === 'zh-CN' ? '简体中文' : 'English')
}
</script>

<template>
  <!-- Mobile sidebar backdrop -->
  <div
    v-if="mobileOpen"
    class="fixed inset-0 z-30 bg-[rgba(18,18,17,0.36)] backdrop-blur-[2px] lg:hidden"
    aria-hidden="true"
    @click="closeMobile"
  />

  <aside
    class="fixed inset-y-0 left-0 z-40 flex h-full flex-none flex-col border-r border-border bg-sidebar px-2.5 py-3 transition-[width,transform] duration-200 ease-out lg:static lg:translate-x-0"
    :class="mobileOpen ? 'translate-x-0' : '-translate-x-full'"
    :style="{ width: collapsed ? '58px' : '244px' }"
    :aria-label="t('主导航')"
  >
    <!-- Top Brand Row -->
    <div class="mb-3 flex items-center justify-between px-1.5" :class="{ 'justify-center px-0': collapsed }">
      <div class="flex items-center gap-2 overflow-hidden">
        <Button
          variant="subtle"
          size="icon"
          class="size-7 flex-none"
          :class="sidebarSubtleBtn"
          :title="t(collapsed ? '展开侧边栏' : '收起侧边栏')"
          :aria-label="t(collapsed ? '展开侧边栏' : '收起侧边栏')"
          @click="toggleCollapsed"
        >
          <PanelLeft :size="14" aria-hidden="true" />
        </Button>
        <div v-if="!collapsed" class="flex items-center gap-1.5 overflow-hidden">
          <span class="font-serif text-[19px] font-semibold leading-none tracking-tight text-foreground">Faber</span>
        </div>
      </div>
    </div>

    <!-- Primary Nav List -->
    <nav class="space-y-0.5" :aria-label="t('主导航')">
      <button
        type="button"
        :class="[
          navItemClass,
          isNewChatActive && 'bg-sidebar-accent font-[550]',
          collapsed && 'justify-center px-0',
        ]"
        :aria-label="t('新建')"
        :title="collapsed ? t('新建') : undefined"
        @click="handleNewChat"
      >
        <Plus :size="16" :stroke-width="1.8" class="flex-none" aria-hidden="true" />
        <span v-if="!collapsed" class="truncate">{{ t('新建') }}</span>
      </button>

      <RouterLink
        :to="{ name: 'runtime' }"
        :class="[navItemClass, collapsed && 'justify-center px-0']"
        :aria-label="'Runtime'"
        :title="collapsed ? 'Runtime' : undefined"
        @click="closeMobile"
      >
        <Server :size="16" :stroke-width="1.7" class="flex-none" aria-hidden="true" />
        <span v-if="!collapsed" class="truncate">Runtime</span>
        <span
          v-if="!collapsed"
          class="ml-auto size-1.5 flex-none rounded-full"
          :class="runtimeDotClass"
          :title="t(runtimeManager.running.value ? '运行中' : '已停止')"
        />
      </RouterLink>

      <RouterLink
        :to="{ name: 'plugins' }"
        :class="[navItemClass, collapsed && 'justify-center px-0']"
        :aria-label="t('插件')"
        :title="collapsed ? t('插件') : undefined"
        @click="closeMobile"
      >
        <Blocks :size="16" :stroke-width="1.7" class="flex-none" aria-hidden="true" />
        <span v-if="!collapsed" class="truncate">{{ t('插件') }}</span>
      </RouterLink>

      <RouterLink
        :to="{ name: 'logs' }"
        :class="[navItemClass, collapsed && 'justify-center px-0']"
        :aria-label="t('运行日志')"
        :title="collapsed ? t('运行日志') : undefined"
        @click="closeMobile"
      >
        <ScrollText :size="16" :stroke-width="1.7" class="flex-none" aria-hidden="true" />
        <span v-if="!collapsed" class="truncate">{{ t('运行日志') }}</span>
      </RouterLink>

      <RouterLink
        :to="{ name: 'settings' }"
        :class="[navItemClass, collapsed && 'justify-center px-0']"
        :aria-label="t('模型服务商')"
        :title="collapsed ? t('模型服务商') : undefined"
        @click="closeMobile"
      >
        <SlidersHorizontal :size="16" :stroke-width="1.7" class="flex-none" aria-hidden="true" />
        <span v-if="!collapsed" class="truncate">{{ t('模型服务商') }}</span>
        <span v-if="!collapsed" class="ml-auto rounded-md bg-secondary px-1.5 py-0.5 text-[10.5px] leading-none text-text-muted">{{ t('本地') }}</span>
      </RouterLink>
    </nav>

    <!-- Threads Section -->
    <div v-if="!collapsed" class="mt-6 flex min-h-0 flex-1 flex-col">
      <div class="mb-1.5 flex items-center justify-between px-2.5">
        <span class="flex items-center gap-1 text-[12px] font-medium text-muted-foreground">
          <span>{{ t('对话和任务') }}</span>
          <ChevronDown :size="12" class="text-text-muted" aria-hidden="true" />
        </span>
        <Button
          variant="subtle"
          size="icon"
          class="size-6"
          :class="sidebarSubtleBtn"
          :title="t('筛选对话')"
          :aria-label="t('筛选对话')"
          @click="toggleSearch"
        >
          <ListFilter :size="12" aria-hidden="true" />
        </Button>
      </div>

      <div v-if="searchOpen" class="mb-2 px-1.5">
        <input
          ref="searchInput"
          v-model="searchQuery"
          type="search"
          :placeholder="t('搜索历史对话...')"
          :aria-label="t('搜索历史对话...')"
          class="h-7 w-full rounded-[9px] border border-border bg-secondary px-2.5 text-xs text-foreground transition-colors placeholder:text-text-muted focus:border-border-strong focus:bg-card focus:outline-none"
        />
      </div>

      <div class="flex-1 overflow-y-auto px-0.5">
        <div class="mb-1 flex items-center justify-between px-2">
          <span class="text-[11px] font-medium text-text-muted">{{ t('项目任务 · Work') }}</span>
          <span class="text-[11px] text-text-muted">{{ t('1 个项目') }}</span>
        </div>

        <!-- Workspace project group -->
        <div class="mb-1.5">
          <div
            role="button"
            tabindex="0"
            class="group flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
            @click="projectCollapsed = !projectCollapsed"
            @keydown.enter="projectCollapsed = !projectCollapsed"
            @keydown.space.prevent="projectCollapsed = !projectCollapsed"
          >
            <ChevronRight v-if="projectCollapsed" :size="12" class="flex-none text-text-muted" aria-hidden="true" />
            <ChevronDown v-else :size="12" class="flex-none text-text-muted" aria-hidden="true" />
            <Folder :size="14" class="flex-none text-muted-foreground" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate text-[12.5px] font-medium text-foreground" :title="workspace">{{ projectName }}</span>
            <span class="text-[11px] text-text-muted group-hover:hidden">{{ visibleThreads.length }}</span>
            <button
              type="button"
              class="hidden size-5 flex-none items-center justify-center rounded-md bg-[var(--subtle-surface-bg)] text-muted-foreground hover:bg-[var(--subtle-surface-hover)] hover:text-foreground group-hover:flex"
              :title="t('在 {name} 中新建任务', { name: projectName })"
              :aria-label="t('在 {name} 中新建任务', { name: projectName })"
              @click.stop="handleNewChat"
            >
              <Plus :size="12" aria-hidden="true" />
            </button>
          </div>

          <div v-if="!projectCollapsed" class="ml-3.5 mt-0.5 space-y-0.5 border-l border-border pl-2">
            <template v-if="visibleThreads.length">
              <div
                v-for="item in visibleThreads"
                :key="item.id"
                class="group flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 transition-colors"
                :class="route.name === 'chat' && thread === item.id && turns.length > 0
                  ? 'bg-sidebar-accent font-medium text-foreground'
                  : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'"
                @click="deletingId === item.id ? undefined : handleOpenThread(item)"
              >
                <span class="min-w-0 flex-1 truncate text-[12.5px]" :title="formatTitle(item.title)">{{ formatTitle(item.title) }}</span>
                <template v-if="deletingId === item.id">
                  <button
                    type="button"
                    class="flex size-5 flex-none items-center justify-center rounded-md bg-danger-bg text-danger hover:brightness-95"
                    :aria-label="t('确认删除')"
                    :title="t('确认删除')"
                    :disabled="busy"
                    @click.stop="handleDeleteThread(item.id)"
                  >
                    <Check :size="11" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="flex size-5 flex-none items-center justify-center rounded-md bg-[var(--subtle-surface-bg)] text-muted-foreground hover:bg-[var(--subtle-surface-hover)] hover:text-foreground"
                    :aria-label="t('取消')"
                    :title="t('取消')"
                    @click.stop="deletingId = ''"
                  >
                    <X :size="11" aria-hidden="true" />
                  </button>
                </template>
                <button
                  v-else
                  type="button"
                  class="flex size-5 flex-none items-center justify-center rounded-md bg-[var(--subtle-surface-bg)] text-muted-foreground opacity-0 transition-opacity hover:bg-[var(--subtle-surface-hover)] hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                  :aria-label="t('删除')"
                  :title="t('删除')"
                  @click.stop="deletingId = item.id"
                >
                  <X :size="12" aria-hidden="true" />
                </button>
              </div>
            </template>
            <div v-else class="px-2 py-1 text-[12px] text-text-muted">
              {{ t(searchQuery.trim() ? '无匹配任务' : '暂无历史对话') }}
            </div>
          </div>
        </div>

        <!-- Disabled normal chat section -->
        <div class="mt-3 border-t border-border pt-2.5">
          <div class="flex items-center justify-between px-2 pb-1">
            <span class="text-[11px] font-medium text-text-muted">{{ t('普通对话') }}</span>
            <span class="rounded bg-secondary px-1.5 py-0.5 text-[10px] leading-none text-text-muted">{{ t('暂未开放') }}</span>
          </div>
          <div class="px-2 text-[11.5px] text-text-muted opacity-80">{{ t('开放后将直接平铺存放') }}</div>
        </div>
      </div>
    </div>

    <!-- Bottom Profile / Version Bar -->
    <div class="mt-auto flex items-center justify-between gap-2 border-t border-border px-1 pt-2.5" :class="{ 'justify-center px-0': collapsed }">
      <RouterLink
        :to="{ name: 'about' }"
        :class="[navItemClass, 'flex-1 py-1.5', collapsed && 'justify-center px-0']"
        :title="t('关于 Faber')"
        :aria-label="t('关于 Faber')"
        @click="closeMobile"
      >
        <span class="flex size-6 flex-none items-center justify-center rounded-full bg-primary text-background">
          <FaberMark :width="13" :height="9" />
        </span>
        <span v-if="!collapsed" class="truncate text-[12.5px]">
          <span class="text-foreground">Faber</span>
          <span v-if="shortVersion" class="text-text-muted"> · {{ shortVersion }}</span>
        </span>
        <span v-if="updater.updateAvailable.value" class="size-1.5 flex-none rounded-full bg-destructive" role="status" :aria-label="t('有新版本可更新')" />
      </RouterLink>
      <Button
        v-if="!collapsed"
        variant="subtle"
        size="icon"
        class="size-7 flex-none"
        :class="sidebarSubtleBtn"
        :title="t('切换中英文')"
        :aria-label="t('切换中英文')"
        @click="toggleLanguage"
      >
        <Languages :size="14" aria-hidden="true" />
      </Button>
    </div>
  </aside>
</template>
