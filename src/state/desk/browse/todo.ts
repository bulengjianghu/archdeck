/**
 * TD-1–TD-10（ADR-0093，第二十七轮 4-3）：待办的唯一数据源（desk.todo）。
 * 按范围（某模块子树或全项目）给出 待确认 / 待修 / 提示 三组条目；核对卡、侧栏待办页、画布胶囊、竖栏徽标、模块树 ⚠N 都读它，不另算。
 *
 * 分组口径（TD-2，Q5 裁定）：返工清单（desk.rework）里严重度为 error / warning 的项全部是待办——
 *   类别 review 进「待确认」（有差异摘要的写 kind review「需复核」，记录里没有摘要、列不出差异的写 kind stale「确认过期」）；
 *   其余 error / warning 进「待修」（violation 里规则种类为 order 的写 kind order；01 列举之外的类别写 other-fix）；
 *   info 的项进「提示」，另合成提示：改动热度排名（TD-6）、「N 条不变式没有检查」（TD-7，裁决 34）、逆稳定（TD-11）、超长文件（TD-12）。
 * 所以 project.count = 返工清单的 error + warning，与第二十六轮胶囊同一口径。
 */
import { computed, type ComputedRef } from 'vue'
import {
  REVIEW_FIELDS,
  REVIEW_FIELD_LABELS,
  REWORK_CATEGORIES,
  REWORK_CATEGORY_LABELS,
  heatRank,
  itemUnder,
  lowestCommonAncestor,
  moduleName,
  reviewDiffText,
  type EvolutionStats,
  type GovernanceReport,
  type ModelIndex,
  type ReviewState,
  type ReworkCategory,
  type ReworkItem,
  type ReworkList,
} from '@/model'
import { pairKey, type Selection } from '../../transition'

export type TodoGroup = 'confirm' | 'fix' | 'hint'
export type TodoKind =
  // 待确认
  | 'review'
  | 'stale'
  // 待修
  | 'violation'
  | 'order'
  | 'cycle'
  | 'unproven'
  | 'undescribed'
  | 'unevidenced'
  | 'other-fix'
  // 提示
  | 'against'
  | 'split'
  | 'surface'
  | 'uplift'
  | 'heat'
  | 'unchecked-invariants'
  | 'other-hint'
  // TD-29（第二十九轮，ADR-0099）：原则类——待修 / 待确认 / 提示（种类名同核对种类）
  | 'principle.ref-old'
  | 'principle.ref-superseded'
  | 'principle.orphan'
  | 'anchor.drift'
  | 'anchor.doc-behind'
  | 'principle.no-landing'

/** TD-3：种类的名称（核对卡、待办页按种类排时的组名同一份） */
export const TODO_KIND_LABELS: Record<TodoKind, string> = {
  review: '需复核',
  stale: '确认过期',
  violation: '违规',
  order: '被违反的次序规则',
  cycle: '环',
  unproven: '未证实',
  undescribed: '未解释',
  unevidenced: '步骤无证据',
  'other-fix': '其他待修',
  against: '逆稳定',
  split: '拆分信号',
  surface: '表面提示',
  uplift: '升维提示',
  heat: '改动热度',
  'unchecked-invariants': '不变式没有检查',
  'other-hint': '其他提示',
  'principle.ref-old': '引用旧版本',
  'principle.ref-superseded': '引用已取代',
  'principle.orphan': '无人引用的原则',
  'anchor.drift': '来源改了',
  'anchor.doc-behind': '文档落后',
  'principle.no-landing': '无落点的结论',
}

export const TODO_GROUP_LABELS: Record<TodoGroup, string> = { confirm: '待确认', fix: '待修', hint: '提示' }

export type TodoTarget =
  | { kind: 'module'; id: string }
  /** 对照态的一处（pairKey）：切对照态并停在那里 */
  | { kind: 'place'; level: string; place: string }
  /** 关系、依赖、步骤、文件等 */
  | { kind: 'selection'; level: string; selection: Selection }
  /** R-18：原则 / 结论（原则类主语跨层次）——只换选中，不动层次 */
  | { kind: 'subject'; selection: Selection }

