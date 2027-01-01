import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'
import 'virtual:uno.css'
import 'vue-stream-markdown/index.css'
import './styles.css'
import { initializeAppearance } from './composables/useAppearance'
import { initializeLocale } from './composables/useLocale'

initializeLocale()

initializeAppearance()

createApp(App).use(router).mount('#app')
