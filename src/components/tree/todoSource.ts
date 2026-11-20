/**
 * 待办数据的读入口（线 C 的接缝，ADR-0092 LY-34）：待办的唯一数据源是视图状态层的 `desk.todo`（I7，线 D，ADR-0093）。
 * 线 D 合入之前，这里按 I7 的形状从返工清单就地推一份（同 03 第二节 Q5 的分组口径：error / warning → 待确认或待修，info → 提示），
 * 让侧栏待办页、画布胶囊、竖栏徽标、模块树 ⚠N 先接上；D 合入后 `useTodo` 直接返回 `desk.todo`，本地推法与本地类型删除
 * （类型改为从 `@/state/desk/browse/todo` 引入）。
 */
import { computed, type ComputedRef } from 'vue'
import type { ModelIndex, ReworkItem, ReworkList } from '@/model'
import type { Selection } from '@/state/transition'
import { itemUnder, REWORK_CATEGORY_LABELS } from '@/model'
import type { DeskState } from '@/state/useDeskState'

// ── I7 的形状（03 第二节，拥有者线 D）：D 合入后删掉这一段，改从 '@/state/desk/browse/todo' 引入 ──
export type TodoGroup = 'confirm' | 'fix' | 'hint'
export type TodoKind =
  | 'review'
  | 'stale'
  | 'violation'
  | 'order'
  | 'cycle'
  | 'unproven'
  | 'undescribed'
  | 'unevidenced'
  | 'other-fix'
  | 'against'
  | 'split'
  | 'surface'
  | 'uplift'
  | 'heat'
  | 'unchecked-invariants'
  | 'other-hint'
export type TodoTarget =
  { kind: 'module'; id: string } | { kind: 'place'; level: string; place: string } | { kind: 'selection'; level: string; selection: Selection }
export interface TodoItem {
  key: string
  group: TodoGroup
  kind: TodoKind
  module: string | null
  top: string | null
  target: TodoTarget | null
  text: string
  changes?: number
  reworkId?: string
}
export interface TodoScope {
  scope: string
  confirm: TodoItem[]
  fix: TodoItem[]
  hint: TodoItem[]
  count: number
}
export interface TodoGroupState {
  project: ComputedRef<TodoScope | null>
  of: (scope: string) => TodoScope | null
  countOf: (moduleId: string) => number
}
// ── I7 形状结束 ──

/** 待办种类的名字（待办页「按种类」的组名；返工项有类别时优先用类别名，见 kindLabel） */
export const TODO_KIND_LABELS: Record<TodoKind, string> = {
  review: '需复核（确认后描述变了）',
  stale: '确认过期',
  violation: '违规',
  order: '被违反的次序规则',
  cycle: '环',
  unproven: '未证实',
  undescribed: '未解释的交互',
  unevidenced: '步骤无证据',
  'other-fix': '其他待修',
  against: '逆稳定',
  split: '拆分信号',
  surface: '表面',
  uplift: '升维提示',
  heat: '改动热度',
  'unchecked-invariants': '不变式没有检查',
  'other-hint': '其他提示',
}
export const TODO_GROUP_LABELS: Record<TodoGroup, string> = { confirm: '待确认', fix: '待修', hint: '提示' }

const FIX_KINDS: Partial<Record<ReworkItem['category'], TodoKind>> = {
  violation: 'violation',
  cycle: 'cycle',
  unconfirmed: 'unproven',
  undescribed: 'undescribed',
  unevidenced: 'unevidenced',
}
const HINT_KINDS: Partial<Record<ReworkItem['category'], TodoKind>> = { surface: 'surface', split: 'split', strata: 'uplift' }

/** 一条返工项归哪个模块：目标模块 → 关系的起点 → 代码依赖的依赖方 → null（03 I7 的口径；文件归属由 D 补） */
function moduleOfItem(index: ModelIndex, it: ReworkItem): string | null {
  const t = it.target
  const m = t.modules?.find(x => index.modules.has(x))
  if (m) return m
  if (t.relation) {
    const r = index.relations.get(t.relation)
    if (r && index.modules.has(r.from)) return r.from
  }
  if (t.dep) {
    const a = t.dep.split('->')[0]
    if (index.modules.has(a)) return a
  }
  return null
}

/** 线 D 合入前的本地推法：返工清单 → I7 三组 */
export function todoFromRework(index: ModelIndex, list: ReworkList, scope: string): TodoScope {
  const items = list.items.filter(i => itemUnder(index, scope, i))
  const out: TodoScope = { scope, confirm: [], fix: [], hint: [], count: 0 }
  for (const it of items) {
    const module = moduleOfItem(index, it)
    const top = module ? (index.pathOf.get(module)?.[1] ?? module) : null
    const target: TodoTarget | null = it.target.relation
      ? { kind: 'selection', level: index.rootId, selection: { kind: 'relation', id: it.target.relation } }
      : module
        ? { kind: 'module', id: module }
        : null
    const base = { key: it.id, module, top, target, text: it.title, reworkId: it.id }
    if (it.severity === 'info') out.hint.push({ ...base, group: 'hint', kind: HINT_KINDS[it.category] ?? 'other-hint' })
    else if (it.category === 'review') out.confirm.push({ ...base, group: 'confirm', kind: 'review' })
    else out.fix.push({ ...base, group: 'fix', kind: FIX_KINDS[it.category] ?? 'other-fix' })
  }
  out.count = out.confirm.length + out.fix.length
  return out
}

/** 待办数据：有 `desk.todo`（线 D）就用它，否则按返工清单就地推 */
export function useTodo(desk: DeskState): TodoGroupState {
  const real = (desk as unknown as { todo?: TodoGroupState }).todo
  if (real) return real
  const project = computed(() => {
    const idx = desk.index.value
    const list = desk.rework.value
    return idx && list ? todoFromRework(idx, list, idx.rootId) : null
  })
  /** 模块树 ⚠N：同一份分组结果按模块的祖先链累计（不逐个重算） */
  const counts = computed(() => {
    const idx = desk.index.value
    const p = project.value
    const m = new Map<string, number>()
    if (!idx || !p) return m
    for (const it of [...p.confirm, ...p.fix]) for (const a of it.module ? (idx.pathOf.get(it.module) ?? []) : []) m.set(a, (m.get(a) ?? 0) + 1)
    return m
  })
  return {
    project,
    of: scope => {
      const idx = desk.index.value
      const list = desk.rework.value
      return idx && list ? todoFromRework(idx, list, scope) : null
    },
    countOf: id => (id === desk.index.value?.rootId ? (project.value?.count ?? 0) : (counts.value.get(id) ?? 0)),
  }
}

/** 「按种类」的组名：返工项的类别名（同核对与命令行），没有时用待办种类名 */
export function kindLabel(item: TodoItem, list: ReworkList | null): string {
  const r = item.reworkId ? list?.items.find(i => i.id === item.reworkId) : undefined
  if (item.kind === 'review') return TODO_KIND_LABELS.review
  return r ? REWORK_CATEGORY_LABELS[r.category] : TODO_KIND_LABELS[item.kind]
}
