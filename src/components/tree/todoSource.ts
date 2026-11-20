/**
 * 待办数据的读入口（线 C，ADR-0092 LY-34）：待办的唯一数据源是视图状态层的 `desk.todo`（I7，线 D，ADR-0093）。
 * 侧栏待办页、画布胶囊、竖栏徽标、模块树 ⚠N 都经这里读它，不另算。
 */
import { REWORK_CATEGORY_LABELS, type ReworkCategory } from '@/model'
import type { DeskState } from '@/state/useDeskState'
import { TODO_KIND_LABELS, type TodoGroupState, type TodoItem } from '@/state/desk/browse/todo'

export { TODO_GROUP_LABELS, TODO_KIND_LABELS, hintLines, todoModuleName } from '@/state/desk/browse/todo'
export type { TodoGroup, TodoGroupState, TodoItem, TodoKind, TodoScope, TodoTarget } from '@/state/desk/browse/todo'

export const useTodo = (desk: DeskState): TodoGroupState => desk.todo

/** 「按种类」的组名：待办种类名；列举之外的（other-fix / other-hint）按返工类别细分（同 hintLines） */
export function kindLabel(item: TodoItem): string {
  if (item.kind !== 'other-fix' && item.kind !== 'other-hint') return TODO_KIND_LABELS[item.kind]
  const cat = (item.reworkId ?? '').split(':')[0] as ReworkCategory
  return REWORK_CATEGORY_LABELS[cat] ?? TODO_KIND_LABELS[item.kind]
}
