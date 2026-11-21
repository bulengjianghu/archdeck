/**
 * 画布场景的结构视角（ADR-0031、ADR-0032）：束与元素级边的显隐、走线与编码数据，节点的指标、影响面、环、表面与跨界折叠角标。
 * 结构边与交互边并集布局（L15，第七轮 T6）：节点位置与走线都取同一份布局（V12 由构造保证），这里只按边 ID 取走线——
 * 内部边取 elk 的正交走线，框外边与交互视角一样按画出来的这一组走线、分配轨道（outsideRoutes），共用件的边画成曲线（同 O10），
 * 分层总览的带间边取排布给出的竖线与右侧通道、核心模块的跨层依赖取核心跨层边的曲线（同 O4）。
 *   L21：一对节点同方向一条束（desk.facts.structureDisplay 已按显示偏好过滤）：只引类型收起（typeOnly）、只看交互使用（invokesOnly）、
 *   只看未解释（uncoveredOnly），基线外违规、环上、逆稳定照画；一端是边界节点的束跨界折叠（节点朝外一侧「界外 入 N · 出 M」），悬停或选中一端时画出；
 *   选中束时聚焦（与两端相连的束之外变淡），并反向高亮它承载的交互（L22）。
 *   C6、L20：被依赖方表面展开时束散开为元素级边，接到元素端口（越过入口、整模块接到节点本体），同样随只引类型 / 只看交互使用过滤。
 *   O13：共用件与使用者之间的束缺省不画，聚焦任一端时画；反向依赖（U12）、违规（U15）、在环中（Y4）的照画；「共用 ×N」按依赖计。
 *   O13③：分层总览带间画层间的束，带内不画；核心模块（与架上共用件）的跨层依赖按对合成一条，只在聚焦它时画。
 *   L27：选中给一跳底、悬停叠加一跳（聚焦变淡是共享通道）；跨界折叠、共用件、核心跨层依赖、边界节点的边对两者都画。
 *   K15b：面板显式查询影响面时（视图状态 impactQuery）按方向投影到本层，节点标方向与距离、可能波及浅一档（K15d），闭包外变淡；悬停照常叠加。
 *   L17、L20①：节点标「入 Ca · 出 Ce · 表面 W」与不稳定度三档；Y4：本层环编号常显（不受「代码事实」开关影响）。
 *   U16：没有代码事实时只画允许边（mayDependOn 的投影），画布角说明。
 */
import {
  DEP_FORMS,
  chipDeps,
  isTarget,
  levelImpact,
  moduleName,
  type LevelImpactHit,
  nodeOf,
  shelfOf,
  type AllowedEdge,
  type Bundle,
  type ChipDep,
  type DepForm,
  type DepTier,
  type ElementEdge,
  type ElementKind,
  type GovernanceReport,
  type LevelView,
  type ModelIndex,
  type ViewEdge,
  type ViolationStatus,
} from '@/model'
import {
  chipBundleId,
  labelWidth,
  linkRoute,
  restEdgeId,
  outsideRoutes,
  routeOverlay,
  type Box,
  type EdgeRoute,
  type Point,
  type PositionedView,
} from '../layout'
import { composeLabel, type TagPart } from '../labels'
import type { CanvasInput, DepEdgeKind, DepEdgeLook, DepViolation } from './types'
import { bundleFocusOfPair, bundleRoutes } from './bundles'

/** L16：结构边形态的名称（悬停说明与图例） */
export const DEP_KIND_LABELS: Readonly<Record<DepEdgeKind, string>> = {
  use: '使用',
  assembly: '组装',
  subclass: '子类',
  implements: '端口实现',
  allowed: '允许依赖',
}

/** K14：依赖档的名称 */
export const DEP_TIER_LABELS: Readonly<Record<DepTier, string>> = { invokes: '交互使用', value: '值使用', type: '只引类型' }

/** K18：表面元素种类的名称 */
export const ELEMENT_KIND_LABELS: Readonly<Record<ElementKind, string>> = { port: '端口', operation: '操作', type: '类型', data: '数据' }

const VIOLATION_LABELS: Readonly<Record<ViolationStatus, string>> = { new: '新增', open: '无基线', known: '已知', allowed: '已豁免' }

/** U15：违规状态投到画布的三档红晕——新增与无基线为红晕、已知为淡红晕、已豁免为灰描边 */
export const violationLook = (status: ViolationStatus | undefined): DepViolation | undefined =>
  status === 'new' || status === 'open' ? 'new' : status === 'known' ? 'known' : status === 'allowed' ? 'allowed' : undefined

/** 线宽档（共享通道「聚合条数」，L18）：1 / 2–4 / ≥5——束按束内元素级边条数（T0 裁决 1） */
export const depWeight = (n: number): 1 | 2 | 3 => (n >= 5 ? 3 : n >= 2 ? 2 : 1)

