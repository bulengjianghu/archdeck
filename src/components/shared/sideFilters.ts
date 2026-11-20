/**
 * 侧栏页的筛选（LY-4d，负责人 2026-11-08 走查；第二十七轮 ADR-0092 LY-33 修订）：模块页——排序（J8）、只看有待办（原「只看需复核」）；
 * 场景页——范围（本层相关 / 全部，R4）、类别（主流程 / 全部类别，R17，记在本机）、发起者（R4a）、模块（描述「出现在 n 个场景 ›」带过来）；
 * 待办页——排法（按模块 / 按种类，本机记住）、范围（全项目 / 当前层次）；文件页——只看未归属、只看超长。都收进侧栏页名一行右端（待办页的排法在页头直接切）。
 * 只属于界面，由项目视图持有，不进视图状态与 URL。模块页的「树：按模块 / 按文件」作废（文件是独立的一页）。
 */
import { inject, ref, watch, type InjectionKey, type Ref } from 'vue'
import type { SidePage } from './navTab'

export type TodoSort = 'module' | 'kind'

export interface SideFilters {
  sort: Ref<'order' | 'heat'>
  /** 只看有待办（原 onlyStale）：只列子树里有待办的分支 */
  onlyTodo: Ref<boolean>
  scope: Ref<'level' | 'all'>
  kinds: Ref<'main' | 'all'>
  trigger: Ref<string>
  /** 场景页按模块筛（描述「出现在 n 个场景 ›」带过来）；null 不筛 */
  module: Ref<string | null>
  /** 待办页的排法（本机记住） */
  todoSort: Ref<TodoSort>
  /** 待办页的范围：全项目 / 当前层次的子树（议，LY-35） */
  todoScope: Ref<'all' | 'level'>
  /** 文件页：只看未归属 / 只看超长（原文件树页头的两个勾选，LY-32） */
  fileOnlyUnowned: Ref<boolean>
  fileOnlyLong: Ref<boolean>
}

export const SIDE_FILTERS: InjectionKey<SideFilters> = Symbol('h5p-arch-desk:side-filters')

/** R17：类别筛选记在本机（所有项目共用），不进 URL */
const KINDS_KEY = 'h5p-arch-desk:scenario-kinds'
/** LY-35：待办页排法记在本机 */
export const TODO_SORT_KEY = 'h5p-arch-desk:todo-sort'
const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const write = (key: string, v: string) => {
  try {
    localStorage.setItem(key, v)
  } catch {
    /* 存不了就算了 */
  }
}

export function createSideFilters(): SideFilters {
  const kinds = ref<'main' | 'all'>(read(KINDS_KEY) === 'all' ? 'all' : 'main')
  const todoSort = ref<TodoSort>(read(TODO_SORT_KEY) === 'kind' ? 'kind' : 'module')
  watch(kinds, v => write(KINDS_KEY, v))
  watch(todoSort, v => write(TODO_SORT_KEY, v))
  return {
    sort: ref('order'),
    onlyTodo: ref(false),
    scope: ref('level'),
    kinds,
    trigger: ref(''),
    module: ref(null),
    todoSort,
    todoScope: ref('all'),
    fileOnlyUnowned: ref(false),
    fileOnlyLong: ref(false),
  }
}

/** 没有项目视图提供时（单测直接挂组件）用自己的 */
export const useSideFilters = (): SideFilters => inject(SIDE_FILTERS, createSideFilters, true)

/** 生效的筛选数（「筛选 · N」）：模块页不是缺省的项；场景页没选「全部」的项（本层相关、主流程也在筛）；待办页只数范围（排法不是筛选） */
export function activeFilterCount(page: SidePage, f: SideFilters): number {
  if (page === 'modules') return Number(f.sort.value !== 'order') + Number(f.onlyTodo.value)
  if (page === 'scenes') return Number(f.scope.value !== 'all') + Number(f.kinds.value !== 'all') + Number(!!f.trigger.value) + Number(!!f.module.value)
  if (page === 'todo') return Number(f.todoScope.value !== 'all')
  if (page === 'files') return Number(f.fileOnlyUnowned.value) + Number(f.fileOnlyLong.value)
  return 0
}
