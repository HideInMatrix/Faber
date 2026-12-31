<script setup lang="ts">
import Disclosure from '@/components/ui/workbench/Disclosure.vue'
import { CheckSquare, FolderOpen, Pencil, Plus, Search, X } from '@lucide/vue'
import { DropdownMenuItem } from 'reka-ui'
import SideDrawer from '@/components/ui/drawer/SideDrawer.vue'
import RowMenu from '@/components/ui/workbench/RowMenu.vue'
import { t } from '../../composables/useLocale'
import { onMounted, onUnmounted, ref, computed, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import PiSkillEditor from './PiSkillEditor.vue'
import McpConnectionEditor from './McpConnectionEditor.vue'
import { desktopApi, onDesktopEvent } from '../../api/desktop'
import type { PiExtensionConfigurationDto, PiExtensionsDto, PiMcpConnectionDto, PiSkillImportPreviewDto, PiSkillSourceDto } from '../../types'

const emit = defineEmits<{ changed: [] }>()
const state = ref<PiExtensionsDto | null>(null)
const busy = ref(false)
const editorError = ref('')
const fetchError = ref(false)
const form = ref<'mcp' | 'skill' | ''>('')
const editingMcp = ref<PiMcpConnectionDto | null>(null)
const skillId = ref('')
const skillPath = ref('')
const skillDescription = ref('')
const skillInstructions = ref('')
const skillMode = ref<'import' | 'create'>('import')
const skillPreview = ref<PiSkillImportPreviewDto | null>(null)
const selectedSkills = ref<string[]>([])
const replacingSkillSource = ref<string | undefined>(undefined)
const newSkillCandidates = computed(() => skillPreview.value?.candidates.filter(item => item.status === 'new') ?? [])
const skillImportCapacity = computed(() => Math.max(0, 100 - (state.value?.configuration.skills.length ?? 0) + (replacingSkillSource.value ? 1 : 0)))
watch([skillPath, skillMode], () => { skillPreview.value = null; selectedSkills.value = [] }, { flush: 'sync' })

async function refreshTools(id: string) { await action(async () => { await desktopApi.refreshPiMcp(id); toast.success(t("工具目录已刷新")) }) }
const connecting = ref(new Set<string>())
async function connect(id: string) {
  if (busy.value || connecting.value.has(id)) return
  connecting.value.add(id)
  try { await Promise.all([desktopApi.connectPiMcp(id), refresh()]); await refresh(); emit('changed') }
  catch (error) { toast.error(error instanceof Error ? error.message : String(error)); await refresh().catch(() => {}) }
  finally { connecting.value.delete(id) }
}
async function pause(id: string) { await action(async () => { await desktopApi.pausePiMcp(id) }) }
async function logout(id: string) { await action(async () => { await desktopApi.logoutPiMcp(id) }) }
async function cancelLogin(id: string) { await action(async () => { await desktopApi.cancelPiMcpLogin(id) }) }
async function oauth(id: string) {
  await action(async () => {
    const result = await desktopApi.loginPiMcp(id)
    try { await desktopApi.openAuthorizationUrl(result.url) }
    catch (error) { await desktopApi.cancelPiMcpLogin(id); throw error }
    toast.success(t("请在浏览器完成授权，然后连接服务。"))
  })
}
const fieldClass = 'min-h-9 w-full min-w-0 rounded-[10px] border border-border bg-secondary px-3 text-sm text-foreground transition-colors placeholder:text-text-muted focus:border-border-strong focus:bg-card focus:outline-none disabled:cursor-not-allowed disabled:opacity-55'
const listMessage = (empty: string) => t(fetchError.value ? '读取扩展失败，请刷新重试。' : state.value ? empty : '加载中')

function connectionBadgeVariant(id: string): 'default' | 'success' | 'warning' | 'danger' {
  const status = state.value?.mcp_status?.[id]
  if (status?.oauth === 'pending') return 'warning'
  if (status?.oauth === 'failed' || ['test_failed', 'error', 'disconnected'].includes(status?.status ?? '')) return 'danger'
  if (['connecting', 'reconnecting'].includes(status?.status ?? '')) return 'warning'
  if (['connected', 'tested'].includes(status?.status ?? '')) return 'success'
  return 'default'
}
function connectionStatus(id: string) {
  const status = state.value?.mcp_status?.[id]
  if (status?.oauth === 'pending') return t('待授权')
  if (status?.oauth === 'failed') return t('授权失败')
  return t(({ idle: '待按需启动', paused: '已暂停', stopped: '未连接', connecting: '连接中', reconnecting: '正在重连', connected: '已连接', disconnected: '连接已断开', tested: '测试通过', test_failed: '测试失败', error: '连接失败' } as Record<string, string>)[status?.status ?? 'stopped'] ?? '未连接')
}

let refreshVersion = 0
async function refresh() {
  const version = ++refreshVersion
  try {
    const result = await desktopApi.piExtensions()
    if (version !== refreshVersion) return
    state.value = result
    fetchError.value = false
  } catch (error) {
    if (version !== refreshVersion) return
    fetchError.value = true
    throw error
  }
}
async function action(work: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  editorError.value = ''
  try { await work(); await refresh(); emit('changed') }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (form.value === 'skill') editorError.value = message
    else toast.error(message)
  }
  finally { busy.value = false }
}
async function save(configuration: PiExtensionConfigurationDto) {
  await desktopApi.configurePiExtensions(configuration)
  toast.success(t("扩展配置已保存。"))
}
function editConnection(connection?: PiMcpConnectionDto) {
  editingMcp.value = connection ? JSON.parse(JSON.stringify(connection)) as PiMcpConnectionDto : null
  form.value = 'mcp'
}
async function mcpSaved() { form.value = ''; await refresh(); emit('changed') }
async function saveSkill() {
  await action(async () => {
    const id = skillId.value.trim()
    if (skillMode.value === 'create') await desktopApi.createPiSkill(id, skillDescription.value, skillInstructions.value)
    else {
      if (!skillPreview.value || !selectedSkills.value.length) throw new Error(t("请先扫描目录并选择要添加的 Skill。"))
      const count = await desktopApi.importPiSkills(skillPreview.value.path, selectedSkills.value, replacingSkillSource.value)
      toast.success(t("已添加 {value0} 个 Skill。", { value0: count }))
    }
    if (skillMode.value === 'create') toast.success(t("Skill 已添加。"))
    form.value = ''
  })
}
function openSkillImport(source?: PiSkillSourceDto) {
  editorError.value = ''
  replacingSkillSource.value = source?.id
  skillMode.value = 'import'
  skillPath.value = source?.path ?? ''
  skillPreview.value = null
  selectedSkills.value = []
  form.value = 'skill'
  if (source) void scanSkills()
}
async function scanSkills() {
  await action(async () => {
    skillPreview.value = null
    selectedSkills.value = []
    skillPreview.value = await desktopApi.previewPiSkillImport(skillPath.value.trim(), replacingSkillSource.value)
    selectAllSkills()
  })
}
function selectAllSkills() {
  selectedSkills.value = newSkillCandidates.value.slice(0, skillImportCapacity.value).map(item => item.path)
}
async function chooseSkillPath() {
  await action(async () => { const selected = await desktopApi.chooseWorkspace(skillPath.value); if (selected) skillPath.value = selected })
}
async function changeEnabled(kind: 'mcp' | 'skills', id: string, enabled: boolean) {
  await action(async () => {
    const configuration = state.value!.configuration
    await save({ ...configuration, [kind]: configuration[kind].map(item => item.id === id ? { ...item, enabled } : item) })
  })
}
async function remove(kind: 'mcp' | 'skills', id: string) {
  await action(async () => {
    const configuration = state.value!.configuration
    await save({ ...configuration, [kind]: configuration[kind].filter(item => item.id !== id) })
  })
}

