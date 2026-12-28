<script setup lang="ts">
import { DialogRoot, DialogPortal, DialogOverlay, DialogContent, DialogTitle, DialogDescription } from 'reka-ui'
import { Check, ShieldCheck, X } from '@lucide/vue'
import { toolLabel } from './toolLabel'
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@/components/ui/item'
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block'
import { Button } from '@/components/ui/button'
import { t } from '@/composables/useLocale'
import type { PermissionRequestDto } from '@/types'

defineProps<{ request: PermissionRequestDto; busy: boolean; summary: string; failure: string }>()
defineEmits<{ decide: [id: string, decision: 'deny' | 'once' | 'session'] }>()
</script>

<template>
  <DialogRoot :open="true">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-[1000] bg-black/40 backdrop-blur-[2px]" />
      <DialogContent class="fixed left-1/2 top-1/2 z-[1001] max-h-[90vh] w-[min(540px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl bg-background text-foreground shadow-xl"
        @escape-key-down.prevent @interact-outside.prevent>
        <Item variant="outline" size="sm">
          <ItemMedia variant="icon">
            <ShieldCheck :size="20" class="shrink-0 text-muted-foreground" aria-hidden="true" />
          </ItemMedia>
          <ItemContent class="min-w-0">
            <DialogTitle as-child>
              <ItemTitle class="[overflow-wrap:anywhere]">{{ t('需要授权') }} · {{ toolLabel(request.tool_name) }}</ItemTitle>
            </DialogTitle>
            <DialogDescription as-child>
              <ItemDescription class="line-clamp-none text-xs [overflow-wrap:anywhere]">
                {{ request.source === 'chat' ? t('对话') : 'Runtime' }} · {{ request.tool_name }} · {{ request.permission }}
                <span v-if="request.source !== 'chat'" class="mt-1 block">
                  {{ request.client_name || request.runtime_name }} · {{ request.authentication }}
                  <span v-if="request.client_id"> · {{ request.client_id }}</span>
                </span>
              </ItemDescription>
            </DialogDescription>
          </ItemContent>
          <div class="min-w-0 w-full">
            <p class="text-xs leading-5">{{ t(request.reason) }}</p>
            <div class="mt-3 text-xs text-muted-foreground">{{ t('本次调用参数（敏感字段已脱敏）') }}</div>
            <CodeBlock size="sm" class="mt-1.5 bg-secondary">
              <CodeBlockContent wrap class="max-h-[36vh] whitespace-pre-wrap [overflow-wrap:anywhere]">{{ summary }}</CodeBlockContent>
            </CodeBlock>
            <p v-if="failure" role="alert" class="mt-2 text-xs text-destructive">{{ failure }}</p>
          </div>
          <ItemActions class="w-full flex-wrap justify-end">
            <span class="mr-auto basis-full text-xs text-muted-foreground sm:basis-auto" role="status">{{ t(busy ? '正在提交审批…' : '等待批准') }}</span>
            <Button variant="outline" size="sm" :disabled="busy" @click="$emit('decide', request.request_id, 'deny')"><X :size="14" />{{ t('拒绝') }}</Button>
            <Button size="sm" :disabled="busy" @click="$emit('decide', request.request_id, 'once')"><Check :size="14" />{{ t('仅允许本次') }}</Button>
            <Button v-if="request.can_grant_session" :aria-label="t('本次客户端会话允许')" :title="t('本次客户端会话允许')" variant="outline" size="sm" :disabled="busy" @click="$emit('decide', request.request_id, 'session')">{{ t('会话') }}</Button>
          </ItemActions>
        </Item>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
