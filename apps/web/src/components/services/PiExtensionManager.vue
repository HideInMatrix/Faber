<script setup lang="ts">
import { CheckSquare, FolderOpen, Link2, Plus, Search, Sparkles, X } from '@lucide/vue'
import { DropdownMenuItem } from 'reka-ui'
import SideDrawer from '@/components/ui/drawer/SideDrawer.vue'
import ListSection from '@/components/ui/workbench/ListSection.vue'
import RowMenu from '@/components/ui/workbench/RowMenu.vue'
import { t } from '../../composables/useLocale'

import { onMounted, onUnmounted, ref, computed, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import PiSkillEditor from './PiSkillEditor.vue'
import McpConnectionEditor from './McpConnectionEditor.vue'
import { desktopApi } from '../../api/desktop'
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
    toast.success(t("请在浏览器完成授权；授权完成后点击 Runtime 启动。"))
  })
}
const fieldClass = 'min-h-9 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm disabled:opacity-50'
const listMessage = (empty: string) => t(fetchError.value ? '读取扩展失败，请刷新重试。' : state.value ? empty : '加载中')
function connectionTone(id: string) {
  const status = state.value?.mcp_status?.[id]
  if (status?.oauth === 'pending') return 'warning'
  if (status?.oauth === 'failed' || ['test_failed', 'error', 'disconnected'].includes(status?.status ?? '')) return 'danger'
  if (['connecting', 'reconnecting'].includes(status?.status ?? '')) return 'warning'
  if (['connected', 'tested'].includes(status?.status ?? '')) return 'success'
}
function connectionStatus(id: string) {
  const status = state.value?.mcp_status?.[id]
  if (status?.oauth === 'pending') return t('待授权')
  if (status?.oauth === 'failed') return t('授权失败')
  return t(({ idle: '待按需启动', paused: '已暂停', stopped: '未连接', connecting: '连接中', reconnecting: '正在重连', connected: '已连接', disconnected: '连接已断开', tested: '测试通过', test_failed: '测试失败', error: '连接失败' } as Record<string,string>)[status?.status ?? 'stopped'] ?? '未连接')
}

async function refresh() {
  try { state.value = await desktopApi.piExtensions(); fetchError.value = false }
  catch (error) { fetchError.value = true; throw error }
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
  toast.success(t("Pi 扩展配置已保存；点击 Runtime 启动后加载。"))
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
      toast.success(t("已添加 {value0} 个独立 Skill 配置；下次启动 Runtime 加载。", { value0: count }))
    }
    if (skillMode.value === 'create') toast.success(t("Skill 已添加，启动后由 Pi 加载。"))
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
let statusTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  void refresh().catch(error => toast.error(error instanceof Error ? error.message : String(error)))
  statusTimer = setInterval(() => { if (!busy.value) void refresh().catch(() => {}) }, 3000)
})
onUnmounted(() => clearInterval(statusTimer))
defineExpose({ refresh: () => action(async () => {}) })
</script>

