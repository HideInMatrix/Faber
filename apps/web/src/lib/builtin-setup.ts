import { chatApi, desktopApi } from '../api/desktop'
import type { ComputerUseStatusDto } from '../types'

export const extensionStoreUrl = 'https://chromewebstore.google.com/detail/faber/ninapmjihifjbcfigcbhnddnlbakgoji?hl=zh-cn'

export function computerTask(prompt: string) {
  const mentioned = /(?:^|[^\w@])@(?:computer(?:[-_]use)?|电脑|浏览器|browser)(?![\w-])/i.test(prompt)
  const browser = /浏览器|标签页|网页|网站|网址|https?:\/\/|\b(?:chrome|edge|browser|website|webpage|youtube|www\.)|(?:访问|打开|visit |open )\s*[\w.-]+\.[a-z]{2,}\b/i.test(prompt)
  const desktop = /桌面|计算器|应用程序|访达|\b(?:desktop|calculator|finder)\b/i.test(prompt)
  if (!mentioned && !/^(?:请|帮我|请帮我)?(?:打开|操控|控制)(?:我的|当前)?(?:浏览器|电脑|Chrome|Edge)|\b(?:open|use|control) (?:the |my )?(?:browser|chrome|edge)\b/i.test(prompt)) return
  return { browser, desktop }
}

export type SetupTask = 'shell' | NonNullable<ReturnType<typeof computerTask>>
export type SetupStep =
  | { kind: 'shell' | 'ready' | 'unavailable' | 'locked' | 'scope' | 'failed' | 'checking' }
  | { kind: 'enable'; mode: ComputerUseStatusDto['mode'] }
  | { kind: 'extension' | 'paused' | 'configure'; channel: 'chrome' | 'msedge'; locked: boolean }
  | { kind: 'permissions'; accessibility: boolean; recording: boolean }

// Passive checks only. The host connection and installed files do not establish
// whether the browser extension in the user's current profile is online.
export async function inspectBuiltin(task: SetupTask): Promise<SetupStep> {
  if (task === 'shell') {
    const status = await chatApi.pluginStatus()
    return { kind: status.shellEnabled ? 'ready' : status.runtimeRunning ? 'locked' : 'shell' }
  }
  const status = await desktopApi.computerUseStatus()
  if (!status.supported || !status.available || status.conflict) return { kind: 'unavailable' }
  if (!status.enabled) {
    if (status.running) return { kind: 'locked' }
    const mode = task.browser && !task.desktop && status.mode === 'full' ? 'browser-only' : status.mode
    return { kind: 'enable', mode }
  }
  if (task.desktop && status.mode === 'browser-only') return { kind: 'scope' }
  const web = task.browser || status.mode === 'browser-only'
  if (web && (!status.browser || status.browser.mode === 'extension')) {
    const channel = status.browser?.channel ?? 'chrome'
    const extension = await desktopApi.computerUseBrowserExtensionStatus(channel)
    const options = { channel, locked: status.running }
    if (extension.paused) return { kind: 'paused', ...options }
    if (!extension.connected) return { kind: 'extension', ...options }
    if (!status.browser) return status.running ? { kind: 'locked' } : { kind: 'configure', ...options }
  }
  if ((!web || task.desktop) && status.platform === 'macos') {
    const { permission } = await desktopApi.checkComputerUsePermissions(false)
    if (!permission) return { kind: 'failed' }
    const accessibility = permission.accessibility !== true
    const recording = permission.screenRecording !== true
    if (accessibility || recording) return { kind: 'permissions', accessibility, recording }
  }
  return { kind: 'ready' }
}