const strongest = (forms: Iterable<DepForm>): DepForm => {
  const set = new Set(forms)
  return DEP_FORMS.find(f => set.has(f)) ?? 'use'
}
const TIERS: readonly DepTier[] = ['invokes', 'value', 'type']
const strongerTier = (ts: Iterable<DepTier>): DepTier | undefined => {
  const set = new Set(ts)
  return TIERS.find(t => set.has(t))
}

/** 一条要画的结构边（候选）：两端视图节点与编码数据 */
export interface DepItem {
  id: string
  from: string
  to: string
  look: DepEdgeLook
  /** 元素级边：所在的束（Bundle.id）；束与允许边为空 */
  bundle?: string
  /** C6：元素级边接到的元素名（走线终点在元素端口上） */
  element?: string
  /** O13③：分层总览中核心模块（或架上共用件）的跨层依赖——只在聚焦一端时画，画成曲线 */
  chip?: boolean
}

export interface StructureScene {
  /** ADR-0091 L69、L71（审核 F3）：事实态收束时节点右上角的 ×n（和选中节点之间的模块依赖条数）与收成一束的带里亮起的模块 */
  bundleCounts: Map<string, number>
  bundleLit: Set<string>
  /** 有代码事实（结构边）还是只有允许依赖图（U16） */
  facts: boolean
  /** 本层的全部候选结构边（含收起的） */
  items: DepItem[]
  /** 画出来的结构边（束、散开的元素级边、跨层依赖） */
  shown: DepItem[]
  /** 画出来的边的走线 */
  routes: Map<string, EdgeRoute>
  /** L15、B1：收起的只引类型束条数（照画的不计） */
  typeOnlyHidden: number
  /** B1：只看交互使用时收起的值使用束条数 */
  valueHidden: number
  /** B4：只看未解释时收起的已解释束条数 */
  coveredHidden: number
  /** L42（F9）：静息态收起的可推出束条数 */
  reducibleHidden: number
  /** L42（F10）：静息态收起的环内束条数 */
  cycleHidden: number
  /** 画布角的说明（U16 / 正在读取） */
  note: string | null
  /** K15b：本层节点 → 方向与最短距离（K15d 的可能波及）；没有查询影响面时为 null */
  impact: Map<string, LevelImpactHit> | null
  /** K15：选中的模块所在的节点 */
  impactSelf: string | null
  /** L27：与聚焦节点相连的节点——选中的一跳 ∪ 悬停的一跳；影响面查询生效时只有悬停的一跳；没有聚焦时为 null */
  near: Set<string> | null
  /** L27：悬停节点的一跳（叠加在影响面查询之上，inImpact 用）；没有悬停时为 null */
  hoverNear: Set<string> | null
  /** 选中的依赖（`sel=d:`）对应的束（与它散开的元素级边） */
  selected: Set<string>
  /** B3：选中束时留在聚焦里的束（与两端相连的）；没有选中束时为 null */
  focus: ReadonlySet<string> | null
  /** L22 反向：选中束承载的交互（K17 覆盖明细，关系 ID）；没有选中束时为空 */
  carried: string[]
  /** B2：本层节点 → 跨界折叠的束（入 / 出与另一端的名字） */
  cross: Map<string, { in: number; out: number; targets: string[]; side: 'top' | 'bottom' | 'left' | 'right' }>
}

const ruleText = (r: Bundle['ruling']): string => {
  if (r.verdict === 'violation')
    return `违规（${VIOLATION_LABELS[r.status!]}）：${[...new Set(r.violations.map(v => v.reason))].slice(0, 3).join('；')}${r.violations.length > 3 ? ` 等 ${r.violations.length} 条` : ''}`
  if (r.verdict === 'allowed') return `允许：${r.allowedBy.map(b => b.text).join('；')}`
  return '无规则约束'
}

const elementText = (e: ElementEdge): string =>
  e.element ? `${e.element.name}（${ELEMENT_KIND_LABELS[e.element.kind]}）` : e.bypass ? '越过入口（接到模块本体）' : '整模块'

