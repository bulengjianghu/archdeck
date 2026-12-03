/**
 * 视图区二级图的组件表（C7，ADR-0083）：视图标签类型 → 正文组件。
 * 输入输出（E，IoDoc）、矩阵（D，MatrixDoc）在各自的接缝提交里各加一行；没登记的标签由 ViewDoc 显示占位。
 * 二级图只读主语（desk.subject / desk.selection / desk.lens）、只发意图（选中、统一悬停 desk.setHover、定位 desk.workspace.locate），不持有状态。
 */
import { defineAsyncComponent, type Component } from 'vue'
import type { ViewKind } from '@/state/useDeskState'

export const VIEW_COMPONENTS: Partial<Record<ViewKind, Component>> = {
  io: defineAsyncComponent(() => import('./IoDoc.vue')),
  matrix: defineAsyncComponent(() => import('./MatrixView.vue')),
  // 融合 W4 A6：履历——改过主语的 GIX 任务（契约 X7）
  history: defineAsyncComponent(() => import('./HistoryDoc.vue')),
}

/** LY-26、IO-6：标签暂不可用的原因（null = 可用）——输入输出的原因由视图状态层给（desk.facts.ioUnavailable，根层不提供，需求 2-2、十） */
export function viewUnavailable(view: ViewKind, ioReason: string | null): string | null {
  return view === 'io' ? ioReason : null
}