let unsubscribe: () => void
onMounted(() => {
  void refresh().catch(error => toast.error(error instanceof Error ? error.message : String(error)))
  unsubscribe = onDesktopEvent('plugins', () => { if (!busy.value) void refresh().catch(() => {}) })
})
onUnmounted(() => unsubscribe?.())
defineExpose({ refresh: () => action(async () => {}) })
</script>

<template>
  <div class="space-y-6">
    <!-- MCP Plugins Card -->
    <Card as="section" class="overflow-hidden">
      <div class="flex items-center justify-between border-b border-border px-6 py-4">
        <h2 class="m-0 font-serif text-[17px] leading-[1.4] font-medium text-foreground">{{ t('插件') }}</h2>
        <Button variant="secondary" size="sm" :aria-label="t('添加 MCP 服务')" :disabled="busy || !state" @click="editConnection()">
          <Plus :size="14" aria-hidden="true" />{{ t('添加插件') }}
        </Button>
      </div>

      <div class="divide-y divide-border">
        <div v-if="!state?.configuration.mcp.length" class="px-6 py-8 text-center text-xs text-text-muted" role="status">
          {{ listMessage('暂无外部 MCP 服务') }}
        </div>
        <div
          v-for="connection in state?.configuration.mcp ?? []"
          :key="connection.id"
          class="flex cursor-pointer flex-wrap items-center justify-between gap-4 px-6 py-4 transition-colors hover:bg-black/[0.015] dark:hover:bg-white/[0.02]"
          @click="editConnection(connection)"
        >
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-sm font-medium text-foreground">{{ connection.name }}</span>
              <span class="rounded bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">{{ connection.transport }}</span>
              <Badge :variant="connectionBadgeVariant(connection.id)">{{ connectionStatus(connection.id) }}</Badge>
              <Badge v-if="connection.auth === 'oauth'">{{ t(state?.mcp_status?.[connection.id]?.oauth === 'authorized' ? '已授权' : '需要授权') }}</Badge>
              <span v-if="['connected','tested'].includes(state?.mcp_status?.[connection.id]?.status ?? '')" class="text-[11px] text-text-muted">
                {{ t('{value0} 个工具', { value0: state?.mcp_status?.[connection.id]?.toolCount ?? 0 }) }}
              </span>
            </div>
            <p class="mt-0.5 truncate text-xs text-muted-foreground" :title="connection.description || connection.url || connection.command">
              {{ connection.description || connection.url || connection.command }}
            </p>
            <p v-if="state?.mcp_status?.[connection.id]?.message" class="mt-0.5 text-xs text-text-muted [overflow-wrap:anywhere]">
              {{ state.mcp_status[connection.id]?.message }}
            </p>
          </div>

          <div class="flex items-center gap-1.5" @click.stop>
            <Button variant="subtle" size="icon" class="size-8" :title="t('编辑插件')" :aria-label="t('编辑插件')" :disabled="busy" @click="editConnection(connection)">
              <Pencil :size="14" aria-hidden="true" />
            </Button>
            <RowMenu :label="t('{name}的操作', { name: connection.name })">
              <template v-if="connection.enabled">
                <DropdownMenuItem v-if="state?.host_active && state.mcp_status?.[connection.id]?.status === 'connected'" :disabled="busy" @select="refreshTools(connection.id)">{{ t('刷新工具') }}</DropdownMenuItem>
                <DropdownMenuItem v-else-if="!['connecting','reconnecting'].includes(state?.mcp_status?.[connection.id]?.status ?? '')" :disabled="busy || connecting.has(connection.id) || (connection.auth === 'oauth' && state?.mcp_status?.[connection.id]?.oauth !== 'authorized')" @select="connect(connection.id)">{{ state?.mcp_status?.[connection.id]?.status === 'paused' ? t('恢复连接') : t('连接服务') }}</DropdownMenuItem>
                <DropdownMenuItem v-if="connecting.has(connection.id) || ['connected','connecting','reconnecting'].includes(state?.mcp_status?.[connection.id]?.status ?? '')" :disabled="busy" @select="pause(connection.id)">{{ t('暂停服务') }}</DropdownMenuItem>
              </template>
              <template v-if="connection.auth === 'oauth'">
                <DropdownMenuItem :disabled="busy" @select="oauth(connection.id)">{{ t("授权登录") }}</DropdownMenuItem>
                <DropdownMenuItem :disabled="busy" @select="logout(connection.id)">{{ t("注销") }}</DropdownMenuItem>
                <DropdownMenuItem v-if="state?.mcp_status?.[connection.id]?.oauth === 'pending'" :disabled="busy" @select="cancelLogin(connection.id)">{{ t("取消授权") }}</DropdownMenuItem>
              </template>
              <DropdownMenuItem :disabled="busy" @select="editConnection(connection)">{{ t("编辑") }}</DropdownMenuItem>
              <DropdownMenuItem :disabled="busy" @select="remove('mcp', connection.id)">{{ t("移除") }}</DropdownMenuItem>
            </RowMenu>
            <Switch
              :model-value="connection.enabled"
              :disabled="busy"
              class="ml-1"
              :aria-label="t('启停 MCP {value0}', { value0: connection.name })"
              @update:model-value="value => changeEnabled('mcp', connection.id, value)"
            />
          </div>
        </div>
      </div>
    </Card>

    <!-- Skills Card -->
    <Card as="section" class="overflow-hidden">
      <div class="flex items-center justify-between border-b border-border px-6 py-4">
        <h2 class="m-0 font-serif text-[17px] leading-[1.4] font-medium text-foreground">{{ t('技能') }}</h2>
        <Button variant="secondary" size="sm" :aria-label="t('添加 Skill')" :disabled="busy || !state" @click="openSkillImport()">
          <Plus :size="14" aria-hidden="true" />{{ t('添加技能') }}
        </Button>
      </div>

      <div class="divide-y divide-border">
        <div v-if="!state?.configuration.skills.length" class="px-6 py-8 text-center text-xs text-text-muted" role="status">
          {{ listMessage('暂无 Skills') }}
        </div>
        <div
          v-for="source in state?.configuration.skills ?? []"
          :key="source.id"
          class="flex items-center justify-between gap-4 px-6 py-3.5"
        >
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <span class="text-sm font-medium text-foreground">{{ source.id }}</span>
              <Badge :variant="source.enabled ? 'success' : 'default'">{{ t(source.enabled ? '已启用' : '已停用') }}</Badge>
            </div>
            <div class="mt-0.5 truncate font-mono text-xs text-text-muted" :title="source.path">{{ source.path }}</div>
          </div>
          <div class="flex items-center gap-1.5">
            <RowMenu :label="t('{name}的操作', { name: source.id })">
              <DropdownMenuItem v-if="!source.path.toLowerCase().endsWith('.md')" :disabled="busy" @select="openSkillImport(source)">{{ t('拆分目录') }}</DropdownMenuItem>
              <DropdownMenuItem :disabled="busy" @select="remove('skills', source.id)">{{ t('移除引用') }}</DropdownMenuItem>
            </RowMenu>
            <Switch
              :model-value="source.enabled"
              :disabled="busy"
              class="ml-1"
              :aria-label="t('启停 Skill 来源 {value0}', { value0: source.id })"
              @update:model-value="value => changeEnabled('skills', source.id, value)"
            />
          </div>
        </div>
      </div>
    </Card>

    <Card v-if="state?.skill_diagnostics?.length" class="p-5 text-xs" role="status">
      <h3 class="m-0 font-medium text-foreground">{{ t("Skill 导入警告（不阻止其他文档加载）") }}</h3>
      <div v-for="diagnostic in state.skill_diagnostics" :key="`${diagnostic.path}:${diagnostic.message}`" class="mt-2 break-all text-muted-foreground">
        <div>{{ diagnostic.path }}</div><div>{{ diagnostic.message }}</div>
      </div>
    </Card>

    <PiSkillEditor v-if="state && state.configuration.skills.length" :key="JSON.stringify(state.configuration.skills)" @changed="emit('changed')" />

    <McpConnectionEditor v-if="form === 'mcp'" :key="editingMcp?.id || 'new'" :connection="editingMcp" :connections="state?.configuration.mcp ?? []" :locked="busy" @saved="mcpSaved" @cancel="form = ''" />

    <SideDrawer v-if="form === 'skill'" :title="t('添加 Skill')" :busy="busy" @close="form = ''">
      <fieldset :disabled="busy || !state" class="space-y-5 disabled:opacity-60">
        <div class="inline-flex gap-0.5 rounded-[9px] border border-border bg-secondary p-0.5" role="group" :aria-label="t('方式')">
          <label class="relative inline-flex min-h-[30px] cursor-pointer items-center rounded-[7px] px-3 py-1 text-[12.5px] font-medium text-muted-foreground has-[input:checked]:bg-card has-[input:checked]:text-foreground has-[input:checked]:shadow-[0_1px_2px_rgba(0,0,0,0.07)] has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-1 has-[input:focus-visible]:outline-ring"><input v-model="skillMode" class="sr-only" type="radio" name="skill-mode" value="import" :disabled="Boolean(replacingSkillSource)" />{{ t('导入本地') }}</label>
          <label class="relative inline-flex min-h-[30px] cursor-pointer items-center rounded-[7px] px-3 py-1 text-[12.5px] font-medium text-muted-foreground has-[input:checked]:bg-card has-[input:checked]:text-foreground has-[input:checked]:shadow-[0_1px_2px_rgba(0,0,0,0.07)] has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-1 has-[input:focus-visible]:outline-ring"><input v-model="skillMode" class="sr-only" type="radio" name="skill-mode" value="create" :disabled="Boolean(replacingSkillSource)" />{{ t('新建 Skill') }}</label>
        </div>
        <div v-if="skillMode === 'import'">
          <div class="grid gap-2">
            <label for="skill-import-path" class="text-xs font-medium text-muted-foreground">{{ t('Skill 路径') }}</label>
            <div class="flex items-center gap-2">
              <input id="skill-import-path" v-model="skillPath" :class="fieldClass" class="min-w-0 flex-1 font-mono text-xs" :placeholder="t('输入目录或 SKILL.md 的绝对路径')" aria-describedby="skill-import-path-hint" />
              <Button variant="secondary" size="sm" class="flex-none" @click="chooseSkillPath" :aria-label="t('选择目录')"><FolderOpen :size="14" aria-hidden="true" />{{ t('选择') }}</Button>
              <Button variant="secondary" size="sm" class="flex-none" :disabled="!skillPath.trim()" @click="scanSkills" :aria-label="t('扫描目录')"><Search :size="14" aria-hidden="true" />{{ t('扫描') }}</Button>
            </div>
            <p id="skill-import-path-hint" class="text-xs text-text-muted">{{ t('仅引用原目录，不复制或删除文件。') }}</p>
          </div>
          <p v-if="replacingSkillSource" class="mt-2 text-xs text-muted-foreground">{{ t("替换目录后，仅加载选中的 Skill。") }}</p>
          <div v-if="skillPreview" class="mt-3 overflow-hidden rounded-xl border border-border bg-card">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary px-3 py-2 text-xs">
              <span role="status">{{ t("发现 {value0} 个 Skill，已选择 {value1} 个。", { value0: skillPreview.candidates.length, value1: selectedSkills.length }) }}</span>
              <div class="flex gap-1.5">
                <Button size="sm" variant="ghost" @click="selectAllSkills" :aria-label="t('全选可添加项')"><CheckSquare :size="13" aria-hidden="true" />{{ t('全选') }}</Button>
                <Button size="sm" variant="ghost" @click="selectedSkills = []" :aria-label="t('取消全选')"><X :size="13" aria-hidden="true" />{{ t('取消') }}</Button>
              </div>
            </div>
            <p v-if="!skillPreview.candidates.length" class="p-3 text-xs text-muted-foreground">{{ t("未发现可加载的 Skill，请检查 SKILL.md 和描述字段。") }}</p>
            <p v-if="newSkillCandidates.length > skillImportCapacity" class="p-3 text-xs text-muted-foreground">{{ t("最多保留 100 个独立配置，本次还能添加 {value0} 个。", { value0: skillImportCapacity }) }}</p>
            <div class="max-h-80 divide-y divide-border overflow-y-auto">
              <label v-for="candidate in skillPreview.candidates" :key="candidate.path" class="flex min-h-14 items-start gap-3 p-3 text-xs">
                <input v-model="selectedSkills" type="checkbox" :value="candidate.path" :aria-label="t('选择 Skill {value0}', { value0: candidate.id })" :disabled="candidate.status !== 'new' || (!selectedSkills.includes(candidate.path) && selectedSkills.length >= skillImportCapacity)" />
                <div class="min-w-0 flex-1 space-y-1">
                  <div class="font-medium">{{ candidate.id }} <span class="font-normal text-muted-foreground">{{ candidate.name }}</span></div>
                  <div v-if="candidate.status !== 'new'" class="text-muted-foreground">{{ candidate.status === 'existing' ? t('已配置，跳过（含已停用的配置）') : t('Skill 名称冲突，不能重复添加') }}</div>
                  <div class="text-muted-foreground">{{ candidate.description }}</div>
                  <div class="break-all font-mono text-[11px] text-text-muted">{{ candidate.path }}</div>
                  <div v-for="warning in candidate.warnings" :key="warning" class="text-muted-foreground">{{ warning }}</div>
                </div>
              </label>
            </div>
            <Disclosure v-if="skillPreview.diagnostics.length" class="px-3 pb-3 text-xs text-muted-foreground" :title="t('扫描警告')">
              <div v-for="item in skillPreview.diagnostics" :key="`${item.path}:${item.message}`" class="mt-2 break-all">{{ item.path }} · {{ item.message }}</div>
            </Disclosure>
          </div>
        </div>
        <template v-else>
          <label class="grid gap-1.5 text-xs text-muted-foreground">{{ t("来源 ID") }}<input v-model="skillId" :class="fieldClass" maxlength="64" placeholder="my-skill" /></label>
          <label class="grid gap-1.5 text-xs text-muted-foreground">{{ t("描述") }}<input v-model="skillDescription" :class="fieldClass" /></label>
          <label class="grid gap-1.5 text-xs text-muted-foreground">{{ t("方法说明") }}<textarea v-model="skillInstructions" :class="[fieldClass, 'min-h-32 py-2']" /></label>
        </template>
      </fieldset>
      <p v-if="editorError" role="alert" class="mt-4 whitespace-pre-wrap rounded-xl bg-danger-bg p-3 text-xs text-danger">{{ editorError }}</p>
      <template #footer="{ dismiss, closing }">
        <Button variant="subtle" size="sm" :disabled="busy || closing" @click="dismiss" :aria-label="t('取消')">{{ t('取消') }}</Button>
        <Button size="sm" :disabled="closing || busy || !state || (skillMode === 'import' && (!skillPreview || !selectedSkills.length))" @click="saveSkill"><Plus :size="14" />{{ t(busy ? '处理' : '添加') }}</Button>
      </template>
    </SideDrawer>
  </div>
</template>