/** L21①、L16a④：一条束的编码数据与悬停说明——最强形态与档、元素级边条数、各形态与元素、覆盖、规则判定、逆稳定 */
export function bundleItem(idx: ModelIndex | null, b: Bundle, own: readonly ElementEdge[]): DepItem {
  const name = (id: string) => (idx ? moduleName(idx, id) : id)
  const lines = [
    `束：${name(b.fromModule)} → ${name(b.toModule)}（${DEP_KIND_LABELS[b.form]} · ${DEP_TIER_LABELS[b.tier]}）`,
    `元素级边 ${b.edges.length} 条 · 文件依赖 ${b.files} 条${b.bypass ? ` · 越过入口 ${b.bypass} 条` : ''}`,
  ]
  for (const f of b.forms) {
    const list = own.filter(e => e.form === f)
    if (!list.length) continue
    const shown = list.slice(0, 8).map(e => `${elementText(e)} ${DEP_TIER_LABELS[e.tier]}`)
    lines.push(`${DEP_KIND_LABELS[f]}：${shown.join('、')}${list.length > 8 ? ` 等 ${list.length} 个` : ''}`)
  }
  const c = b.coverage
  const facts = [c.implementers ? `端口实现 ${c.implementers}` : '', c.subclass ? `子类 ${c.subclass}` : '', c.assembly ? `组装 ${c.assembly}` : '']
    .filter(Boolean)
    .join('、')
  lines.push(`交互覆盖 ${c.relations.length} 条${facts ? `；事实覆盖：${facts}` : ''}`)
  if (b.unexplained) lines.push('未解释：有调用而没有交互关系覆盖（K7）')
  lines.push(ruleText(b.ruling))
  if (b.againstStability) lines.push(`逆稳定（提示）：依赖方 I ${b.againstStability.from.toFixed(2)} 依赖更易变的 I ${b.againstStability.to.toFixed(2)}（U17）`)
  const violation = b.ruling.verdict === 'violation' ? violationLook(b.ruling.status) : undefined
  return {
    id: b.id,
    from: b.from,
    to: b.to,
    look: {
      kind: b.form,
      tier: b.tier,
      fromModule: b.fromModule,
      toModule: b.toModule,
      deps: Math.max(1, b.edges.length),
      files: b.files,
      forms: b.forms,
      ...(b.mixed ? { elements: b.edges.length } : {}),
      ...(violation ? { violation } : {}),
      ...(b.unexplained ? { unexplained: true } : {}),
      ...(b.againstStability ? { against: b.againstStability } : {}),
      title: lines.join('\n'),
    },
  }
}

/** C6、L16a④：一条元素级边的编码数据——自己的形态与档，悬停另列元素名与种类；越过入口的接到节点本体并带记号 */
export function elementItem(idx: ModelIndex | null, e: ElementEdge, b: Bundle | undefined): DepItem {
  const name = (id: string) => (idx ? moduleName(idx, id) : id)
  const violation = b?.ruling.verdict === 'violation' ? violationLook(b.ruling.status) : undefined
  const lines = [
    `${DEP_KIND_LABELS[e.form]}（${DEP_TIER_LABELS[e.tier]}）：${name(e.fromModule)} → ${name(e.toModule)}`,
    `元素：${elementText(e)}`,
    `文件依赖 ${e.files.length} 条${
      e.files.length
        ? `：${e.files
            .slice(0, 3)
            .map(f => `${f.from}:${f.line}`)
            .join('、')}${e.files.length > 3 ? ' 等' : ''}`
        : ''
    }`,
  ]
  if (e.bypass) lines.push('越过入口：深层导入，没有经过模块入口（U18）')
  return {
    id: e.id,
    from: e.from,
    to: e.to,
    bundle: e.bundle,
    ...(e.element ? { element: e.element.name } : {}),
    look: {
      kind: e.form,
      tier: e.tier,
      fromModule: e.fromModule,
      toModule: e.toModule,
      deps: 1,
      files: e.files.length,
      ...(e.element ? { element: { name: e.element.name, kind: e.element.kind } } : {}),
      ...(e.bypass ? { bypass: true } : {}),
      ...(violation ? { violation } : {}),
      title: lines.join('\n'),
    },
  }
}

/** C6：散开的束里没接到元素端口的元素级边（端口封顶外的元素、越过入口、整模块）合成一条，接到节点本体——取最强形态与档，标「×N 其余」 */
export function restItem(idx: ModelIndex | null, b: Bundle, rest: readonly ElementEdge[]): DepItem {
  const base = bundleItem(idx, { ...b, edges: rest.map(e => e.id), forms: DEP_FORMS.filter(f => rest.some(e => e.form === f)) }, rest)
  const bypass = rest.some(e => e.bypass)
  const forms = DEP_FORMS.filter(f => rest.some(e => e.form === f))
  return {
    ...base,
    id: restEdgeId(b.id),
    bundle: b.id,
    look: {
      ...base.look,
      kind: strongest(forms),
      tier: strongerTier(rest.map(e => e.tier)) ?? b.tier,
      forms,
      deps: rest.length,
      elements: rest.length,
      rest: true,
      ...(bypass ? { bypass: true } : {}),
      title: [`接到节点本体的其余元素级边 ${rest.length} 条（端口封顶外的元素、越过入口、整模块；元素清单见面板「表面」一节）`, base.look.title].join('\n'),
    },
  }
}

/** U16：允许边的编码数据——点线、不带档与记号 */
function allowedItem(idx: ModelIndex | null, e: AllowedEdge): DepItem {
  const name = (id: string) => (idx ? moduleName(idx, id) : id)
  const rule = (r: AllowedEdge['rules'][number]) =>
    r.kind === 'layer'
      ? `层规则：「${name(r.at)}」可依赖「${name(r.to)}」`
      : r.kind === 'deps'
        ? `依赖白名单：「${name(r.at)}」可依赖「${name(r.to)}」`
        : `草图：「${name(r.at)}」可依赖「${name(r.to)}」`
  return {
    id: e.id,
    from: e.from,
    to: e.to,
    look: {
      kind: 'allowed',
      fromModule: e.fromModule,
      toModule: e.toModule,
      deps: 1,
      title: [`允许依赖：${name(e.fromModule)} → ${name(e.toModule)}`, ...e.rules.map(rule), '没有代码事实：不知道实际依赖（U16）'].join('\n'),
    },
  }
}

