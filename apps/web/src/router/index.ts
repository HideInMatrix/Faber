import { shallowRef } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'

export type AppRouteName =
  | 'chat'
  | 'runtime'
  | 'plugins'
  | 'logs'
  | 'settings'
  | 'about'

export type WorkbenchMode = 'runtime' | 'chat'
const modeKey = 'faber-workbench-mode'
function startMode(): WorkbenchMode {
  try { return localStorage.getItem(modeKey) === 'runtime' ? 'runtime' : 'chat' }
  catch { return 'chat' }
}

export const workbenchMode = shallowRef<WorkbenchMode>(startMode())

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: () => ({ name: workbenchMode.value }) },
    { path: '/chat', name: 'chat', component: () => import('../components/chat/ChatView.vue') },
    {
      path: '/runtime',
      name: 'runtime',
      component: () => import('../components/RuntimeView.vue'),
    },
    { path: '/work', redirect: '/runtime' },
    {
      path: '/plugins',
      name: 'plugins',
      component: () => import('../components/PluginHomeView.vue'),
    },
    {
      path: '/logs',
      name: 'logs',
      component: () => import('../components/LogView.vue'),
    },
    {
      path: '/settings',
      name: 'settings',
      component: () => import('../components/SettingsView.vue'),
    },
    {
      path: '/about',
      name: 'about',
      component: () => import('../components/AboutRouteView.vue'),
    },
    { path: '/:pathMatch(.*)*', redirect: '/runtime' },
  ],
})

// Remember the selected mode without changing either service's lifecycle.
router.afterEach((to, _from, failure) => {
  if (failure || (to.name !== 'runtime' && to.name !== 'chat')) return
  workbenchMode.value = to.name
  try { localStorage.setItem(modeKey, to.name) } catch { /* optional preference */ }
})
