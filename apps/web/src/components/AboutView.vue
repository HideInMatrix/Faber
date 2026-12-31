<script setup lang="ts">
import Disclosure from '@/components/ui/workbench/Disclosure.vue'
import { RefreshCw, Download, Save, RotateCcw, LoaderCircle } from '@lucide/vue'
import { dateLocale, t } from '../composables/useLocale'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import FaberMark from '@/components/FaberMark.vue'
import type { UpdateState } from '../api/updateController'

const prefix = defineModel<string>('prefix', { required: true })
defineProps<{ version: string; update: UpdateState; native: boolean; busy: boolean; progress: number | null }>()
defineEmits<{ check: []; install: []; restart: []; savePrefix: [] }>()
</script>

<template>
  <section class="mx-auto max-w-[780px] space-y-6 px-4 pb-10 pt-6 sm:px-8">
    <!-- Hero Identity Card -->
    <Card class="flex flex-wrap items-center justify-between gap-4 p-6">
      <div class="flex items-center gap-4">
        <div class="inline-flex h-12 w-12 flex-none items-center justify-center rounded-2xl border border-border bg-secondary text-foreground">
          <FaberMark :width="28" :height="20" />
        </div>
        <div>
          <h2 class="m-0 font-serif text-xl font-medium text-foreground">Faber</h2>
          <p class="mt-0.5 font-mono text-xs text-text-muted tabular-nums">{{ t('版本 {version}', { version: version || '—' }) }}</p>
        </div>
      </div>
      <Badge v-if="native && update.phase === 'current'" variant="success" role="status">{{ t('当前已是最新正式版') }}</Badge>
      <Badge v-else-if="native && update.phase === 'available' && update.version" variant="warning" role="status">{{ t('新版本：') }}{{ update.version }}</Badge>
      <Badge v-else-if="native && update.phase === 'installed'" variant="success" role="status">{{ t('已就绪 · 待重启') }}</Badge>
    </Card>

    <!-- Software Update Card -->
    <Card as="section" v-if="native" class="space-y-4 p-6">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3.5">
        <h3 class="m-0 font-serif text-[16px] font-medium text-foreground">{{ t('软件更新') }}</h3>
        <div class="flex flex-wrap items-center gap-2">
          <Button
            v-if="update.phase !== 'installed'"
            size="sm"
            :variant="update.version && ['available', 'error'].includes(update.phase) ? 'secondary' : 'default'"
            :disabled="busy"
            @click="$emit('check')"
          >
            <RefreshCw :size="13" :class="{ 'animate-spin': update.phase === 'checking' }" aria-hidden="true" />
            {{ update.phase === 'checking' ? t('检查中') : t('检查') }}
          </Button>
          <Button
            v-if="update.version && ['available', 'error'].includes(update.phase)"
            size="sm"
            :disabled="busy"
            @click="$emit('install')"
          >
            <Download :size="13" aria-hidden="true" />
            {{ update.phase === 'error' ? t('重试') : t('更新') }}
          </Button>
          <Button v-if="update.phase === 'installed'" size="sm" @click="$emit('restart')">
            <RotateCcw :size="13" aria-hidden="true" />{{ t('重启') }}
          </Button>
        </div>
      </div>

      <div class="space-y-3 text-xs" aria-live="polite">
        <div v-if="update.lastCheckedAt" class="flex items-center justify-between text-muted-foreground">
          <span class="text-text-muted">{{ t('上次检查') }}</span>
          <span class="font-mono tabular-nums">{{ new Date(update.lastCheckedAt).toLocaleString(dateLocale) }}</span>
        </div>
        <p v-if="update.phase === 'checking'" class="flex items-center gap-1.5 text-muted-foreground">
          <LoaderCircle :size="13" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
          {{ t('正在检查更新') }}
        </p>
        <div v-if="update.phase === 'downloading'" class="space-y-1.5">
          <div class="flex items-center justify-between text-muted-foreground">
            <span>{{ t('正在下载并验证签名：') }}</span>
            <span class="font-mono tabular-nums">{{ progress === null ? `${Math.round(update.downloaded / 1024)} KB` : `${progress}%` }}</span>
          </div>
          <div v-if="progress !== null" class="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
            <div class="h-full rounded-full bg-primary transition-all" :style="{ width: `${progress}%` }" />
          </div>
        </div>
        <p v-if="update.phase === 'installing'" class="flex items-center gap-1.5 text-muted-foreground">
          <LoaderCircle :size="13" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
          {{ t('正在停止 Runtime / Tunnel 并安装更新') }}
        </p>
        <p v-if="update.phase === 'installed'" class="text-success">{{ t('更新已安装，重启应用后生效。') }}</p>
        <p v-if="update.error" role="alert" class="whitespace-pre-wrap text-danger [overflow-wrap:anywhere]">{{ t('更新失败：') }}{{ update.error }}</p>
        <div v-if="update.notes" class="rounded-xl bg-secondary px-3.5 py-1.5">
          <Disclosure :title="update.version ? `${t('版本说明')} · v${update.version}` : t('版本说明')">
            <pre class="max-h-48 overflow-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-muted-foreground">{{ update.notes }}</pre>
          </Disclosure>
        </div>
      </div>
    </Card>
    <p v-else class="px-1 text-xs text-muted-foreground">{{ t('当前平台请从发布页面下载并安装更新。') }}</p>

    <!-- Built-in Network Components Card -->
    <Card as="section" class="p-6">
      <h3 class="m-0 mb-3.5 font-serif text-[16px] font-medium text-foreground">{{ t('内置网络组件') }}</h3>
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <slot name="components" />
      </div>
    </Card>

    <!-- Download Settings Card -->
    <Card as="section" v-if="native" class="p-6">
      <h3 class="m-0 mb-2 font-serif text-[16px] font-medium text-foreground">{{ t('下载设置') }}</h3>
      <label for="download-prefix" class="mb-2 block text-xs text-muted-foreground">{{ t('GitHub 下载加速前缀') }}</label>
      <div class="flex gap-2">
        <input
          id="download-prefix"
          v-model="prefix"
          :disabled="busy || update.phase === 'installed'"
          :placeholder="t('留空则直连 GitHub')"
          class="h-9 min-w-0 flex-1 rounded-[10px] border border-border bg-secondary px-3 text-xs text-foreground transition-colors placeholder:text-text-muted focus:border-border-strong focus:bg-card focus:outline-none disabled:cursor-not-allowed disabled:opacity-55"
        />
        <Button variant="secondary" size="sm" class="h-9 px-4" :disabled="busy || update.phase === 'installed'" @click="$emit('savePrefix')">
          <Save :size="13" aria-hidden="true" />{{ t('保存') }}
        </Button>
      </div>
    </Card>

    <p class="px-1 text-xs text-text-muted">Copyright © micromatrix.org</p>
  </section>
</template>