/** O13③、L21：核心模块（与架上共用件）的跨层依赖——一对节点一条束（chipDeps 已按对合成：最强形态与档，线宽按元素级边条数） */
export function chipItems(idx: ModelIndex, list: readonly ChipDep[]): DepItem[] {
  return list.map(e => {
    const violation = violationLook(e.violation)
    return {
      id: chipBundleId(e.from, e.to),
      from: e.from,
      to: e.to,
      chip: true,
      look: {
        kind: e.form,
        tier: e.tier,
        fromModule: e.fromModule,
        toModule: e.toModule,
        deps: Math.max(1, e.edges),
        files: e.files,
        forms: e.forms,
        ...(e.forms.length > 1 ? { elements: e.edges } : {}),
        ...(violation ? { violation } : {}),
        title: [
          `跨层依赖：${moduleName(idx, e.fromModule)} → ${moduleName(idx, e.toModule)}（${e.forms.map(f => DEP_KIND_LABELS[f]).join('、')} · ${DEP_TIER_LABELS[e.tier]}）`,
          `模块依赖 ${e.deps.length} 条 · 文件依赖 ${e.files} 条`,
          ...(e.violation ? [`违规（${VIOLATION_LABELS[e.violation]}）`] : []),
        ].join('\n'),
      },
    }
  })
}

/**
 * L26、L42：结构边的标签——角标之后先写词表里的异常（违规 = 基线外新增，U15；向上，F10 的结构视角判定；未解释，K17），再写结构视角自己的记号
 * （越过入口 C3、逆稳定 U17）。画布与几何检查器同读这一份。
 */
export function depLabel(look: Pick<DepEdgeLook, 'rest' | 'elements' | 'violation' | 'unexplained' | 'bypass' | 'against' | 'upward' | 'bundle'>): {
  label: string
  tags: TagPart[]
} {
  // ADR-0091（审核 F3）：事实态收成一束写「×N · k 个模块」（N 为模块依赖条数），同主张态
  const head = look.bundle
    ? `×${look.bundle.count} · ${look.bundle.modules} 个模块`
    : look.rest
      ? `×${look.elements} 其余`
      : look.elements
        ? `×${look.elements} 元素`
        : ''
  const tags: TagPart[] = [
    ...(look.violation === 'new' ? [{ tag: '违规' as const }] : []),
    ...(look.upward ? [{ tag: '向上' as const }] : []),
    ...(look.unexplained ? [{ tag: '未解释' as const }] : []),
  ]
  const label = [composeLabel(head, tags), look.bypass ? '越过入口' : '', look.against ? '逆稳定' : ''].filter(Boolean).join(' · ')
  return { label, tags }
}

/** 结构边在走线器里的外形（同并集布局里的结构边） */
export const depViewEdge = (e: Pick<DepItem, 'id' | 'from' | 'to'>): ViewEdge => ({
  id: e.id,
  kind: 'direct',
  from: e.from,
  to: e.to,
  type: 'calls',
  relationIds: [],
  mode: 'sync',
})

/** C6：节点到一个点（元素端口）的曲线（不参与布局的边接到元素时用） */
export function routeToPoint(a: Box | undefined, p: Point | undefined, b?: Box): EdgeRoute | undefined {
  if (!p) return linkRoute(a, b)
  return linkRoute(a, { x: p.x, y: p.y, w: 0, h: 0 })
}

/** B2：跨界折叠记号画在节点朝外的一侧——朝着折叠进来的另一端（边界节点）的平均方向 */
function outwardSide(pv: PositionedView, node: string, others: readonly string[]): 'top' | 'bottom' | 'left' | 'right' {
  const b = pv.nodes.get(node)
  const os = others.map(o => pv.nodes.get(o)).filter((x): x is Box => !!x)
  if (!b || !os.length) return 'top'
  const cx = b.x + b.w / 2
  const cy = b.y + b.h / 2
  const dx = os.reduce((n, o) => n + o.x + o.w / 2 - cx, 0) / os.length
  const dy = os.reduce((n, o) => n + o.y + o.h / 2 - cy, 0) / os.length
  return Math.abs(dy) >= Math.abs(dx) ? (dy < 0 ? 'top' : 'bottom') : dx < 0 ? 'left' : 'right'
}

