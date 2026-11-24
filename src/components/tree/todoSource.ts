/**
 * 待办数据的读入口（线 C，ADR-0092 LY-34）：待办的唯一数据源是视图状态层的 `desk.todo`（I7，线 D，ADR-0093）。
 * 模块树 ⚠N 与「只看有待办」经这里读它，不另算。侧栏待办页、画布待办胶囊、竖栏待办徽标已删除（W4 A1）：全项目要人处理的事在 GIX「等你」。
 */
import type { DeskState } from '@/state/useDeskState'
import type { TodoGroupState } from '@/state/desk/browse/todo'

export { TODO_GROUP_LABELS, TODO_KIND_LABELS, hintLines, todoModuleName } from '@/state/desk/browse/todo'
export type { TodoGroup, TodoGroupState, TodoItem, TodoKind, TodoScope, TodoTarget } from '@/state/desk/browse/todo'

export const useTodo = (desk: DeskState): TodoGroupState => desk.todo
