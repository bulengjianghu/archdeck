/**
 * DeskState 的原则派生（desk.principles，第二十九轮 ADR-0099；IA-86–IA-92、CL-40 起）：原则页、支撑二级图、履历、对比基线、地图透镜与贴身记号。
 *
 * 数据来源：与 `arch principles / conclusion / trace / history / principles diff / anchor` 同一份（AP-70–AP-73、AN-7），
 * 经只读端点 `/api/...`（vite/principlesRoutes.ts，r29-data）取得；界面不加工（ADR-0098 决策 4）——这里只做「排版前的挑拣」：
 * 按主语取哪一份、透镜范围落到本层哪些节点、记号写什么字。待办（核对）只读 desk.todo（R3：唯一来源）。
 * 读取按（路径, 参数, 模型代次）缓存；模型重读（index 变了）即作废重取。
 */
import { computed, shallowRef, triggerRef, watch, type ComputedRef, type Ref, type ShallowRef } from 'vue'
import { anchorCheckOf, isDesignVersion, landingModule, type AnchorCheck, type LevelView, type ModelIndex, type VersionRef } from '@/model'
import type { ViewState } from '../../transition'
import type { TodoGroupState, TodoItem } from './todo'

// ── 端点返回（agent-interface §13、§16 的 JSON；只声明界面读的字段）──

export interface GoalDoc {
  id: string
  name: string
  text: string
  notGoal?: string
  principles?: string[]
}
export interface PrincipleDoc {
  id: string
  name: string
  text: string
  for: string[]
  basedOnBy?: { current: number; target: number; superseded: number }
  todo?: { fix: number; confirm: number }
}
export type ConclusionStatus = 'current' | 'target' | 'old-version' | 'superseded'
export interface ConclusionRow {
  id: string
  label?: string
  name: string
  theme: string
  status: ConclusionStatus
  version: number
  text: string
  basedOn: string[]
  for?: string[]
  landings: number
  supersededBy?: string | null
}
export interface PrinciplesPayload {
  goals: GoalDoc[]
  themes: { id: string; name: string; conclusions?: number }[]
  principles: PrincipleDoc[]
  conclusions: ConclusionRow[]
  /** 来源登记（AN-6）：source = 只读来源；replaced = 已由结构取代（replacedBy 指向接替它的结构，如 `m:<模块>`） */
  sources?: SourceDocReg[]
  hints?: { noLanding?: number }
}
export interface SourceDocReg {
  doc: string
  fate: 'source' | 'replaced'
  replacedBy?: string[]
  note?: string
}
export interface LandingRow {
  kind: 'module' | 'invariant' | 'rule' | 'domain-rule'
  ref: string
  name?: string
  conclusion?: string
  version?: number
}
export interface VersionRow {
  v: number
  text: string
  basedOn: string[]
  for?: string[]
  rules?: string[]
  state: 'current' | 'target' | 'old'
  at: string
  commit?: string
  design?: string
  decision?: string
}
export interface SourceRow {
  doc: string
  heading?: string[]
  rule?: string
  para?: number
  fp?: string
  status?: 'ok' | 'drift' | 'doc-behind' | 'missing'
}
export interface ConclusionPayload {
  id: string
  label?: string
  name: string
  theme: string
  status: ConclusionStatus
  versions: VersionRow[]
  supersedes?: string[]
  supersededBy?: string | null
  landings: LandingRow[]
  source?: SourceRow[]
  todo?: string[]
}
export interface TracePathRow {
  conclusion?: string
  version?: number
  via: string[]
}
export interface TraceUpPayload {
  anchor: string
  paths: TracePathRow[]
  unrooted: boolean
}
export interface TraceDownPayload {
  anchor: string
  conclusions: string[]
  landings: LandingRow[]
  modules: { id: string; name: string; via: string[] }[]
}
export type ChangeOp = 'add' | 'revise' | 'supersede' | 'retire'
export interface HistoryEventRow {
  kind: 'design' | 'commit' | 'tag'
  at: string
  commit?: string
  tag?: string
  design?: string
  title: string
  themes: string[]
  changes: { conclusion: string; op: ChangeOp; from?: number; to?: number }[]
  map?: { added: string[]; changed: string[]; removed: string[] }
}
export interface HistoryPayload {
  anchor?: string
  events: HistoryEventRow[]
}
export interface DiffPayload {
  base: { ref: string; commit?: string }
  goals: { added: string[]; changed: string[]; removed: string[] }
  principles: { added: string[]; changed: string[]; removed: string[] }
  conclusions: { added: string[]; revised: { id: string; from: number; to: number }[]; superseded: string[]; removed: string[] }
}
export interface AnchorRow {
  owner: string
  anchor: string
  status: 'ok' | 'drift' | 'doc-behind' | 'missing'
  readonly?: boolean
  todo?: string | null
  /** 锚定段的原文与行号（anchor check 直接带出） */
  paragraph?: { text: string; line?: number } | null
}
export interface AnchorsPayload {
  anchors: AnchorRow[]
  summary?: { ok: number; drift: number; docBehind: number; missing: number }
  /** 读不到的文档（AN-9，这些文档上的锚点不判） */
  unreadable?: string[]
}
export interface LocatePayload {
  anchor: string
  paragraph: { text: string; line?: number }
  conclusions: { id: string; version?: number; status?: ConclusionStatus }[]
}

