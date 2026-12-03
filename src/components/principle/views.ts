/**
 * 原则情境的视图标签正文（IA-86，R11、M7）：支撑、履历、核对（原则类）、改了什么。ViewDoc 在原则 / 一次设计情境里查这张表。
 */
import { defineAsyncComponent, type Component } from 'vue'
import type { ViewKind } from '@/state/useDeskState'

export const PRINCIPLE_VIEWS: Partial<Record<ViewKind, Component>> = {
  support: defineAsyncComponent(() => import('./SupportDoc.vue')),
  evolution: defineAsyncComponent(() => import('./EvolutionDoc.vue')),
  check: defineAsyncComponent(() => import('./PrincipleCheckDoc.vue')),
  changed: defineAsyncComponent(() => import('./EventDoc.vue')),
}