export interface TodoItem {
  /** 稳定键：返工项 id（`<类别>:<根因键>`），合成项用 `heat:<模块>`、`invariants:<模块>` */
  key: string
  group: TodoGroup
  kind: TodoKind
  /** 所属模块（待办页按它分组）与它所在的顶层（根的子模块，按「层 → 模块」排用）；都没有为 null（归「系统」） */
  module: string | null
  top: string | null
  target: TodoTarget | null
  /** 一句话（页面与核对卡同一句） */
  text: string
  /** 补充说明：待修为返工项的 detail（第二行）；待确认为确认以来的差异（「看改动」展开） */
  detail?: string
  /** 待确认：确认后改了什么 · n 处 */
  changes?: number
  reworkId?: string
  /** E2（第二十八轮 T5）：这件落在哪一对模块上（依赖方 → 被依赖方；多个依赖方合成一条违规时 from 为 '*'）；只关一个模块的为空 */
  pair?: { from: string; to: string }
  /** E4（第二十八轮，议）：人话结论——「描述找不到代码依据：「…」」「代码联系没写进描述：A → B」「违反规则：…」；没有专门说法时同 text */
  conclusion?: string
  /** TD-29、TD-31（ADR-0099）：涉及的原则（原则类件，及带原则标签的违规件、需复核件）；原则树 ⚠ / ✕ 按它筛 */
  principles?: string[]
}

/** E2：按「根因」分组时的组名（差异类与规则，同依据结论 EV-14 的分类词） */
export const TODO_CAUSE_LABELS: Partial<Record<TodoKind, string>> = {
  review: '需复核',
  stale: '确认过期',
  violation: '违反规则',
  order: '违反次序规则',
  cycle: '环',
  unproven: '缺代码依据',
  undescribed: '没写进描述',
  unevidenced: '步骤无证据',
}

export interface TodoScope {
  /** 模块 ID 或系统根 ID */
  scope: string
  confirm: TodoItem[]
  fix: TodoItem[]
  hint: TodoItem[]
  /** = confirm.length + fix.length；提示不计入 */
  count: number
}

export interface TodoGroupState {
  /** 全项目（侧栏待办页、画布胶囊、竖栏徽标） */
  project: ComputedRef<TodoScope | null>
  /** 某模块子树（核对卡、标签 ⚠k）；根 ID = project */
  of: (scope: string) => TodoScope | null
  /** 模块树 ⚠N：of(id).count 的快速版（同一份分组结果按模块累计，不逐个重算） */
  countOf: (moduleId: string) => number
}

export interface TodoInputs {
  index: () => ModelIndex | null
  rework: () => ReworkList | null
  review: { of: (id: string) => ReviewState }
  evolution: { stats: { readonly value: EvolutionStats | null } }
  report: () => GovernanceReport | null
  /** 文件的归属模块（返工项只指向文件时用来定所属模块）；不给时这类项归「系统」 */
  ownersOf?: (file: string) => readonly string[]
  /** TD-7：一个模块子树里没有检查的不变式条数（线 A 的 uncheckedInvariants，I3）；不给时按「没写 rule 的都没有检查」数 */
  uncheckedInvariants?: (index: ModelIndex, root: string) => number
  /** TD-11：本模块依赖的、比自己更易变的模块（U17 逆稳定，desk.facts.againstOf）；没有代码事实为空 */
  againstOf?: (id: string) => readonly { module: string; hit: { from: number; to: number } }[]
  /** TD-12：本模块超过行数上限的文件（G21，按行数降序）与上限 */
  longFilesOf?: (id: string) => { files: readonly { file: string; lines: number }[]; max: number }
}

// ── 纯函数：一条返工项 → 一条待办 ──

