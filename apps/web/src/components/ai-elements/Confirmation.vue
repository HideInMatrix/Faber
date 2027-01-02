<script setup lang="ts">
import { DialogRoot, DialogPortal, DialogOverlay, DialogContent, DialogTitle, DialogDescription } from 'reka-ui'
import { LoaderCircle, Terminal } from '@lucide/vue'
import { toolLabel } from './toolLabel'
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { t } from '@/composables/useLocale'
import type { PermissionRequestDto } from '@/types'

defineProps<
  | { inline: true; request?: never; busy?: boolean; summary: string; failure?: string }
  | { inline?: false; request: PermissionRequestDto; busy: boolean; summary: string; failure: string }
>()
defineEmits<{ decide: [id: string, decision: 'deny' | 'once' | 'session'] }>()
</script>

<template>
  <Card v-if="inline" role="group" :aria-label="summary" :aria-busy="busy"
    class="max-h-[55vh] overflow-y-auto p-4 text-sm text-foreground">
    <div aria-live="polite" class="font-medium">{{ summary }}</div>
    <div class="mt-1 text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]"><slot /></div>
    <p v-if="failure" role="alert" class="mt-2 text-xs text-danger [overflow-wrap:anywhere]">{{ failure }}</p>
    <div class="mt-3 flex flex-wrap items-center gap-2"><slot name="actions" /></div>
  </Card>
  <DialogRoot v-else-if="request" :open="true">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-[1000] bg-[rgba(18,18,17,0.36)] backdrop-blur-[2px]" />
      <DialogContent
        as-child
        @escape-key-down.prevent
        @interact-outside.prevent
      >
        <Card class="fixed left-1/2 top-1/2 z-[1001] max-h-[90vh] w-[min(460px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto p-5 text-foreground shadow-2xl">
          <div class="flex items-center gap-3">
            <div class="flex h-9 w-9 flex-none items-center justify-center rounded-xl border border-border bg-secondary text-foreground">
              <Terminal :size="16" aria-hidden="true" />
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <DialogTitle class="m-0 font-serif text-[16px] font-medium text-foreground [overflow-wrap:anywhere]">
                  {{ t('需要授权') }} · {{ toolLabel(request.tool_name) }}
                </DialogTitle>
                <Badge class="rounded-md px-1.5 font-mono text-[11px]">{{ request.tool_name }}</Badge>
              </div>
              <DialogDescription class="mt-0.5 truncate font-mono text-[11.5px] text-text-muted">
                {{ request.source === 'chat' ? t('对话') : 'Runtime' }} · {{ request.permission }}
                <template v-if="request.source !== 'chat'">
                  · {{ request.client_name || request.runtime_name }} · {{ request.authentication }}
                  <template v-if="request.client_id"> · {{ request.client_id }}</template>
                </template>
              </DialogDescription>
            </div>
          </div>

          <p class="mt-3 text-xs leading-relaxed text-muted-foreground">{{ t(request.reason) }}</p>

          <div class="mt-3 text-[11px] text-text-muted">{{ t('本次调用参数（敏感字段已脱敏）') }}</div>
          <CodeBlock size="sm" class="mt-1.5 rounded-xl border border-border bg-[oklch(var(--qc-chat-tool))]">
            <CodeBlockContent wrap class="max-h-[36vh] whitespace-pre-wrap p-3 font-mono text-[12.5px] leading-relaxed text-foreground [overflow-wrap:anywhere]">{{ summary }}</CodeBlockContent>
          </CodeBlock>

          <p v-if="failure" role="alert" class="mt-2.5 text-xs text-danger">{{ failure }}</p>

          <div class="mt-4 flex flex-wrap items-center justify-end gap-2">
            <span class="mr-auto inline-flex items-center gap-1.5 text-[11px] text-text-muted" role="status">
              <LoaderCircle v-if="busy" :size="12" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              {{ t(busy ? '正在提交审批' : '等待批准') }}
            </span>
            <Button variant="destructive" size="sm" :disabled="busy" @click="$emit('decide', request.request_id, 'deny')">{{ t('拒绝') }}</Button>
            <Button
              v-if="request.can_grant_session"
              variant="secondary"
              size="sm"
              :aria-label="t('本次客户端会话允许')"
              :title="t('本次客户端会话允许')"
              :disabled="busy"
              @click="$emit('decide', request.request_id, 'session')"
            >{{ t('本会话允许') }}</Button>
            <Button size="sm" :disabled="busy" @click="$emit('decide', request.request_id, 'once')">{{ t('允许') }}</Button>
          </div>
        </Card>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