/** 一次读取的状态：absent = 端点说没有（404：项目还没有原则数据，或服务还没接上这组端点） */
export type Fetched<T> = { status: 'loading' } | { status: 'ok'; value: T } | { status: 'absent'; reason: string } | { status: 'error'; error: string }

/** 只读端点的读取口（同步适配器 state/sync/principles.ts 实现；单测给桩） */
export interface PrinciplesReader {
  get<T>(path: string, params: Record<string, string | undefined>): Promise<{ ok: true; value: T } | { ok: false; status: number; error: string }>
}

// ── 待办（核对）里的原则类件（TD-29：种类前缀 principle. / anchor.，或带 principles 标签的违规与需复核件）──

export const isPrincipleTodo = (t: TodoItem): boolean => {
  const k = t.kind as string
  return k.startsWith('principle.') || k.startsWith('anchor.') || !!principlesOfTodo(t).length
}
export const principlesOfTodo = (t: TodoItem): string[] => (t as TodoItem & { principles?: string[] }).principles ?? []
/**
 * 待办键里点名的结论（终审 R-14）：键按「:」分段，`cl` 段后面那一段是结论 ID——精确比较，0003-1 不会命中 0003-10。
 * 例：`anchor.drift:cl:0019-1:0`、`principle.ref-old:cl:0003-1@v1`（`@v<N>` 钉版本，按结论 ID 比）
 */
export function keyNamesConclusion(key: string, id: string): boolean {
  const seg = key.split(':')
  for (let i = 0; i < seg.length - 1; i++) if (seg[i] === 'cl' && seg[i + 1].replace(/@v\d+$/, '') === id) return true
  return false
}
export type ChainKind = 'goal' | 'principle' | 'conclusion'
const CHAIN_WORD: Record<ChainKind, string> = { goal: '目标', principle: '原则', conclusion: '结论' }
/**
 * 支撑路径上每一步的种类（终审 R-15）：按 ID 查（结论可以基于结论，中间一段不一定是原则）；查不到才按位置猜（首为结论、末为目标）。
 */
export function chainSteps(via: readonly string[], kindOf: (id: string) => ChainKind | null): { id: string; kind: ChainKind; word: string }[] {
  return via.map((id, i) => {
    const kind = kindOf(id) ?? (i === 0 ? 'conclusion' : i === via.length - 1 ? 'goal' : 'principle')
    return { id, kind, word: CHAIN_WORD[kind] }
  })
}
/** 「声称落实却违反」（违规件带原则标签）画 ✕；其余 ⚠ */
export const isBadTodo = (t: TodoItem) => t.kind === 'violation' || t.kind === 'order'