const FIX_KINDS: Partial<Record<ReworkItem['category'], TodoKind>> = {
  violation: 'violation',
  cycle: 'cycle',
  unconfirmed: 'unproven',
  undescribed: 'undescribed',
  unevidenced: 'unevidenced',
}

const HINT_KINDS: Partial<Record<ReworkItem['category'], TodoKind>> = { split: 'split', surface: 'surface' }

/** 违规项的规则种类：返工项 id 为 `violation:<基线状态>:<种类>:<规则所在>:*-><被依赖方>` */
const violationKind = (item: ReworkItem) => item.id.split(':')[2]

/** TD-29：原则类件的分组（不按严重度：孤儿与锚点是待确认） */
const PRINCIPLE_GROUPS: Record<string, TodoGroup> = {
  'principle.ref-old': 'fix',
  'principle.ref-superseded': 'fix',
  'principle.orphan': 'confirm',
  'anchor.drift': 'confirm',
  'anchor.doc-behind': 'confirm',
  'principle.no-landing': 'hint',
}

/** TD-2：分组与种类 */
export function todoKindOf(item: ReworkItem, review?: ReviewState): { group: TodoGroup; kind: TodoKind } {
  if (item.category === 'principle' && item.code in PRINCIPLE_GROUPS) return { group: PRINCIPLE_GROUPS[item.code], kind: item.code as TodoKind }
  if (item.severity === 'info') {
    if (item.category === 'strata')
      return { group: 'hint', kind: item.code === 'stratum.not-uplift' ? 'uplift' : item.code === 'stratum.instability-order' ? 'against' : 'other-hint' }
    return { group: 'hint', kind: HINT_KINDS[item.category] ?? 'other-hint' }
  }
  if (item.category === 'review') return { group: 'confirm', kind: review && review.status === 'stale' && !review.diff ? 'stale' : 'review' }
  if (item.category === 'violation' && violationKind(item) === 'order') return { group: 'fix', kind: 'order' }
  return { group: 'fix', kind: FIX_KINDS[item.category] ?? 'other-fix' }
}

/**
 * TD-4：所属模块——要动手的那个模块：
 * 违规挂依赖方（审核 X6：modules 是 [被依赖方, ...依赖方]）→ 其余 target.modules[0] → 关系的依赖方 → 依赖的依赖方 → 文件的唯一归属模块；
 * 都没有时按出处补（审核 X7）：图解文件 `explainers/<模块>.html` 归那个模块，描述文件按「同一文件里出处在它之前最近的模块」，
 * 源码出处或受影响文件的归属唯一时归它；补不出来的为 null（待办页归「系统」）。
 */
export function todoModuleOf(index: ModelIndex, item: ReworkItem, ownersOf?: (file: string) => readonly string[]): string | null {
  const t = item.target
  const known = (m: string | undefined) => !!m && (index.modules.has(m) || m === index.rootId)
  const ms = t.modules ?? []
  if (item.category === 'violation' && known(ms[1])) return ms[1]
  const first = ms.find(known)
  if (first) return first
  const r = t.relation ? index.relations.get(t.relation) : undefined
  if (r && index.modules.has(r.from)) return r.from
  const from = t.dep?.split('->')[0]
  if (from && index.modules.has(from)) return from
  const owners = t.file && ownersOf ? ownersOf(t.file) : []
  if (owners.length === 1) return owners[0]
  return moduleFromLocation(index, item, ownersOf)
}

