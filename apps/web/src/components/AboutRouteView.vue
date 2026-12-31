<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import { desktopApi } from '../api/desktop'
import { useAppUpdater } from '../composables/useAppUpdater'
import AboutView from './AboutView.vue'
import CloudflaredUpdate from './CloudflaredUpdate.vue'
import ManagedCliUpdate from './ManagedCliUpdate.vue'
import TailscaleUpdate from './TailscaleUpdate.vue'

const version = ref('')
const updater = useAppUpdater()
onMounted(async () => {
  void updater.loadPreferences()
  try {
    version.value = await desktopApi.appVersion()
  } catch (error) {
    toast.error(error instanceof Error ? error.message : String(error))
  }
})
</script>

<template>
  <AboutView
    v-model:prefix="updater.prefixDraft.value"
    :version="version"
    :update="updater.state"
    :native="updater.native"
    :busy="updater.busy.value"
    :progress="updater.progress.value"
    @check="updater.check"
    @install="updater.install"
    @restart="updater.restart"
    @save-prefix="updater.savePrefix"
  >
    <template #components>
      <CloudflaredUpdate />
      <ManagedCliUpdate component="ngrok" />
      <ManagedCliUpdate component="frpc" />
      <TailscaleUpdate />
    </template>
  </AboutView>
</template>
