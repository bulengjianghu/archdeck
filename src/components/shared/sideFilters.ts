/**
 * 侧栏页的筛选（LY-4d，负责人 2026-11-08 走查；第二十七轮 ADR-0092 LY-33 修订）：模块页——排序（J8）、只看有待办（原「只看需复核」）；
 * 场景页——范围（本层相关 / 全部，R4）、类别（主流程 / 全部类别，R17，记在本机）、发起者（R4a）、模块（描述「出现在 n 个场景 ›」带过来）；
 * 文件页——只看未归属、只看超长。都收进侧栏页名一行右端。待办页已删除（W4 A1），它的排法与范围随之删除。
 * 只属于界面，由项目视图持有，不进视图状态与 URL。模块页的「树：按模块 / 按文件」作废（文件是独立的一页）。
 */
import { inject, ref, watch, type InjectionKey, type Ref } from 'vue'
import type { SidePage } from './navTab'

export interface SideFilters {
  sort: Ref<'order' | 'heat'>
  /** 只看有待办（原 onlyStale）：只列子树里有待办的分支 */
  onlyTodo: Ref<boolean>
  scope: Ref<'level' | 'all'>
  kinds: Ref<'main' | 'all'>
  trigger: Ref<string>
  /** 场景页按模块筛（描述「出现在 n 个场景 ›」带过来）；null 不筛 */
  module: Ref<string | null>
  /** 文件页：只看未归属 / 只看超长（原文件树页头的两个勾选，LY-32） */
  fileOnlyUnowned: Ref<boolean>
  fileOnlyLong: Ref<boolean>
}

export const SIDE_FILTERS: InjectionKey<SideFilters> = Symbol('h5p-arch-desk:side-filters')

/** R17：类别筛选记在本机（所有项目共用），不进 URL */
const KINDS_KEY = 'h5p-arch-desk:scenario-kinds'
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
  watch(kinds, v => write(KINDS_KEY, v))
  return {
    sort: ref('order'),
    onlyTodo: ref(false),
    scope: ref('level'),
    kinds,
    trigger: ref(''),
    module: ref(null),
    fileOnlyUnowned: ref(false),
    fileOnlyLong: ref(false),
  }
}

/** 没有项目视图提供时（单测直接挂组件）用自己的 */
export const useSideFilters = (): SideFilters => inject(SIDE_FILTERS, createSideFilters, true)

/** 生效的筛选数（「筛选 · N」）：模块页只数「只看有待办」（排序不算）；场景页没选「全部」的项（本层相关、主流程也在筛） */
export function activeFilterCount(page: SidePage, f: SideFilters): number {
  // 审核 S11：排序不是筛选，不计入
  if (page === 'modules') return Number(f.onlyTodo.value)
  if (page === 'scenes') return Number(f.scope.value !== 'all') + Number(f.kinds.value !== 'all') + Number(!!f.trigger.value) + Number(!!f.module.value)
  if (page === 'files') return Number(f.fileOnlyUnowned.value) + Number(f.fileOnlyLong.value)
  return 0
}