/** X7：只有出处的返工项（描述错误、图解提醒、未归属文件等）按出处补所属模块 */
function moduleFromLocation(index: ModelIndex, item: ReworkItem, ownersOf?: (file: string) => readonly string[]): string | null {
  const locs = [...(item.at ? [item.at] : []), ...item.affected]
  for (const loc of locs) {
    if (loc.in !== 'description') continue
    const ex = /^explainers\/(.+)\.html$/.exec(loc.file)
    if (ex) return index.modules.has(ex[1]) ? ex[1] : null
    const inFile = [...index.modules.values()].filter(m => m.src.file === loc.file)
    const before = loc.line === undefined ? [] : inFile.filter(m => (m.src.line ?? 0) <= loc.line!)
    const pick = before.length ? before.reduce((a, b) => ((b.src.line ?? 0) > (a.src.line ?? 0) ? b : a)) : inFile.length === 1 ? inFile[0] : null
    if (pick) return pick.id
  }
  if (!ownersOf) return null
  const owners = new Set(locs.filter(l => l.in === 'source').flatMap(l => ownersOf(l.file)))
  return owners.size === 1 ? [...owners][0] : null
}

/** 所在顶层（根的子模块）；根自己或不在树里为 null */
export function topOf(index: ModelIndex, id: string | null): string | null {
  const path = id ? index.pathOf.get(id) : undefined
  return path && path.length > 1 ? path[1] : null
}

/** 两个模块在它们最近公共祖先这一层的视图节点（祖先的直接子模块）；一个是另一个的祖先时为 null */
function pairAt(index: ModelIndex, a: string, b: string): { level: string; place: string } | null {
  if (!index.pathOf.has(a) || !index.pathOf.has(b)) return null
  const level = lowestCommonAncestor(index, a, b)
  const under = (id: string) => {
    const p = index.pathOf.get(id)!
    const i = p.indexOf(level)
    return i >= 0 && i + 1 < p.length ? p[i + 1] : null
  }
  const x = under(a)
  const y = under(b)
  return x && y && x !== y ? { level, place: pairKey(x, y) } : null
}

/** TD-5：跳转目标——指向两个模块的（违规、次序、未解释、步骤无证据……）停在对照态它们之间的那一处；关系到它；文件选中；其余到所属模块 */
export function todoTargetOf(index: ModelIndex, item: ReworkItem, module: string | null): TodoTarget | null {
  const t = item.target
  // 违规的 modules 是 [被依赖方, ...依赖方]；步骤无证据、未建模等是 [一端, 另一端]
  const ms = t.modules ?? []
  const dep = t.dep ?? (ms.length >= 2 ? (item.category === 'violation' ? `${ms[1]}->${ms[0]}` : `${ms[0]}->${ms[1]}`) : undefined)
  if (dep) {
    const [a, b] = dep.split('->')
    const p = pairAt(index, a, b)
    if (p) return { kind: 'place', ...p }
  }
  if (t.relation && index.relations.has(t.relation)) {
    const r = index.relations.get(t.relation)!
    return { kind: 'selection', level: lowestCommonAncestor(index, r.from, r.to), selection: { kind: 'relation', id: t.relation } }
  }
  if (t.file && module) return { kind: 'selection', level: index.modules.get(module)?.parentId ?? index.rootId, selection: { kind: 'file', id: t.file } }
  if (module && module !== index.rootId) return { kind: 'module', id: module }
  return ownerTarget(item.owner)
}

/** R-18（TD-30）：没有所属模块的原则类件按引用方跳——`pr:<原则>` 选中原则、`cl:<结论>` 选中结论（钉的 @vN 去掉）；落点 ref 等其余不跳 */
export function ownerTarget(owner: string | undefined): TodoTarget | null {
  const m = owner ? /^(pr|cl):(.+)$/.exec(owner) : null
  if (!m) return null
  return { kind: 'subject', selection: m[1] === 'pr' ? { kind: 'principle', id: m[2] } : { kind: 'conclusion', id: m[2].replace(/@v\d+$/, '') } }
}

