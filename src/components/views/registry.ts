/**
 * 视图区二级图的组件表（C7，ADR-0083）：视图标签类型 → 正文组件。
 * 输入输出（E，IoDoc）、矩阵（D，MatrixDoc）在各自的接缝提交里各加一行；没登记的标签由 ViewDoc 显示占位。
 * 二级图只读主语（desk.subject / desk.selection / desk.lens）、只发意图（选中、统一悬停 desk.setHover、定位 desk.workspace.locate），不持有状态。
 */
import { defineAsyncComponent, type Component } from 'vue'
import type { ViewKind } from '@/state/useDeskState'
import { ioAvailability, type LevelView, type ModelIndex } from '@/model'

export const VIEW_COMPONENTS: Partial<Record<ViewKind, Component>> = {
  io: defineAsyncComponent(() => import('./IoDoc.vue')),
  // matrix: defineAsyncComponent(() => import('./MatrixDoc.vue')), ← D 的接缝提交
}

/** LY-26、IO-6：标签暂不可用的原因（null = 可用）——输入输出读模型层的 ioAvailability（根层不提供，需求 2-2、十）；层次未加载时不置灰 */
export function viewUnavailable(view: ViewKind, index: ModelIndex | null, level: Pick<LevelView, 'parentId'> | null): string | null {
  return view === 'io' && index && level ? ioAvailability(index, level) : null
}