/** 结构视角的场景派生；结构视角之外不调用 */
export function structureScene(input: CanvasInput, pv: PositionedView, focusIds: readonly string[], hoverFocus: string | null = null): StructureScene {
  const s = input.structure!
  const idx = input.index
  const view = pv.view
  const layered = view.mode === 'layered'
  const sv = s.view
  const disp = sv?.facts ? (s.display ?? null) : null
  const sel = input.selection
  const shelf = shelfOf(view)
  const isBoundary = (id: string) => id.startsWith('boundary:')
  const focused = (id: string) => focusIds.includes(id)
  const touches = (e: { from: string; to: string }) => focused(e.from) || focused(e.to)
  const cyc = s.cycles
  const inCycle = (e: { from: string; to: string }) => !!cyc && cyc.get(e.from) !== undefined && cyc.get(e.from) === cyc.get(e.to)

  const items: DepItem[] = []
  let shown: DepItem[] = []
  const selected = new Set<string>()
  let focus: ReadonlySet<string> | null = null
  let carried: string[] = []
  const cross: StructureScene['cross'] = new Map()
  const bundleCounts = new Map<string, number>()
  const bundleLit = new Set<string>()
  const factBundles: { id: string; from: string; to: string; focus: string; peer: string; spread?: boolean }[] = []

  if (sv && !sv.facts) {
    // U16：允许边——边界节点的只在聚焦其一端时画（同 L4），两端都是边界节点的只在聚焦时画
    items.push(...sv.edges.map(e => allowedItem(idx, e)))
    shown = items.filter(e => (isBoundary(e.from) || isBoundary(e.to) ? touches(e) : true))
  } else if (sv?.facts && disp) {
    const byBundle = new Map<string, ElementEdge[]>()
    for (const e of sv.elementEdges) byBundle.set(e.bundle, [...(byBundle.get(e.bundle) ?? []), e])
    const bundles = new Map(sv.bundles.map(b => [b.id, b]))
    const picked = disp.focus ? bundles.get(disp.focus.bundle) : undefined
    focus = disp.focus ? disp.focus.bundles : null
    // L22 修订（ADR-0087）：反查按承载链命中（K20），不按覆盖关系（K17）；束合了几对模块依赖时取并集
    // 成员与面板反查同一个函数（facts.depSelection，Codex 审核第 4 条）：选中的是一条模块依赖时只取它
    carried = picked ? [...new Set((disp.focus?.deps ?? picked.deps).flatMap(k => input.depCarries?.get(k)?.carries ?? []))] : []
    // 选中的束不论过滤照画
    const list = picked && !disp.shown.some(b => b.id === picked.id) ? [...disp.shown, picked] : [...disp.shown]
    const keep = (b: Bundle) => {
      if (b.id === picked?.id) return true
      // O13②：共用件——聚焦一端、违规、在环中、反向依赖（共用件依赖使用者，U12）照画
      if (shelf.has(b.from) || shelf.has(b.to)) return touches(b) || disp.anomalies.has(b.id) || inCycle(b) || (shelf.has(b.from) && !shelf.has(b.to))
      return true
    }
    // 第二十六轮（ADR-0086、ADR-0087）：表面点阵撤掉、束不再散开到元素（元素级信息在输入输出与承载链）
    for (const b of list.filter(keep)) items.push(bundleItem(idx, b, byBundle.get(b.id) ?? []))
    // F10：向上的束（依赖违背算出的层）标「向上」；L43：照画的例外画得最醒目
    for (const e of items) {
      const b = e.bundle ?? e.id
      if (disp.upward?.has(b)) e.look = { ...e.look, upward: true }
      if (disp.anomalies.has(b)) e.look = { ...e.look, exception: true }
    }
    shown = [...items]
    if (picked) for (const e of items) if (e.id === picked.id || e.bundle === picked.id) selected.add(e.id)
    // B2：跨界折叠——一端是边界节点、没画出来的（不含照画的）束，按本层那一端节点计入、记下另一端
    const drawn = new Set(list.map(b => b.id))
    const name = (id: string) => {
      const m = view.nodes.find(n => n.id === id)?.moduleId ?? id
      return idx ? moduleName(idx, m) : m
    }
    const others = new Map<string, string[]>()
    const targets = new Map<string, string[]>()
    for (const b of sv.bundles) {
      if (disp.reach.get(b.id) !== 'cross' || drawn.has(b.id) || disp.anomalies.has(b.id)) continue
      // 与 cross 计数同口径：被档位、未解释过滤收起的不算折叠
      if ((b.tier === 'type' && !s.typeOnly) || (b.tier === 'value' && s.invokesOnly) || (s.uncoveredOnly && !b.unexplained)) continue
      const outward = isBoundaryNode(idx, view, b.from) ? 'in' : 'out'
      const inner = outward === 'in' ? b.to : b.from
      const other = outward === 'in' ? b.from : b.to
      others.set(inner, [...(others.get(inner) ?? []), other])
      targets.set(inner, [...(targets.get(inner) ?? []), `${outward === 'in' ? '入' : '出'} ${name(other)}`])
    }
    for (const [node, c] of disp.cross)
      if (c.in + c.out > 0) cross.set(node, { ...c, targets: targets.get(node) ?? [], side: outwardSide(pv, node, others.get(node) ?? []) })
  }

  // O13③：聚焦（或选中的依赖一端是）核心模块 / 架上共用件时，补它的跨层依赖（按对合成一条）
  if (layered && sv?.facts && idx && s.report) {
    const chipIds = new Set(view.nodes.filter(n => n.role === 'core' || n.role === 'shared').map(n => n.id))
    const wanted = new Set<string>()
    for (const id of focusIds) if (chipIds.has(id)) wanted.add(id)
    if (sel?.kind === 'dep') for (const id of sel.id.split('->')) if (chipIds.has(id)) wanted.add(id)
    // ADR-0091 L71（审核 F3）：选中一束（b:）时它的聚焦端也聚焦（同主张态：上一次选中的模块优先），这一束散开（不收）
    const pair = sel?.kind === 'pair' ? sel.id : null
    if (pair) {
      const f = bundleFocusOfPair(view, pair, input.bundleFocus ?? null)
      if (f && chipIds.has(f)) wanted.add(f)
    }
    const raw = chipDeps(idx, view, s.report, wanted)
    const grouped = groupFactBundles(idx, view, s.report, raw, wanted, pair)
    const chips = [...chipItems(idx, grouped.keep), ...grouped.merged.map(g => g.item)]
    items.push(...chips)
    shown.push(...chips)
    if (sel?.kind === 'dep') for (const c of chips) if (`${c.look.fromModule}->${c.look.toModule}` === sel.id) selected.add(c.id)
    if (pair) for (const g of grouped.merged) if (g.item.look.bundle?.pair === pair) selected.add(g.item.id)
    for (const [n, c] of grouped.counts) bundleCounts.set(n, c)
    for (const g of grouped.merged) {
      for (const m of g.item.look.bundle!.members) bundleLit.add(m)
      factBundles.push({ id: g.item.id, from: g.item.from, to: g.item.to, focus: g.focus, peer: g.peer })
    }
    for (const o of grouped.opened) {
      bundleLit.add(o.peer)
      factBundles.push({ ...o, spread: true })
    }
    // 审核 S1（同主张态）：收束时聚焦节点所在带的带对带依赖线不画
    const bandIds = new Set((view.bands ?? []).map(b => b.layerId))
    const focusBands = new Set([...wanted].flatMap(f => view.nodes.find(n => n.id === f)?.layerId ?? []))
    if (factBundles.length)
      shown = shown.filter(e => e.chip || !(bandIds.has(e.from) && bandIds.has(e.to) && (focusBands.has(e.from) || focusBands.has(e.to))) || selected.has(e.id))
  }

  // Codex 审核第 4 条：选中的依赖在本层没有画着的线（带内直连、本层没有它的束）时，按它的成员（与面板反查同一份）临时画出当前线
  if (sel?.kind === 'dep' && sv?.facts && idx && s.report && s.pick?.deps.length && !selected.size) {
    const only = new Set(s.pick.deps)
    const picks = chipItems(idx, chipDeps(idx, view, s.report, new Set(), { only, sameLayer: true })).filter(c => !items.some(x => x.id === c.id))
    items.push(...picks)
    shown.push(...picks)
    for (const c of picks) selected.add(c.id)
    if (!carried.length) carried = [...new Set(s.pick.deps.flatMap(k => input.depCarries?.get(k)?.carries ?? []))]
  }

  // 走线（L15，并集布局）：与交互边同一个走线器——布局给出的按 ID 取；普通层次的框外边按画出来的这一组走线（同 L11），
  // 共用件的边为曲线（同 O10），接到元素时曲线的终点落在元素端口上
  const routes = new Map<string, EdgeRoute>()
  // L33：框外的结构边按实际标签文字估宽交给分轨与标签避让
  const outer = shown.filter(e => !e.chip)
  const sizes = new Map(
    outer.flatMap(e => {
      const t = depLabel(e.look).label
      return t ? [[e.id, { w: labelWidth(t), h: 18 }] as const] : []
    }),
  )
  // C2（ADR-0081）：本层内的依赖线与分层总览的跨层依赖另行走线（routeOverlay，依赖线不进布局），框外的与此刻画出来的一起分轨（outsideRoutes）
  const isOut = (e: { from: string; to: string }) => e.from.startsWith('boundary:') || e.to.startsWith('boundary:')
  const overlay = routeOverlay(
    pv,
    shown
      .filter(e => (layered || !isOut(e)) && !shelf.has(e.from) && !shelf.has(e.to))
      .map(e => ({ id: e.id, from: e.from, to: e.to, ...(sizes.has(e.id) ? { label: sizes.get(e.id)! } : {}) })),
  )
  const outside = layered ? new Map<string, EdgeRoute>() : outsideRoutes(pv, outer.filter(isOut).map(depViewEdge), sizes, overlay.size ? overlay : undefined)
  for (const e of shown) {
    const r =
      outside.get(e.id) ??
      overlay.get(e.id) ??
      (shelf.has(e.from) || shelf.has(e.to) ? routeToPoint(pv.nodes.get(e.from), undefined, pv.nodes.get(e.to)) : undefined)
    if (r) routes.set(e.id, r)
  }

  // ADR-0091 L72：收成一束的跨层依赖与主张态同一个走线器（落到带边、绕开中间的层、不进带头一行）
  if (factBundles.length) for (const [id, r] of bundleRoutes(pv, factBundles)) routes.set(id, r)

  // K15b：查询的影响面按方向投影到本层
  let impact: StructureScene['impact'] = null
  let impactSelf: string | null = null
  if (s.impact && idx) {
    const imp = s.impactMode === 'in' ? { ...s.impact, outgoing: [] } : s.impactMode === 'out' ? { ...s.impact, incoming: [] } : s.impact
    impact = levelImpact(idx, view, imp)
    const m = s.impact.module
    impactSelf = pv.nodes.has(m) ? m : pv.nodes.has(`boundary:${m}`) ? `boundary:${m}` : nodeOf(idx, view, new Set(view.nodes.map(n => n.id)), m)
  }

  // L27 聚焦变淡：与聚焦节点之间有画出来的结构边的节点照常——选中给底、悬停叠加；分层总览只有核心模块、共用件参与聚焦（同交互视角）
  const focusable = (id: string) => pv.nodes.has(id) && (!layered || view.nodes.some(n => n.id === id && (n.role === 'core' || n.role === 'shared')))
  const hop = (f: string) => {
    const set = new Set([f])
    for (const e of shown) {
      if (e.from === f) set.add(e.to)
      if (e.to === f) set.add(e.from)
    }
    return set
  }
  const hoverNear = hoverFocus && focusable(hoverFocus) ? hop(hoverFocus) : null
  const hops = focusIds.filter(focusable).map(hop)
  // L42：选中环组时环的成员照常、其余变淡（环内的束由 structureDisplay 画出）
  const cycleSel = sel?.kind === 'cycle' && cyc ? new Set([...cyc].filter(([, no]) => String(no) === sel.id).map(([n]) => n)) : null
  if (cycleSel?.size) hops.push(cycleSel)
  // 影响面查询生效时闭包代替选中的一跳，悬停照常叠加
  const near = impact ? hoverNear : hops.length ? new Set(hops.flatMap(x => [...x])) : null

  const hidden = disp?.hidden ?? { type: 0, value: 0, covered: 0, cross: 0 }
  const note = s.note ?? (sv && !sv.facts ? sv.note : null)
  return {
    facts: !!sv?.facts,
    items,
    shown,
    routes,
    typeOnlyHidden: hidden.type,
    valueHidden: hidden.value,
    coveredHidden: hidden.covered,
    reducibleHidden: hidden.reducible ?? 0,
    cycleHidden: hidden.cycle ?? 0,
    note,
    impact,
    impactSelf,
    near,
    hoverNear,
    selected,
    focus,
    carried,
    cross,
    bundleCounts,
    bundleLit,
  }
}