/** 待确认的一句话：「确认后 职责、子模块 变了」；CL-8 依据变了一并写出（验收 N1：与返工清单 reviewItems 同口径） */
export function confirmText(st: ReviewState | undefined): string {
  const changed = st?.diff ? REVIEW_FIELDS.filter(f => st.diff![f].length).map(f => REVIEW_FIELD_LABELS[f]) : []
  if (st?.basis?.length) changed.push('依据')
  return changed.length ? `确认后${changed.join('、')}变了` : '确认后内容变了（记录里没有确认时的摘要）'
}
/** 待确认的展开：字段差异与「依据变了：…」，用「；」连（N1，同 reviewItems 的 detail） */
export function confirmDetail(st: ReviewState | undefined): string {
  const basis = (st?.basis ?? []).map(b => b.text)
  const diff = st?.diff ? reviewDiffText(st.diff) : basis.length ? '' : '记录里没有确认时的摘要，列不出差异'
  return [diff, ...basis].filter(Boolean).join('；')
}

/** E2：返工项落在哪一对模块上（同 todoTargetOf 的取法：dep 优先，其次 modules 的前两个，再次关系的两端） */
export function todoPairOf(index: ModelIndex, item: ReworkItem): { from: string; to: string } | undefined {
  const t = item.target
  const ms = t.modules ?? []
  if (item.category === 'violation' && !t.dep && ms.length > 2) return { from: '*', to: ms[0] }
  const dep = t.dep ?? (ms.length >= 2 ? (item.category === 'violation' ? `${ms[1]}->${ms[0]}` : `${ms[0]}->${ms[1]}`) : undefined)
  if (dep) {
    const [from, to] = dep.split('->')
    return { from, to }
  }
  const r = t.relation ? index.relations.get(t.relation) : undefined
  return r ? { from: r.from, to: r.to } : undefined
}

/** E4：人话结论（只改说法，不改事实；没有专门说法的用返工项标题） */
function conclusionOf(index: ModelIndex, item: ReworkItem, kind: TodoKind): string | undefined {
  const t = item.target
  const name = (id: string) => (id === '*' ? '多个模块' : moduleName(index, id))
  const p = todoPairOf(index, item)
  if (kind === 'unproven' && t.relation) {
    const r = index.relations.get(t.relation)
    return `描述找不到代码依据：「${r?.description ?? t.relation}」${r ? `（${name(r.from)} → ${name(r.to)}）` : ''}`
  }
  if (kind === 'undescribed' && p) return `代码联系没写进描述：${name(p.from)} → ${name(p.to)}`
  if ((kind === 'violation' || kind === 'order') && p) {
    // 返工项标题「<状态>（<规则>）A → B：<原因>」——取箭头之后第一个冒号后的原因
    const at = item.title.indexOf('：', Math.max(0, item.title.indexOf(' → ')))
    // 基线状态保留在句首（新增 / 已登记，门禁只拦新增）
    const state = item.status === 'new' ? '（新增）' : item.status === 'known' ? '（已登记）' : ''
    return `违反规则${state}：${name(p.from)} → ${name(p.to)}${at >= 0 ? `——${item.title.slice(at + 1)}` : ''}`
  }
  return undefined
}

export function todoItemOf(
  index: ModelIndex,
  item: ReworkItem,
  opts: { review?: (id: string) => ReviewState; ownersOf?: (file: string) => readonly string[] } = {},
): TodoItem {
  const module = todoModuleOf(index, item, opts.ownersOf)
  const st = item.category === 'review' && module ? opts.review?.(module) : undefined
  const { group, kind } = todoKindOf(item, st)
  const out: TodoItem = {
    key: item.id,
    group,
    kind,
    module,
    top: topOf(index, module),
    target: todoTargetOf(index, item, module),
    text: group === 'confirm' && item.category === 'review' ? confirmText(st) : item.title,
    reworkId: item.id,
  }
  const pair = todoPairOf(index, item)
  if (pair) out.pair = pair
  if (item.principles?.length) out.principles = item.principles
  const said = group === 'fix' ? conclusionOf(index, item, kind) : undefined
  if (said) out.conclusion = said
  if (group === 'confirm' && item.category === 'review') {
    if (st?.diff) out.changes = st.diff.count
    // 「看改动」行内展开的差异（呈现层不直接调模型层的计算）
    out.detail = confirmDetail(st)
  } else if (item.detail) out.detail = item.detail
  return out
}

