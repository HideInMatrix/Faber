<script setup lang="ts">
import Chart from 'chart.js/auto'
import { ref, watchEffect } from 'vue'
import { darkAppearance } from '@/composables/useAppearance'
import { t } from '@/composables/useLocale'
import type { parseChart } from '@/lib/message-artifact'

const props = defineProps<{ chart: NonNullable<ReturnType<typeof parseChart>> }>()
const canvas = ref<HTMLCanvasElement>()
watchEffect(cleanup => {
  if (!canvas.value) return
  const { type, data } = props.chart
  const color = darkAppearance.value ? '#d4d4d8' : '#52525b'
  const axis = { ticks: { color }, grid: { color: darkAppearance.value ? '#ffffff20' : '#00000015' } }
  const chart = new Chart(canvas.value, {
    type, data: { labels: [...data.labels], datasets: data.datasets.map(item => ({ ...item, data: [...item.data] })) },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      plugins: { legend: { labels: { color } } },
      ...(type === 'bar' || type === 'line' ? { scales: { x: axis, y: axis } } : {}),
    },
  })
  cleanup(() => chart.destroy())
})
</script>

<template>
  <div class="min-w-0 bg-background p-3 text-foreground">
    <div class="relative h-64">
      <canvas ref="canvas" role="img" :aria-label="chart.data.datasets.map(item => item.label).join(', ')" />
    </div>
    <details class="max-h-60 overflow-auto text-xs">
      <summary class="cursor-pointer">{{ t('查看图表数据') }}</summary>
      <table>
        <thead><tr><th /><th v-for="(series, i) in chart.data.datasets" :key="i">{{ series.label }}</th></tr></thead>
        <tbody><tr v-for="(label, i) in chart.data.labels" :key="i">
          <th>{{ label }}</th><td v-for="(series, j) in chart.data.datasets" :key="j">{{ series.data[i] }}</td>
        </tr></tbody>
      </table>
    </details>
  </div>
</template>