/** 结论 ID 的显示（'0019-1' → '0019·1'；设计里新生的 `<设计>-d<N>` 原样） */
export const conclusionLabel = (id: string, label?: string) => label ?? (/^\d{4}-\d+$/.test(id) ? id.replace('-', '·') : id)
/** 「和这时比」的基线：这个事件之前——事件日期的前一天（YYYY-MM-DD），对比范围含这个事件 */
export function baseBefore(at: string): string {
  const d = new Date(`${at.slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return at
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}
/**
 * 「和这时比」「对比…」的基线引用：这个事件之前——提交的父提交 `<短号>^`（`principles diff --base` 只认提交或 tag，AP-73），
 * 没有提交的事件用 tag 的父，再没有退回事件日期的前一天（端点认不出时视图区写读不到，不猜）
 */
export function baseRefOf(e: { at: string; commit?: string; tag?: string }): string {
  if (e.commit) return `${e.commit.slice(0, 8)}^`
  if (e.tag) return `${e.tag}^`
  return baseBefore(e.at)
}
/**
 * #7：本地日期 'YYYY-MM-DD'——带时刻的 ISO（含时区）按本机时区换算（UTC 晚上就是本地第二天）；只有日期的原样；认不出的原样
 */
export function localDate(at: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T/.test(at)) return at
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return at
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
/** 日期 → 'MM-DD'（本地日期） */
export const shortDate = (at: string) => {
  const d = localDate(at)
  return /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(5, 10) : d
}

// ── 记号与透镜 ──

export type MarkTone = 'warn' | 'bad' | 'plain'
export interface NodeMark {
  text: string
  tone: MarkTone
  title?: string
}
export type DiffKind = 'add' | 'mod' | 'del'
export interface NodePrincipleState {
  /** 透镜：在范围（实边）/ 无关（变淡）；透镜关时 null */
  lens: 'in' | 'out' | null
  /** 悬停联动（履历事件、来源段落、结论行）：外光晕 */
  hov: boolean
  diff: DiffKind | null
  marks: NodeMark[]
}
const PLAIN: NodePrincipleState = { lens: null, hov: false, diff: null, marks: [] }

/** 模块描述里挂的结论（data 的 C1 给模块加 `conclusions`、不变式加 `conclusion`）；旧描述没有 */
export function conclusionsOfModule(index: ModelIndex, id: string): string[] {
  const m = index.modules.get(id) as unknown as { conclusions?: string[]; invariants?: (string | { conclusion?: string })[] } | undefined
  if (!m) return []
  const inv = (m.invariants ?? []).flatMap(x => (typeof x === 'object' && x?.conclusion ? [x.conclusion] : []))
  return [...new Set([...(m.conclusions ?? []), ...inv])]
}

/** CL-16 / M3：一个模块（含子树）有没有关联任何结论 */
export function rootedModule(index: ModelIndex, id: string): boolean {
  if (conclusionsOfModule(index, id).length) return true
  return (index.childrenOf.get(id) ?? []).some(c => rootedModule(index, c))
}

/** 模块 m 落在本层哪个视图节点上（自己、或画在本层的最近祖先）；不在本层返回 null */
export function nodeOfModule(index: ModelIndex, view: LevelView, m: string): string | null {
  const ids = new Set(view.nodes.filter(n => n.role !== 'layer').map(n => n.moduleId ?? n.id))
  for (const c of [m, ...[...(index.pathOf.get(m) ?? [])].reverse()]) {
    if (c === view.parentId) return null
    if (ids.has(c)) return c
  }
  return null
}

/** 一组模块投到本层：视图节点（模块 ID）→ 落在它子树里的模块数 */
export function projectModules(index: ModelIndex, view: LevelView | null, mods: Iterable<string>): Map<string, number> {
  const out = new Map<string, number>()
  if (!view) return out
  for (const m of mods) {
    const n = nodeOfModule(index, view, m)
    if (n) out.set(n, (out.get(n) ?? 0) + 1)
  }
  return out
}

export interface PrinciplesInputs {
  project?: string
  version?: VersionRef
  index: ShallowRef<ModelIndex | null>
  state: ShallowRef<ViewState>
  view: ComputedRef<LevelView | null>
  todo: TodoGroupState
  reader: PrinciplesReader | null
}

export interface TreeRow {
  id: string
  name: string
  text?: string
  /** 有核对的件数与轻重 */
  todo: number
  bad: boolean
}

export function createPrinciples({ project, version, index, state, view, todo, reader }: PrinciplesInputs) {
  /** IA-86：竖栏在「原则」页（呈现层的 SIDE_NAV 写进来；主语「全部原则」由它推出） */
  const page = shallowRef(false)
  /** 显示 ▾ ›「没关联原则的模块」（V3，⑮；缺省关，只属于这次浏览） */
  const showUnrooted = shallowRef(false)
  /** 悬停联动：履历事件、来源段落、结论行悬停时要亮光晕的模块（不改主语、不进 URL）；pill 是视口提示位的一行 */
  const hoverModules = shallowRef<{ modules: string[]; pill?: string } | null>(null)

  // ── 读取与缓存 ──
  const gen = shallowRef(0)
  watch(index, () => {
    cache.clear()
    gen.value++
  })
  const cache = new Map<string, ShallowRef<Fetched<unknown>>>()
  const base = (): Record<string, string | undefined> => {
    const v = version
    const round = isDesignVersion(v) && /^r\d+$/.test(v.revision ?? '') ? v.revision!.slice(1) : undefined
    return { project, ...(isDesignVersion(v) ? { design: v.design, round } : {}) }
  }
  function fetched<T>(path: string, params: Record<string, string | undefined> = {}): Fetched<T> {
    void gen.value
    const all = { ...base(), ...params }
    const key = `${path}?${Object.entries(all)
      .filter(([, v]) => v !== undefined && v !== '')
      .map(([k, v]) => `${k}=${v}`)
      .join('&')}`
    let r = cache.get(key)
    if (!r) {
      r = shallowRef<Fetched<unknown>>(
        reader ? { status: 'loading' } : { status: 'absent', reason: '没有架构台服务：原则由 `npm run arch -- principles` 给出' },
      )
      cache.set(key, r)
      const ref = r
      if (reader)
        void reader.get<T>(path, all).then(
          x => {
            ref.value = x.ok ? { status: 'ok', value: x.value } : x.status === 404 ? { status: 'absent', reason: x.error } : { status: 'error', error: x.error }
            triggerRef(ref)
          },
          (e: unknown) => (ref.value = { status: 'error', error: String(e) }),
        )
    }
    return r.value as Fetched<T>
  }
  const ok = <T>(f: Fetched<T>): T | null => (f.status === 'ok' ? f.value : null)

  const docFetched = computed(() => fetched<PrinciplesPayload>('principles'))
  const doc = computed(() => ok(docFetched.value))
  /** 有没有链：没有目标也没有结论 = 还没连成链（⑦） */
  const status = computed<'loading' | 'ready' | 'empty' | 'error'>(() => {
    const f = docFetched.value
    if (f.status === 'loading') return 'loading'
    if (f.status === 'error') return 'error'
    if (f.status === 'absent') return 'empty'
    return f.value.goals.length || f.value.conclusions.length ? 'ready' : 'empty'
  })
  const error = computed(() => (docFetched.value.status === 'error' ? docFetched.value.error : null))

  const goalById = computed(() => new Map((doc.value?.goals ?? []).map(g => [g.id, g])))
  const principleById = computed(() => new Map((doc.value?.principles ?? []).map(p => [p.id, p])))
  const conclusionById = computed(() => new Map((doc.value?.conclusions ?? []).map(c => [c.id, c])))
  const themeName = (id: string) => doc.value?.themes.find(t => t.id === id)?.name ?? id
  /** 一个 ID 的人话名（目标、原则、结论；都不是原样） */
  const nameOf = (id: string): string => goalById.value.get(id)?.name ?? principleById.value.get(id)?.name ?? conclusionById.value.get(id)?.name ?? id
  const kindOf = (id: string): 'goal' | 'principle' | 'conclusion' | null =>
    goalById.value.has(id) ? 'goal' : principleById.value.has(id) ? 'principle' : conclusionById.value.has(id) ? 'conclusion' : null

  // ── 核对（R3：唯一来源 desk.todo，原则类是其中一个种类）──
  const items = computed<TodoItem[]>(() => {
    const p = todo.project.value
    return p ? [...p.fix, ...p.confirm, ...p.hint].filter(isPrincipleTodo) : []
  })
  const counted = computed(() => items.value.filter(t => t.group !== 'hint'))
  /** 一条原则的件（标签里点名它的） */
  const itemsOfPrinciple = (id: string) => counted.value.filter(t => principlesOfTodo(t).includes(id))
  /** 一条结论的件：结论读取给的 `t:` 锚点，或正文里提到它 */
  const itemsOfConclusion = (id: string, anchors: readonly string[] = []) =>
    counted.value.filter(t => anchors.includes(`t:${t.key}`) || anchors.includes(t.key) || keyNamesConclusion(t.key, id))

  // ── 侧栏树（目标 / 原则：系统级 · 层级 · 模块级）──
  const systemRows = computed<TreeRow[]>(() =>
    (doc.value?.principles ?? []).map(p => {
      const its = itemsOfPrinciple(p.id)
      return { id: p.id, name: p.name, text: p.text, todo: its.length || (p.todo ? p.todo.fix + p.todo.confirm : 0), bad: its.some(isBadTodo) }
    }),
  )
  /** 层级：有「对内的原则」（abstraction）的模块；模块级：有一句话原则（principle）的模块。点它 = 选中那个模块 */
  const derived = computed(() => {
    const idx = index.value
    const layer: TreeRow[] = []
    const module: TreeRow[] = []
    if (!idx) return { layer, module }
    for (const [id, m] of idx.modules) {
      if (id === idx.rootId) continue
      if (m.abstraction) layer.push({ id, name: m.name, text: m.abstraction, todo: 0, bad: false })
      if (m.principle) module.push({ id, name: m.name, text: m.principle, todo: 0, bad: false })
    }
    return { layer, module }
  })

  // ── 透镜（M5 描边通道）──
  const lensAnchor = computed(() => state.value.plens ?? null)
  /** 一件落在哪些模块（#18）：有所属模块即它；没有的（锚点、引用方是结论的件）取那条结论的落点模块 */
  const modulesOfItem = (t: TodoItem): string[] => {
    const idx = index.value
    return idx ? todoModules(t, cl => conclusionModules(idx, cl)) : t.module ? [t.module] : []
  }
  const lensScope = computed<{ modules: Set<string>; old: Set<string>; label: string; none?: boolean } | null>(() => {
    const a = lensAnchor.value
    if (!a) return null
    if (a === 'todo') {
      const mods = new Set(counted.value.flatMap(modulesOfItem))
      return { modules: mods, old: new Set(), label: '按原则看：有核对的', ...(mods.size ? {} : { none: true }) }
    }
    const t = ok(fetched<TraceDownPayload>('trace', { anchor: a, dir: 'down' }))
    const id = a.slice(3)
    const what = a.startsWith('cl:') ? '按结论看' : a.startsWith('go:') ? '按目标看' : '按原则看'
    if (!t) return { modules: new Set(), old: new Set(), label: `${what}：${nameOf(id)}` }
    const old = new Set(
      t.landings.filter(l => l.version !== undefined && (l.kind === 'module' || l.kind === 'invariant')).map(l => l.ref.replace(/^m:/, '').replace(/#.*$/, '')),
    )
    const mods = new Set(t.modules.map(m => m.id))
    // #16：只落到领域规则（或还没落）的——图上没有能亮的模块，不把整张图压暗，提示位说清楚
    if (!mods.size) return { modules: mods, old, label: `${what}：${nameOf(id)} · 图上没有它的落点模块`, none: true }
    return { modules: mods, old, label: `${what}：${nameOf(id)}` }
  })

  // ── 差异（对比基线、一次设计）：同一套增 / 改 / 删（N3、CL-13）──
  const eventSubject = computed(() => (state.value.selection?.kind === 'design' ? state.value.selection.id : null))
  const allHistory = computed(() => fetched<HistoryPayload>('history'))
  const eventOf = (design: string): HistoryEventRow | null => ok(allHistory.value)?.events.find(e => e.design === design) ?? null
  /** 对比基线：基线之后的事件（最新在前的列表里、基线那一个之前的全部）；基线是提交短号、tag 或日期 */
  const eventsSince = (b: string): HistoryEventRow[] => {
    const evs = ok(allHistory.value)?.events ?? []
    // `<提交>^`：基线是那个事件之前——范围含它
    const parent = b.endsWith('^') ? b.slice(0, -1) : null
    const key = parent ?? b
    const at = evs.findIndex(e => e.commit?.startsWith(key) || e.tag === key || e.at === key || e.design === key)
    if (at >= 0) return evs.slice(0, parent ? at + 1 : at)
    // 基线是日期（「和这时比」给的事件日期）：严格晚于它
    return /^\d{4}-\d{2}-\d{2}$/.test(b) ? evs.filter(e => e.at > b) : []
  }
  const mapDiff = computed<{ added: Set<string>; changed: Set<string>; removed: Set<string> } | null>(() => {
    const ds = eventSubject.value
    const evs = ds ? [eventOf(ds)].filter((e): e is HistoryEventRow => !!e) : state.value.cmp ? eventsSince(state.value.cmp) : null
    if (!evs) return null
    const added = new Set<string>()
    const changed = new Set<string>()
    const removed = new Set<string>()
    // 由旧到新累加：后来删掉的不再算新增
    for (const e of [...evs].reverse()) {
      e.map?.added.forEach(m => (removed.delete(m), added.add(m)))
      e.map?.changed.forEach(m => !added.has(m) && changed.add(m))
      e.map?.removed.forEach(m => (added.has(m) ? added.delete(m) : removed.add(m), changed.delete(m)))
    }
    return { added, changed, removed }
  })
  const diffBase = computed(() => state.value.cmp ?? null)
  /** R-13：锚点核对整份（GET /api/anchors，与 `arch anchor check` 同源）→ 返工清单的 anchors；还没读到或没有原则数据为 null */
  const anchorCheck = computed<AnchorCheck | null>(() => anchorCheckInput(ok(fetched<AnchorsPayload>('anchors', {}))))
  /** 基线的说法：`<提交>^` 写「<日期> <事件名>之前」，日期写 MM-DD，其余（tag、短号）原样 */
  const compareLabel = (b: string): string => {
    if (b.endsWith('^')) {
      const key = b.slice(0, -1)
      const e = ok(allHistory.value)?.events.find(x => x.commit?.startsWith(key) || x.tag === key)
      return e ? `${shortDate(e.at)} 之前` : `${key} 之前`
    }
    return shortDate(b)
  }
  const diffFetched = computed(() => (diffBase.value ? fetched<DiffPayload>('principles/diff', { base: diffBase.value }) : null))
  const diffDoc = computed(() => (diffFetched.value ? ok(diffFetched.value) : null))
  /** R-20：基线读不出差异（没提交的设计事件退回日期，端点只认提交或 tag）时为 error，视图区写「读不到」 */
  const diffStatus = computed<DiffStatus>(() => {
    const f = diffFetched.value
    return !f ? null : f.status === 'ok' || f.status === 'loading' ? f.status : 'error'
  })

  // ── 每个节点的样子 ──
  const nodeStates = computed<Map<string, NodePrincipleState>>(() => {
    const out = new Map<string, NodePrincipleState>()
    const idx = index.value
    const v = view.value
    if (!idx || !v) return out
    const scope = lensScope.value
    const inScope = scope ? projectModules(idx, v, scope.modules) : null
    const oldAt = scope ? projectModules(idx, v, scope.old) : null
    const hov = hoverModules.value ? projectModules(idx, v, hoverModules.value.modules) : null
    const d = mapDiff.value
    // 透镜里的件：「有核对的」= 全部原则类件；按某条原则 = 点名它的或落在范围里的；按结论 / 目标 = 落在范围里的
    const issues = new Map<string, TodoItem[]>()
    const a = lensAnchor.value
    if (scope && a)
      for (const t of counted.value)
        for (const m of modulesOfItem(t)) {
          const hit = a === 'todo' || scope.modules.has(m) || (a.startsWith('pr:') && principlesOfTodo(t).includes(a.slice(3)))
          const n = hit ? nodeOfModule(idx, v, m) : null
          if (n && !issues.get(n)?.includes(t)) issues.set(n, [...(issues.get(n) ?? []), t])
        }
    for (const n of v.nodes) {
      const id = n.moduleId ?? n.id
      if (!idx.modules.has(id)) continue
      const marks: NodeMark[] = []
      const its = issues.get(id) ?? []
      if (inScope?.has(id) || (scope && its.length)) {
        if (lensAnchor.value?.startsWith('cl:') && oldAt?.has(id)) marks.push({ text: '⚠ 旧版本', tone: 'warn', title: '这里还按这条结论的旧版本' })
        else if (its.length) {
          const bad = its.filter(isBadTodo).length
          marks.push(bad ? { text: `✕ ${bad}`, tone: 'bad', title: '声称落实却违反' } : { text: `⚠ ${its.length}`, tone: 'warn', title: '原则类待修 / 待确认' })
        }
      }
      let diff: DiffKind | null = null
      if (d) {
        if (d.added.has(id)) diff = 'add'
        else if (d.removed.has(id)) diff = 'del'
        else if (d.changed.has(id)) diff = 'mod'
        if (diff) marks.push({ text: diff === 'add' ? '新增' : diff === 'mod' ? '改' : '删', tone: 'plain' })
      }
      if (showUnrooted.value && status.value === 'ready' && !rootedModule(idx, id)) marks.push({ text: '无原则', tone: 'plain', title: '没有关联任何结论' })
      const s: NodePrincipleState = {
        lens: scope && !scope.none ? (inScope?.has(id) || its.length ? 'in' : 'out') : null,
        hov: !!hov?.has(id),
        diff,
        marks,
      }
      if (s.lens || s.hov || s.diff || s.marks.length) out.set(id, s)
    }
    return out
  })
  const nodeState = (moduleId: string): NodePrincipleState => nodeStates.value.get(moduleId) ?? PLAIN

  /** 覆盖胶囊（⑦、①）：本层的模块里有几个关联了原则 */
  const coverage = computed<{ total: number; rooted: number } | null>(() => {
    const idx = index.value
    const v = view.value
    if (!idx || !v || status.value !== 'ready') return null
    const mods = v.nodes.map(n => n.moduleId ?? n.id).filter(id => idx.modules.has(id) && id !== v.parentId)
    const uniq = [...new Set(mods)]
    return { total: uniq.length, rooted: uniq.filter(m => rootedModule(idx, m)).length }
  })

  /** 视口提示位的一行（R8：每屏一行）：对比 > 悬停联动 > 透镜 */
  const pill = computed<{ text: string; kind: 'compare' | 'hover' | 'lens' } | null>(() => {
    if (state.value.cmp) return { text: `对比 ${compareLabel(state.value.cmp)} → 现在`, kind: 'compare' }
    if (hoverModules.value?.pill) return { text: hoverModules.value.pill, kind: 'hover' }
    if (lensScope.value) return { text: lensScope.value.label, kind: 'lens' }
    return null
  })

  return {
    page,
    showUnrooted,
    hoverModules,
    status,
    error,
    doc,
    goalById,
    principleById,
    conclusionById,
    themeName,
    nameOf,
    kindOf,
    items,
    counted,
    itemsOfPrinciple,
    itemsOfConclusion,
    systemRows,
    derived,
    lensAnchor,
    lensScope,
    mapDiff,
    diffBase,
    compareLabel,
    diffDoc,
    anchorCheck,
    diffStatus,
    eventOf,
    eventsSince,
    nodeState,
    coverage,
    pill,
    /** 读取（组件按主语取；同一参数同一份） */
    conclusion: (id: string) => fetched<ConclusionPayload>('conclusion', { id }),
    traceUp: (anchor: string) => fetched<TraceUpPayload>('trace', { anchor, dir: 'up' }),
    traceDown: (anchor: string) => fetched<TraceDownPayload>('trace', { anchor, dir: 'down' }),
    history: (anchor?: string, theme?: string) => fetched<HistoryPayload>('history', { anchor, theme }),
    anchors: (docPath?: string) => fetched<AnchorsPayload>('anchors', { doc: docPath }),
    locate: (anchor: string) => fetched<LocatePayload>('anchors/locate', { anchor }),
    /** 文件页「来源 · 只读」（⑰）：全部锚点按文档汇总 */
    sourceDocs: computed<SourceDocRow[]>(() => {
      if (status.value !== 'ready') return []
      const r = ok(fetched<AnchorsPayload>('anchors', {}))
      return r ? sourceDocRows(r.anchors) : []
    }),
    setHover: (h: { modules: string[]; pill?: string } | null) => (hoverModules.value = h),
  }
}

/** 第二十九轮 ⑰：一篇来源文档的汇总（文件页「来源 · 只读」一行） */
export interface SourceDocRow {
  doc: string
  /** 从这篇抽出的结论数（不同的 owner 数） */
  conclusions: number
  /** 有段落改过、结论待复核（drift） */
  drift: number
  /** 种类：ADR / 需求原文 / 其他 */
  group: 'adr' | 'req' | 'other'
}

const GROUP_ORDER = { adr: 0, req: 1, other: 2 } as const

/** 锚点 `sd:<文档>#<标题路径>[~段号]` 的文档路径 */
export const docOfAnchor = (anchor: string) => anchor.replace(/^sd:/, '').replace(/#.*$/, '')

/** 按文档汇总锚点检查的结果（纯函数）：ADR 在前、需求原文其次、其他最后，组内按路径 */
export function sourceDocRows(anchors: AnchorRow[]): SourceDocRow[] {
  const by = new Map<string, { owners: Set<string>; drift: number }>()
  for (const a of anchors) {
    if (!a.anchor.startsWith('sd:')) continue
    const d = docOfAnchor(a.anchor)
    const e = by.get(d) ?? { owners: new Set(), drift: 0 }
    e.owners.add(a.owner)
    if (a.status === 'drift' || a.status === 'missing') e.drift++
    by.set(d, e)
  }
  const groupOf = (d: string): SourceDocRow['group'] => (d.includes('/adr/') ? 'adr' : /requirement|01-|需求/i.test(d) ? 'req' : 'other')
  return [...by]
    .map(([doc, e]) => ({ doc, conclusions: e.owners.size, drift: e.drift, group: groupOf(doc) }))
    .sort((a, b) => GROUP_ORDER[a.group] - GROUP_ORDER[b.group] || a.doc.localeCompare(b.doc))
}

export type PrinciplesGroup = ReturnType<typeof createPrinciples>
export type { Ref }

/** R-19（终审）：「无落点」提示读返工项 `principle.no-landing:*` 本身——条数与清单都从它来（detail 一行一条）；没有这件时退回 hints.noLanding 的计数、清单为空 */
export function noLandingHint(items: readonly Pick<TodoItem, 'key' | 'detail'>[], fallback = 0): { count: number; lines: string[] } {
  const it = items.find(t => t.key === 'principle.no-landing:*')
  if (!it) return { count: fallback, lines: [] }
  const lines = (it.detail ?? '').split('\n').filter(Boolean)
  return { count: lines.length || fallback, lines }
}

/** 结论差异的读取状态：没有对比为 null；端点读不出（基线是没提交的设计事件、只有日期）为 error */
export type DiffStatus = 'loading' | 'ok' | 'error' | null
/** 中段「基于它的结论：…」的一句（R-20：读不到时直说，不写「没有变化」） */
export function compareSummary(status: DiffStatus, n: { add: number; mod: number; del: number }): string {
  if (status === 'error') return UNREADABLE_DIFF
  if (status === 'loading') return '读取中…'
  return [n.add && `新增 ${n.add}`, n.mod && `修订 ${n.mod}`, n.del && `取代 ${n.del}`].filter(Boolean).join(' · ') || '没有变化'
}
export const UNREADABLE_DIFF = '读不到这个基线的结论差异'

/** R-13：锚点端点的文档 → reworkList 的 anchors（没有 summary 的不算一份完整的核对结果） */
export function anchorCheckInput(doc: AnchorsPayload | null): AnchorCheck | null {
  return doc?.summary ? anchorCheckOf({ anchors: doc.anchors as AnchorCheck['anchors'], summary: doc.summary, unreadable: doc.unreadable }) : null
}

/** 一条结论落在哪些模块（模块、不变式、规则落点 u:module: / u:order: 都映射到模块；领域规则没有模块） */
export function conclusionModules(index: Pick<ModelIndex, 'modules' | 'principles'>, conclusion: string): string[] {
  const out = new Set<string>()
  for (const l of index.principles?.landings ?? []) {
    if (l.conclusion !== conclusion) continue
    const m = landingModule(l.ref)
    if (m && index.modules.has(m)) out.add(m)
  }
  return [...out]
}
/** #18：一件核对落在哪些模块——有所属模块即它；否则键里点名的结论（`cl:<id>`）的落点模块 */
export function todoModules(t: Pick<TodoItem, 'key' | 'module'>, modulesOf: (conclusion: string) => string[]): string[] {
  if (t.module) return [t.module]
  const seg = t.key.split(':')
  const i = seg.indexOf('cl')
  return i >= 0 && seg[i + 1] ? modulesOf(seg[i + 1].replace(/@v\d+$/, '')) : []
}
/**
 * #16：「落到」的一项写人话——模块写名字；不变式「<模块> 的不变式」；规则落点「<模块> 的依赖规则」/「<父> 的次序规则 <规则>」；
 * 领域规则「领域规则 <编号>」。module = 能跳去的模块（领域规则没有）
 */
export function landingText(
  l: Pick<LandingRow, 'kind' | 'ref' | 'name'>,
  moduleName: (id: string) => string | undefined,
): { text: string; module: string | null } {
  const m = landingModule(l.ref)
  const mn = m ? (moduleName(m) ?? m) : ''
  if (l.kind === 'domain-rule') return { text: `领域规则 ${l.name ?? l.ref.replace(/^sd:.*#rule:/, '')}`, module: null }
  if (l.kind === 'invariant') return { text: `${mn} 的不变式`, module: m }
  if (l.kind === 'rule') {
    const order = /^u:order:[^/]+\/(.+)$/.exec(l.ref)
    return { text: order ? `${mn} 的次序规则 ${order[1]}` : `${mn} 的依赖规则`, module: m }
  }
  return { text: l.name ?? mn, module: m }
}
/**
 * #17：履历事件行的一句人话——设计取标题，提交取说明的第一行（去掉 `model(<项目>):` 这类前缀）；
 * 改动只写计数（新增 / 修订 / 取代），不逐条铺开；编号与全文放悬停
 */
export function eventSummary(e: Pick<HistoryEventRow, 'title' | 'changes' | 'commit' | 'design'>): { text: string; counts: string; hover: string } {
  const first = e.title.split('\n')[0].replace(/^[\w.-]+(\([^)]*\))?!?:\s*/, '')
  const n = { add: 0, revise: 0, supersede: 0 }
  for (const c of e.changes) if (c.op in n) n[c.op as keyof typeof n]++
  const counts = [n.add && `新增 ${n.add}`, n.revise && `修订 ${n.revise}`, n.supersede && `取代 ${n.supersede}`].filter(Boolean).join(' · ')
  const id = e.commit ? `提交 ${e.commit.slice(0, 8)}` : e.design ? `设计 ${e.design}` : ''
  return { text: first, counts, hover: [id, e.title].filter(Boolean).join('\n') }
}