/** B2、L14：本层的边界节点——外部（boundary:）、边界角色（port / adapter）与目标态模块（同 desk.facts 的 boundaryNodes） */
function isBoundaryNode(idx: ModelIndex | null, view: PositionedView['view'], id: string): boolean {
  const n = view.nodes.find(x => x.id === id)
  if (!n) return id.startsWith('boundary:')
  return n.role === 'boundary' || !!n.rim || (!!idx && idx.modules.has(n.moduleId) && isTarget(idx, n.moduleId))
}

/** K15b：影响面查询生效时节点是否不变淡（自身、闭包内、悬停的一跳 L27；分层总览的核心块与架上共用件跟随它所在的带） */
export function inImpact(scene: StructureScene, n: { id: string; layerId?: string }): boolean {
  const imp = scene.impact
  if (!imp) return true
  const hit = (id: string) => id === scene.impactSelf || imp.has(id) || !!scene.hoverNear?.has(id)
  return hit(n.id) || (!!n.layerId && hit(n.layerId))
}

/**
 * ADR-0091 L71（审核 F3，01 2-2「对照、事实态同一套收束」）：事实态里选中模块（或共用件）的跨层依赖按对端所在的层收束——
 * 对端在另一个层模块（带）里、涉及 ≥ 2 个模块：每个方向收成一根到带边，写「×N · k 个模块」（N 模块依赖条数，k 模块数），
 * 形态与档取最强，违规取最重（新增 > 已登记 > 已豁免）；只到一个模块的、同带的、到框外芯片的照旧逐对。选中这一束（b:）时它散开（不收）。
 */
