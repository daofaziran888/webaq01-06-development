import { computed, reactive } from 'vue'
import type { Component } from 'vue'

import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'

// 极简前端路由：全站只有「运营概览 /」和「/:moduleKey 工作台」两种页面，
// 用 history API 维护地址栏与前进后退，不为两条路由引入整套 vue-router。
const state = reactive({
  path: typeof window === 'undefined' ? '/' : window.location.pathname,
})

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    state.path = window.location.pathname
  })
}

/** 点击导航时切换地址栏并触发视图更新 */
export function navigate(path: string): void {
  if (path === state.path) return
  window.history.pushState(null, '', path)
  state.path = path
}

export type RouteView = {
  component: Component
  props: Record<string, string>
  key: string
}

/** 当前地址对应的视图组件与 props（替代 RouterView） */
export const currentRoute = computed<RouteView>(() => {
  const path = state.path || '/'
  if (path === '/') {
    const props: Record<string, string> = {}
    return { component: Overview, props, key: '/' }
  }
  const moduleKey = path.replace(/^\/+/, '')
  const props: Record<string, string> = { moduleKey }
  return { component: WorkbenchView, props, key: path }
})

/** 当前地址，用于导航高亮 */
export function currentPath(): string {
  return state.path || '/'
}
