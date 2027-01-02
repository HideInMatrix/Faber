import { onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '@/composables/useLocale'

const now = ref(Date.now())
let subscribers = 0
let timer: number | undefined

function startClock() {
  subscribers++
  if (subscribers === 1 && typeof window !== 'undefined') {
    now.value = Date.now()
    timer = window.setInterval(() => {
      now.value = Date.now()
    }, 30_000)
  }
}

function stopClock() {
  subscribers = Math.max(0, subscribers - 1)
  if (subscribers === 0 && timer !== undefined && typeof window !== 'undefined') {
    window.clearInterval(timer)
    timer = undefined
  }
}

export function useRelativeClock() {
  onMounted(startClock)
  onBeforeUnmount(stopClock)
  return now
}

export function formatRelativeTime(timestamp: number, currentNow: number, localeTag: string): string {
  const diffMs = currentNow - timestamp
  const diffSeconds = Math.floor(diffMs / 1000)
  if (diffSeconds < 60) return t('刚刚')
  const diffMinutes = Math.floor(diffSeconds / 60)
  if (diffMinutes < 60) return t('{count}分钟前', { count: diffMinutes })
  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) return t('{count}小时前', { count: diffHours })
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return t('昨天')
  if (diffDays < 7) return t('{count}天前', { count: diffDays })
  const target = new Date(timestamp)
  const current = new Date(currentNow)
  const sameYear = target.getFullYear() === current.getFullYear()
  return new Intl.DateTimeFormat(localeTag, sameYear
    ? { month: 'short', day: 'numeric' }
    : { year: 'numeric', month: 'short', day: 'numeric' }).format(target)
}

export function formatFullTimestamp(timestamp: number, localeTag: string): string {
  return new Intl.DateTimeFormat(localeTag, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(timestamp))
}
