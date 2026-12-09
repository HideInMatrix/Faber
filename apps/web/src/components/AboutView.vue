<script setup lang="ts">
import { RefreshCw, Download, Save, RotateCcw } from '@lucide/vue'
import { dateLocale, t } from '../composables/useLocale'
import { Button } from '@/components/ui/button'
import type { UpdateState } from '../api/updateController'

const prefix = defineModel<string>('prefix', { required: true })
defineProps<{ version: string; update: UpdateState; native: boolean; busy: boolean; progress: number | null }>()
defineEmits<{ check: []; install: []; restart: []; savePrefix: [] }>()
</script>

<template>
  <section class="w-full max-w-[760px]">
    <header class="qc-page-head"><h1 class="qc-page-title">{{ t('关于') }}</h1></header>
    <div class="qc-panel flex flex-wrap items-center gap-4 p-6">
      <div class="qc-logo size-12 rounded-xl"><img src="/workbench-mark.svg" alt="" /></div>
      <div class="min-w-0 flex-1">
        <h2 class="qc-section-title">Faber</h2>
        <p class="text-xs text-muted-foreground tabular-nums">{{ t('版本 {version}', { version: version || '—' }) }}</p>
      </div>
      <span v-if="native && update.phase === 'current'" class="qc-badge" data-tone="success" role="status">{{ t('当前已是最新正式版。') }}</span>
      <span v-else-if="native && update.phase === 'available' && update.version" class="qc-badge" data-tone="warning" role="status">{{ t('新版本：') }} {{ update.version }}</span>
    </div>
    <template v-if="native">
      <section class="mt-8">
        <header class="qc-section-head qc-rule-head flex-wrap">
          <h2 class="qc-section-title">{{ t('软件更新') }}</h2>
          <div class="flex flex-wrap gap-2">
            <Button v-if="update.phase !== 'installed'" :variant="update.version && ['available', 'error'].includes(update.phase) ? 'outline' : 'default'" :disabled="busy" @click="$emit('check')"><RefreshCw :size="16" aria-hidden="true" />{{ t('检查') }}</Button>
            <Button v-if="update.version && ['available', 'error'].includes(update.phase)" :disabled="busy" @click="$emit('install')"><Download :size="16" />{{ update.phase === 'error' ? t('重试') : t('更新') }}</Button>
            <Button v-if="update.phase === 'installed'" @click="$emit('restart')"><RotateCcw :size="16" />{{ t('重启') }}</Button>
          </div>
        </header>
        <div class="space-y-3 text-sm" aria-live="polite">
          <p v-if="update.lastCheckedAt" class="flex flex-wrap justify-between gap-2 border-b border-border pb-3"><span class="text-muted-foreground">{{ t('上次检查：') }}</span><span class="tabular-nums">{{ new Date(update.lastCheckedAt).toLocaleString(dateLocale) }}</span></p>
          <p v-if="update.phase === 'checking'">{{ t('正在检查更新…') }}</p>
          <p v-if="update.phase === 'downloading'">{{ t('正在下载并验证签名：') }}{{ progress === null ? `${Math.round(update.downloaded / 1024)} KB` : `${progress}%` }}</p>
          <p v-if="update.phase === 'installing'">{{ t('正在停止 Runtime / Tunnel 并安装更新…') }}</p>
          <p v-if="update.phase === 'installed'">{{ t('更新已安装，重启应用后生效。') }}</p>
          <p v-if="update.error" role="alert" class="whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]">{{ t('更新失败：') }}{{ update.error }}</p>
          <p v-if="update.version && update.phase !== 'current'" class="max-w-[65ch] text-xs leading-5 text-muted-foreground">{{ t('点击更新后，下载及签名验证成功才停止 Runtime 与 Tunnel，再安装并重启。请先保存工作；系统授权仍须完成，重启后需手动启动 Runtime。') }}</p>
          <details v-if="update.notes" class="qc-fold"><summary>{{ t('版本说明') }}</summary><pre class="max-h-48 overflow-auto whitespace-pre-wrap font-sans text-xs">{{ update.notes }}</pre></details>
        </div>
      </section>
      <section class="mt-8">
        <h2 class="qc-section-title qc-rule-head">{{ t('下载设置') }}</h2>
        <label for="download-prefix" class="block text-xs font-medium text-muted-foreground">{{ t('GitHub 下载加速前缀') }}</label>
        <div class="mt-2 flex flex-wrap gap-2">
          <input id="download-prefix" v-model="prefix" :disabled="busy || update.phase === 'installed'" :placeholder="t('留空则直连 GitHub')" class="min-h-9 min-w-0 flex-1 basis-48 rounded-lg border border-input bg-background px-3 text-sm" />
          <Button variant="outline" :disabled="busy || update.phase === 'installed'" @click="$emit('savePrefix')"><Save :size="16" />{{ t('保存') }}</Button>
        </div>
      </section>
    </template>
    <p v-else class="mt-6 text-sm text-muted-foreground">{{ t('当前平台请从发布页面下载并安装更新。') }}</p>
    <slot name="components" />
    <small class="mt-8 block text-xs text-muted-foreground">Copyright © micromatrix.org</small>
  </section>
</template>