/** TD-7 的缺省：子树里没写 rule 的不变式条数（线 A 的 uncheckedInvariants 合入前的回落；口径同裁决 35「其余一律 —」） */
export function uncheckedInvariantsFallback(index: ModelIndex, root: string): number {
  let n = 0
  for (const m of index.modules.values()) {
    if (root !== index.rootId && !(index.pathOf.get(m.id) ?? []).includes(root)) continue
    for (const x of m.invariants ?? []) if (typeof x === 'string' ? x.trim() : x.text.trim() && !(x as { rule?: string }).rule) n++
  }
  return n
}

const groupOf = (scope: string, items: readonly TodoItem[]): TodoScope => {
  const confirm = items.filter(i => i.group === 'confirm')
  const fix = items.filter(i => i.group === 'fix')
  const hint = items.filter(i => i.group === 'hint')
  return { scope, confirm, fix, hint, count: confirm.length + fix.length }
}

const inScope = (index: ModelIndex, scope: string, id: string | null) => !!id && (scope === index.rootId || (index.pathOf.get(id) ?? []).includes(scope))

/** TD-1：分组状态（协调者挂成 desk.todo） */
export function createTodo(i: TodoInputs): TodoGroupState {
  /** 整份清单一次转成待办，按返工项保留原次序（严重度 → 类别） */
  const all = computed(() => {
    const index = i.index()
    const list = i.rework()
    if (!index || !list) return null
    return list.items.map(item => ({ item, todo: todoItemOf(index, item, { review: i.review.of, ownersOf: i.ownersOf }) }))
  })
  const unchecked = (index: ModelIndex, root: string) => (i.uncheckedInvariants ?? uncheckedInvariantsFallback)(index, root)

  /** 合成的提示（TD-6、TD-7、TD-11、TD-12）：逆稳定、超长文件、热度只在模块范围；不变式在任何范围（有才出） */
  function synthesized(index: ModelIndex, scope: string): TodoItem[] {
    const out: TodoItem[] = []
    const isModule = scope !== index.rootId
    const base = (kind: TodoKind, key: string) => ({
      key: `${key}:${scope}`,
      group: 'hint' as const,
      kind,
      module: isModule ? scope : null,
      top: topOf(index, scope),
    })
    const against = isModule ? (i.againstOf?.(scope) ?? []) : []
    if (against.length) {
      const names = against.map(a => moduleName(index, a.module))
      const h = against[0].hit
      out.push({
        ...base('against', 'against'),
        target: { kind: 'module', id: against[0].module },
        text: `依赖比自己更易变的模块 ${against.length} 个：${names.join('、')} · I ${h.from.toFixed(2)} → ${h.to.toFixed(2)}`,
      })
    }
    const long = isModule ? i.longFilesOf?.(scope) : undefined
    if (long?.files.length) {
      const base1 = (f: string) => f.slice(f.lastIndexOf('/') + 1)
      out.push({
        ...base('split', 'long-files'),
        target: null,
        text: `${long.files.length} 个文件超过 ${long.max} 行：${long.files
          .slice(0, 3)
          .map(f => `${base1(f.file)} ${f.lines}`)
          .join(' · ')}${long.files.length > 3 ? ' …' : ''}`,
      })
    }
    const stats = i.evolution.stats.value
    const rank = scope !== index.rootId ? heatRank(stats, index, scope) : null
    const h = rank && stats?.modules.get(scope)
    if (rank && h && h.changes) {
      out.push({
        key: `heat:${scope}`,
        group: 'hint',
        kind: 'heat',
        module: scope,
        top: topOf(index, scope),
        target: { kind: 'module', id: scope },
        // 审核 S16（裁决 7、36）：只给排名，不给裸数——次数与缺陷数在「证据与清单」的提交历史里
        text: `改动热度：全项目第 ${rank.rank} / ${rank.of}`,
      })
    }
    const n = unchecked(index, scope)
    if (n)
      out.push({
        key: `invariants:${scope}`,
        group: 'hint',
        kind: 'unchecked-invariants',
        module: scope === index.rootId ? null : scope,
        top: topOf(index, scope),
        target: scope === index.rootId ? null : { kind: 'module', id: scope },
        text: `${n} 条不变式没有检查`,
      })
    return out
  }

  function of(scope: string): TodoScope | null {
    const index = i.index()
    const rows = all.value
    if (!index || !rows) return null
    if (scope !== index.rootId && !index.modules.has(scope)) return null
    // 范围：返工项落在子树里（itemUnder），或它的所属模块在子树里（X7 补出来的归属也算，模块树、核对卡、待办页同一个数）
    const items = rows.filter(r => itemUnder(index, scope, r.item) || inScope(index, scope, r.todo.module)).map(r => r.todo)
    return groupOf(scope, [...items, ...synthesized(index, scope)])
  }

  const project = computed(() => {
    const index = i.index()
    return index ? of(index.rootId) : null
  })

  /** 每个模块子树的待办件数：一条返工项落在哪些子树（itemUnder 的口径：目标模块、关系两端、依赖两端的全部祖先） */
  const counts = computed(() => {
    const index = i.index()
    const rows = all.value
    const out = new Map<string, number>()
    if (!index || !rows) return out
    for (const { item, todo } of rows) {
      if (todo.group === 'hint') continue
      const roots = new Set<string>()
      const add = (id: string | undefined) => {
        for (const a of (id && index.pathOf.get(id)) || []) roots.add(a)
      }
      const t = item.target
      t.modules?.forEach(add)
      const r = t.relation ? index.relations.get(t.relation) : undefined
      if (r) {
        add(r.from)
        add(r.to)
      }
      if (t.dep) t.dep.split('->').forEach(add)
      add(todo.module ?? undefined)
      roots.add(index.rootId)
      for (const id of roots) out.set(id, (out.get(id) ?? 0) + 1)
    }
    return out
  })

  return { project, of, countOf: (id: string) => counts.value.get(id) ?? 0 }
}