<template>
  <div class="mt-6">
    <ListSection :title="t('MCP 服务')" :message="!state?.configuration.mcp.length ? listMessage('暂无外部 MCP 服务') : undefined">
      <template #action><Button variant="outline" :aria-label="t('添加 MCP 服务')" :disabled="busy || !state || state.running" @click="editConnection()"><Plus :size="16" aria-hidden="true" />{{ t('添加') }}</Button></template>
      <tr v-for="connection in state?.configuration.mcp ?? []" :key="connection.id" class="qc-tall">
        <td><div class="qc-identity"><div class="qc-tile"><Link2 :size="16" aria-hidden="true" /></div><div class="min-w-0">
          <strong class="font-semibold">{{ connection.name }}</strong>
          <div class="text-xs text-muted-foreground">{{ t(connection.startup === 'on_demand' ? '按需启动' : '随 Runtime 启动') }}</div>
          <div class="max-w-[45ch] truncate text-xs text-muted-foreground" :title="connection.url || connection.command">{{ connection.id }} · {{ connection.transport }} · {{ connection.url || connection.command }}</div>
        </div></div></td>
        <td>
          <span class="qc-badge" :data-tone="connectionTone(connection.id)">{{ connectionStatus(connection.id) }}</span>
          <div v-if="connection.auth === 'oauth'" class="mt-1 text-xs text-muted-foreground">{{ t(state?.mcp_status?.[connection.id]?.oauth === 'authorized' ? '已授权' : '需要授权') }}</div>
          <div v-if="['connected','tested'].includes(state?.mcp_status?.[connection.id]?.status ?? '')" class="text-xs text-muted-foreground">{{ t('{value0} 个工具', { value0: state?.mcp_status?.[connection.id]?.toolCount ?? 0 }) }}</div>
          <p v-if="state?.mcp_status?.[connection.id]?.message" class="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">{{ state.mcp_status[connection.id]?.message }}</p>
        </td>
        <td><div class="flex items-center justify-end gap-2">
          <RowMenu :label="t('{name}的操作', { name: connection.name })">
        <template v-if="state?.running && connection.enabled">
          <DropdownMenuItem v-if="state?.mcp_status?.[connection.id]?.status === 'connected'" :disabled="busy" @select="refreshTools(connection.id)">{{ t('刷新工具') }}</DropdownMenuItem>
          <DropdownMenuItem v-else-if="!['connecting','reconnecting'].includes(state?.mcp_status?.[connection.id]?.status ?? '')" :disabled="busy || connecting.has(connection.id) || (connection.auth === 'oauth' && state?.mcp_status?.[connection.id]?.oauth !== 'authorized')" @select="connect(connection.id)">{{ state?.mcp_status?.[connection.id]?.status === 'paused' ? t('恢复连接') : t('连接服务') }}</DropdownMenuItem>
          <DropdownMenuItem v-if="connecting.has(connection.id) || ['connected','connecting','reconnecting'].includes(state?.mcp_status?.[connection.id]?.status ?? '')" :disabled="busy" @select="pause(connection.id)">{{ t('暂停服务') }}</DropdownMenuItem>
        </template>
        <template v-if="connection.auth === 'oauth'">
          <DropdownMenuItem :disabled="busy || Boolean(state?.running)" @select="oauth(connection.id)">{{ t("授权登录") }}</DropdownMenuItem>
          <DropdownMenuItem :disabled="busy || Boolean(state?.running)" @select="logout(connection.id)">{{ t("注销") }}</DropdownMenuItem>
          <DropdownMenuItem v-if="state?.mcp_status?.[connection.id]?.oauth === 'pending'" :disabled="busy" @select="cancelLogin(connection.id)">{{ t("取消授权") }}</DropdownMenuItem>
        </template>
        <DropdownMenuItem :disabled="busy || Boolean(state?.running)" @select="editConnection(connection)">{{ t("编辑") }}</DropdownMenuItem>
        <DropdownMenuItem :disabled="busy || Boolean(state?.running)" @select="remove('mcp', connection.id)">{{ t("移除") }}</DropdownMenuItem>
          </RowMenu>
        <Switch :model-value="connection.enabled" :disabled="busy || Boolean(state?.running)" :aria-label="t('启停 MCP {value0}', { value0: connection.name })" @update:model-value="value => changeEnabled('mcp', connection.id, value)" />
        </div></td>
      </tr>
    </ListSection>
    <ListSection title="Skills" :message="!state?.configuration.skills.length ? listMessage('暂无 Skills') : undefined">
      <template #action><Button variant="outline" :aria-label="t('添加 Skill')" :disabled="busy || !state || state.running" @click="openSkillImport()"><Plus :size="16" aria-hidden="true" />{{ t('添加') }}</Button></template>
      <tr v-for="source in state?.configuration.skills ?? []" :key="source.id" class="qc-tall">
        <td><div class="qc-identity"><div class="qc-tile"><Sparkles :size="16" aria-hidden="true" /></div><div class="min-w-0">
          <strong class="font-semibold">{{ source.id }}</strong>
          <div class="max-w-[55ch] truncate text-xs text-muted-foreground" :title="source.path">{{ t('Skill 来源 ·') }} {{ source.path }}</div>
        </div></div></td>
        <td><span class="qc-badge" :data-tone="source.enabled ? 'success' : undefined">{{ t(source.enabled ? '已启用' : '已停用') }}</span></td>
        <td><div class="flex items-center justify-end gap-2">
          <RowMenu :label="t('{name}的操作', { name: source.id })">
            <DropdownMenuItem v-if="!source.path.toLowerCase().endsWith('.md')" :disabled="busy || Boolean(state?.running)" @select="openSkillImport(source)">{{ t('拆分目录') }}</DropdownMenuItem>
            <DropdownMenuItem :disabled="busy || Boolean(state?.running)" @select="remove('skills', source.id)">{{ t('移除引用') }}</DropdownMenuItem>
          </RowMenu>
          <Switch :model-value="source.enabled" :disabled="busy || Boolean(state?.running)" :aria-label="t('启停 Skill 来源 {value0}', { value0: source.id })" @update:model-value="value => changeEnabled('skills', source.id, value)" />
        </div></td>
      </tr>
    </ListSection>
    <div v-if="state?.skill_diagnostics?.length" class="mt-3 rounded-xl border border-border bg-card p-4 text-xs" role="status">
      <h3 class="m-0 font-medium">{{ t("Skill 导入警告（不阻止其他文档加载）") }}</h3>
      <div v-for="diagnostic in state.skill_diagnostics" :key="`${diagnostic.path}:${diagnostic.message}`" class="mt-2 break-all text-muted-foreground">
        <div>{{ diagnostic.path }}</div><div>{{ diagnostic.message }}</div>
      </div>
    </div>
    <PiSkillEditor v-if="state && state.configuration.skills.length" :key="JSON.stringify(state.configuration.skills)" :running="state?.running" @changed="emit('changed')" />

    <McpConnectionEditor v-if="form === 'mcp'" :key="editingMcp?.id || 'new'" :connection="editingMcp" :connections="state?.configuration.mcp ?? []" :locked="busy || Boolean(state?.running)" @saved="mcpSaved" @cancel="form = ''" />
    <SideDrawer v-if="form === 'skill'" :title="t('添加 Skill')" :busy="busy" @close="form = ''">
      <fieldset :disabled="busy || !state || state.running" class="space-y-6 disabled:opacity-60">
        <div class="qc-mode" role="group" :aria-label="t('方式')">
          <label><input v-model="skillMode" type="radio" name="skill-mode" value="import" :disabled="Boolean(replacingSkillSource)" />{{ t('导入本地') }}</label>
          <label><input v-model="skillMode" type="radio" name="skill-mode" value="create" :disabled="Boolean(replacingSkillSource)" />{{ t('新建 Skill') }}</label>
        </div>
        <div v-if="skillMode === 'import'">
          <h3 class="mb-3 text-sm font-semibold">{{ t('本地来源') }}</h3>
          <div class="qc-path-field">
            <label for="skill-import-path" class="text-xs font-medium text-muted-foreground">{{ t('Skill 路径') }}</label>
            <div class="flex gap-2">
              <input id="skill-import-path" v-model="skillPath" :class="fieldClass" :placeholder="t('输入目录或 SKILL.md 的绝对路径')" aria-describedby="skill-import-path-hint" />
              <Button variant="outline" class="flex-none" @click="chooseSkillPath" :aria-label="t('选择目录')"><FolderOpen :size="15" aria-hidden="true" />{{ t('选择') }}</Button>
            </div>
            <p id="skill-import-path-hint" class="text-xs text-muted-foreground">{{ t('仅引用原目录，不复制或删除文件。') }}</p>
          </div>
          <p v-if="replacingSkillSource" class="mt-2 text-xs text-muted-foreground">{{ t("确认添加后将替换原目录引用；未选中的 Skill 不再由该来源加载，取消则保持原配置。") }}</p>
          <Button class="mt-3" variant="outline" :disabled="!skillPath.trim()" @click="scanSkills" :aria-label="t('扫描目录')"><Search :size="15" aria-hidden="true" />{{ t('扫描') }}</Button>
          <div v-if="skillPreview" class="qc-panel mt-3 overflow-hidden">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-sidebar px-3 py-2 text-xs">
              <span role="status">{{ t("发现 {value0} 个 Skill，已选择 {value1} 个。", { value0: skillPreview.candidates.length, value1: selectedSkills.length }) }}</span>
              <div class="flex gap-2"><Button size="sm" variant="ghost" @click="selectAllSkills" :aria-label="t('全选可添加项')"><CheckSquare :size="15" aria-hidden="true" />{{ t('全选') }}</Button><Button size="sm" variant="ghost" @click="selectedSkills = []" :aria-label="t('取消全选')"><X :size="15" aria-hidden="true" />{{ t('取消') }}</Button></div>
            </div>
            <p v-if="!skillPreview.candidates.length" class="text-xs text-muted-foreground">{{ t("未发现可加载的 Skill，请检查 SKILL.md 和描述字段。") }}</p>
            <p v-if="newSkillCandidates.length > skillImportCapacity" class="text-xs text-muted-foreground">{{ t("最多保留 100 个独立配置，本次还能添加 {value0} 个。", { value0: skillImportCapacity }) }}</p>
            <div class="max-h-80 divide-y divide-border overflow-y-auto">
              <label v-for="candidate in skillPreview.candidates" :key="candidate.path" class="flex min-h-14 items-start gap-3 p-3 text-xs">
                <input v-model="selectedSkills" type="checkbox" :value="candidate.path" :aria-label="t('选择 Skill {value0}', { value0: candidate.id })" :disabled="candidate.status !== 'new' || (!selectedSkills.includes(candidate.path) && selectedSkills.length >= skillImportCapacity)" />
                <div class="min-w-0 flex-1 space-y-1">
                  <div class="font-medium">{{ candidate.id }} <span class="font-normal text-muted-foreground">{{ candidate.name }}</span></div>
                  <div v-if="candidate.status !== 'new'" class="text-muted-foreground">{{ candidate.status === 'existing' ? t('已配置，跳过（含已停用的配置）') : t('Skill 名称冲突，不能重复添加') }}</div>
                  <div class="text-muted-foreground">{{ candidate.description }}</div>
                  <div class="break-all text-muted-foreground">{{ candidate.path }}</div>
                  <div v-for="warning in candidate.warnings" :key="warning" class="text-muted-foreground">{{ warning }}</div>
                </div>
              </label>
            </div>
            <details v-if="skillPreview.diagnostics.length" class="px-3 pb-3 text-xs text-muted-foreground"><summary>{{ t("扫描警告") }}</summary><div v-for="item in skillPreview.diagnostics" :key="`${item.path}:${item.message}`" class="mt-2 break-all">{{ item.path }} · {{ item.message }}</div></details>
          </div>
        </div>
        <template v-else>
          <label class="grid gap-2 text-xs text-muted-foreground">{{ t("来源 ID") }}<input v-model="skillId" :class="fieldClass" maxlength="64" placeholder="my-skill" /></label>
          <label class="grid gap-2 text-xs text-muted-foreground">{{ t("描述") }}<input v-model="skillDescription" :class="fieldClass" /></label>
          <label class="grid gap-2 text-xs text-muted-foreground">{{ t("方法说明") }}<textarea v-model="skillInstructions" :class="[fieldClass, 'min-h-32 py-2']" /></label>
        </template>
      </fieldset>
      <p v-if="editorError" role="alert" class="mt-4 whitespace-pre-wrap rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{{ editorError }}</p>
      <template #footer="{ dismiss, closing }">
        <Button variant="outline" :disabled="busy || closing" @click="dismiss" :aria-label="t('取消')"><X :size="15" aria-hidden="true" />{{ t('取消') }}</Button>
        <Button :disabled="closing || busy || !state || state.running || (skillMode === 'import' && (!skillPreview || !selectedSkills.length))" @click="saveSkill"><Plus :size="15" />{{ t(busy ? '处理' : '添加') }}</Button>
      </template>
    </SideDrawer>
  </div>
</template>