export function groupFactBundles(
  index: ModelIndex,
  view: LevelView,
  report: Pick<GovernanceReport, 'moduleDeps'>,
  chips: readonly ChipDep[],
  focus: ReadonlySet<string>,
  selectedPair: string | null,
): {
  keep: ChipDep[]
  merged: { item: DepItem; focus: string; peer: string; depKeys: string[] }[]
  counts: Map<string, number>
  /** 选中而散开的那一束里的逐对（画布按散开的逐条线走线，同主张态 X1） */
  opened: { id: string; from: string; to: string; focus: string; peer: string }[]
} {
  const bandIds = new Set((view.bands ?? []).map(b => b.layerId))
  const bandOf = (id: string) => (bandIds.has(id) ? id : (view.nodes.find(n => n.id === id)?.layerId ?? null))
  const depth = (index.pathOf.get(view.parentId)?.length ?? 1) - 1
  /** 依赖另一端落到带里的哪个模块（带内的直接子模块；k 的计数单位，同主张态） */
  const moduleIn = (m: string) => {
    const p = index.pathOf.get(m) ?? []
    return p[depth + 2] ?? p[depth + 1] ?? m
  }
  const counts = new Map<string, number>()
  type G = { focus: string; peer: string; dir: 'out' | 'in'; chips: ChipDep[]; mods: Set<string> }
  const groups = new Map<string, G>()
  const keep: ChipDep[] = []
  for (const c of chips) {
    const f = focus.has(c.from) ? c.from : focus.has(c.to) ? c.to : null
    const other = f === c.from ? c.to : c.from
    if (f) counts.set(other, (counts.get(other) ?? 0) + c.deps.length)
    const ob = f ? bandOf(other) : null
    if (!f || !ob || other.startsWith('boundary:') || ob === bandOf(f)) {
      keep.push(c)
      continue
    }
    const dir = c.from === f ? 'out' : 'in'
    const key = `${f}|${dir}|${ob}`
    const g = groups.get(key) ?? groups.set(key, { focus: f, peer: ob, dir, chips: [], mods: new Set() }).get(key)!
    g.chips.push(c)
    for (const k of c.deps) {
      const d = report.moduleDeps.get(k)
      if (d) g.mods.add(moduleIn(dir === 'out' ? d.to : d.from))
    }
  }
  const merged: { item: DepItem; focus: string; peer: string; depKeys: string[] }[] = []
  const opened: { id: string; from: string; to: string; focus: string; peer: string }[] = []
  const ORDER: readonly (DepViolation | undefined)[] = ['new', 'known', 'allowed']
  for (const g of groups.values()) {
    const [from, to] = g.dir === 'out' ? [g.focus, g.peer] : [g.peer, g.focus]
    const pair = `${from}=>${to}`
    if (g.mods.size < 2 || pair === selectedPair) {
      keep.push(...g.chips)
      if (g.mods.size >= 2) for (const c of g.chips) opened.push({ id: c.id, from: c.from, to: c.to, focus: g.focus, peer: g.dir === 'out' ? c.to : c.from })
      continue
    }
    const depKeys = [...new Set(g.chips.flatMap(c => c.deps))]
    const forms = DEP_FORMS.filter(f => g.chips.some(c => c.forms.includes(f)))
    const tier = g.chips.map(c => c.tier).reduce((a, b) => (DEP_TIER_RANK[a] <= DEP_TIER_RANK[b] ? a : b))
    const violation = ORDER.find(v => v && g.chips.some(c => violationLook(c.violation) === v))
    const members = [...new Set(g.chips.map(c => (g.dir === 'out' ? c.to : c.from)))]
    const fromModule = view.nodes.find(n => n.id === from)?.moduleId ?? from
    const toModule = view.nodes.find(n => n.id === to)?.moduleId ?? to
    merged.push({
      focus: g.focus,
      peer: g.peer,
      depKeys,
      item: {
        id: `chip:bundle:${from}->${to}`,
        from,
        to,
        chip: true,
        look: {
          kind: forms[0] ?? 'use',
          tier,
          fromModule,
          toModule,
          deps: g.chips.reduce((n, c) => n + Math.max(1, c.edges), 0),
          files: g.chips.reduce((n, c) => n + c.files, 0),
          forms,
          ...(violation ? { violation } : {}),
          bundle: { count: depKeys.length, modules: g.mods.size, members, pair },
          title: [
            `收束（ADR-0091）：${moduleName(index, fromModule)} → ${moduleName(index, toModule)}，${g.mods.size} 个模块、模块依赖 ${depKeys.length} 条；单击散开`,
            ...g.chips.map(c => `  ${moduleName(index, c.fromModule)} → ${moduleName(index, c.toModule)}（${c.deps.length} 条）`),
          ].join('\n'),
        },
      },
    })
  }
  return { keep, merged, counts, opened }
}

const DEP_TIER_RANK: Readonly<Record<DepTier, number>> = { invokes: 0, value: 1, type: 2 }

/**
 * 审核 F2、F3：一对视图节点（b:<a>=><b>）在事实态画布上那一束（或一根）的模块依赖键——与画布同一个函数（chipDeps + groupFactBundles）；
 * 束面板的「依赖」读它。不是分层总览、两端都不是带内模块时为 null
 */
export function bundleDepKeys(
  index: ModelIndex,
  view: LevelView,
  report: Pick<GovernanceReport, 'moduleDeps' | 'violations'>,
  pair: string,
  prefer?: string | null,
): string[] | null {
  if (view.mode !== 'layered') return null
  const f = bundleFocusOfPair(view, pair, prefer ?? null)
  if (!f) return null
  const raw = chipDeps(index, view, report, new Set([f]))
  const g = groupFactBundles(index, view, report, raw, new Set([f]), null)
  const hit = g.merged.find(m => m.item.look.bundle?.pair === pair)
  if (hit) return hit.depKeys
  const [a, b] = pair.split('=>')
  const one = raw.find(c => c.from === a && c.to === b)
  return one ? one.deps : null
}