/** 提示组名的改写：提示不计入，组名不带「错误」（审核措辞项）；其余沿用返工清单的类别名 */
const HINT_CATEGORY_LABELS: Partial<Record<ReworkCategory, string>> = { description: '描述提醒' }

export interface HintLine {
  /** 种类；other-hint 再按返工类别细分（`other-hint:<类别>`） */
  key: string
  kind: TodoKind
  label: string
  items: TodoItem[]
}

/** TD-8：核对卡与待办页的提示按种类合成一行（同种类多条只出一行，带条数）；次序同 TODO_KIND_LABELS，其他提示按返工类别次序 */
export function hintLines(items: readonly TodoItem[]): HintLine[] {
  const order = Object.keys(TODO_KIND_LABELS) as TodoKind[]
  const cat = (it: TodoItem) => (it.reworkId ?? '').split(':')[0] as ReworkCategory
  // 合成的提示（没有 reworkId）各自一行，不与同种类的返工项合并
  const keyOf = (it: TodoItem) => (!it.reworkId ? it.key : it.kind === 'other-hint' ? `other-hint:${cat(it)}` : it.kind)
  const by = new Map<string, HintLine>()
  for (const it of items) {
    const key = keyOf(it)
    const line = by.get(key)
    if (line) line.items.push(it)
    else
      by.set(key, {
        key,
        kind: it.kind,
        label:
          it.kind === 'other-hint'
            ? (HINT_CATEGORY_LABELS[cat(it)] ?? REWORK_CATEGORY_LABELS[cat(it)] ?? TODO_KIND_LABELS[it.kind])
            : TODO_KIND_LABELS[it.kind],
        items: [it],
      })
  }
  const rank = (l: HintLine) => order.indexOf(l.kind) * 100 + (l.kind === 'other-hint' ? REWORK_CATEGORIES.indexOf(cat(l.items[0])) : 0)
  return [...by.values()].sort((a, b) => rank(a) - rank(b))
}

/** 模块名（核对卡、待办页的条目标题）；系统级（null）写系统名 */
export const todoModuleName = (index: ModelIndex, id: string | null) => (id ? moduleName(index, id) : index.model.system.name)

/** E2（第二十八轮 T5）：核对的分组方式——不分、按模块对、按根因（规则 / 差异类） */
export type TodoGrouping = 'none' | 'pair' | 'cause'
export const TODO_GROUPING_LABELS: Record<TodoGrouping, string> = { none: '不分', pair: '按模块对', cause: '按规则' }

export interface TodoBucket {
  key: string
  label: string
  items: TodoItem[]
  /** E6（88 N6）：按模块对时只有一件的组并成的「其余 N 对 · M 件」——条目键 → 它原来那一组的组名（行上小字写出来） */
  pairOf?: Record<string, string>
}

/** E6：按模块对时并进「其余」的组的键 */
export const TODO_REST_BUCKET = 'p:*rest'

/**
 * E2：待确认、待修各自按方式分组；组头写件数（items.length），总数始终是件数（不用组数）。
 * 按模块对：有模块对的按「A → B」，只关一个模块的按模块名（系统级的归「系统」）；按根因：TODO_CAUSE_LABELS，其余用种类名。
 * 组按件数从多到少、同数按首次出现的次序；组内保持原次序。不分时只有一组（key 'all'）。
 * E6（第二十九轮，88 N6）：按模块对时只有一件的组有两组以上，就并成最后一组「其余 N 对 · M 件」（键 TODO_REST_BUCKET），
 * 行上写它原来的组名（pairOf）；只有一组单件的不并
 */
export function groupTodo(index: ModelIndex, items: readonly TodoItem[], by: TodoGrouping): TodoBucket[] {
  if (by === 'none') return items.length ? [{ key: 'all', label: '', items: [...items] }] : []
  const name = (id: string) => (id === '*' ? '多个模块' : moduleName(index, id))
  const buckets = new Map<string, TodoBucket>()
  for (const it of items) {
    const key =
      by === 'pair'
        ? it.pair
          ? `p:${it.pair.from}->${it.pair.to}`
          : `m:${it.module ?? ''}`
        : `c:${it.kind === 'other-fix' ? `other:${it.reworkId?.split(':')[0] ?? ''}` : it.kind}`
    const label =
      by === 'pair'
        ? it.pair
          ? `${name(it.pair.from)} → ${name(it.pair.to)}`
          : todoModuleName(index, it.module)
        : (TODO_CAUSE_LABELS[it.kind] ??
          (it.kind === 'other-fix' && it.reworkId
            ? (REWORK_CATEGORY_LABELS[it.reworkId.split(':')[0] as ReworkCategory] ?? TODO_KIND_LABELS[it.kind])
            : TODO_KIND_LABELS[it.kind]))
    const b = buckets.get(key)
    if (b) b.items.push(it)
    else buckets.set(key, { key, label, items: [it] })
  }
  const order = [...buckets.values()]
  const sorted = order
    .map((b, i) => ({ b, i }))
    .sort((x, y) => y.b.items.length - x.b.items.length || x.i - y.i)
    .map(x => x.b)
  const singles = by === 'pair' ? sorted.filter(b => b.items.length === 1) : []
  if (singles.length < 2) return sorted
  const merged = singles.flatMap(b => b.items)
  const rest: TodoBucket = {
    key: TODO_REST_BUCKET,
    label: `其余 ${singles.length} 对 · ${merged.length} 件`,
    items: merged,
    pairOf: Object.fromEntries(singles.map(b => [b.items[0].key, b.label])),
  }
  return [...sorted.filter(b => b.items.length > 1), rest]
}
