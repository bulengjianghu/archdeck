/**
 * DeskState 的架构治理派生（desk.facts，ADR-0015）：代码事实由源码同步取得，治理报告、本层投影与门禁问题调用模型层（K、U、Y）。
 * 只对当前版本（K8）；画布叠加只在交互视角、「代码事实」开启时（K9）。
 * 结构视图（ADR-0031）：本层结构边、指标与影响面；没有代码事实时只有允许依赖图（U16）。
 * 模块表面与承载链（ADR-0032）：束与元素级边、表面、越过入口、承载，以及结构视角画布按显示偏好过滤、聚焦、跨界折叠与表面展开的派生（structureDisplay）。
 */
import { computed, ref, type ComputedRef, type Ref, type ShallowRef } from 'vue'
import {
  ioPortFocus,
  ioAvailability,
  ioProjection,
  portOrder,
  type IoProjection,
  type IoSubject,
  type IoModuleProjection,
  carriersOf,
  layerInnerCounts,
  tierOf,
  stratumByKey,
  undrawnDeps,
  undrawnSummary,
  type UndrawnSummary,
  strataMetrics,
  type StratumMetrics,
  elementSub,
  interactionBundle,
  isTarget,
  surfaceMetrics,
  surfaceOf,
  type Bundle,
  type Carrier,
  type ElementEdge,
  type ElementKind,
  type ExportedSymbol,
  type Frame,
  type InteractionBundle,
  type ModuleSurface,
  type SurfaceElement,
  type SurfaceMetrics,
  type SurfaceSource,
  againstStabilityOf,
  hasStructureEdge,
  isolatedInteractions,
  impactOf,
  levelImpact,
  levelTiers,
  tierBandLabel,
  layerUpward,
  gradeBundles,
  forcedExceptions,
  shelfOf,
  type BundleGrading,
  splitSignals,
  tierNoteText,
  tierView,
  type LevelTiers,
  type UpwardEdge,
  type SplitSignals,
  moduleMetrics,
  structureMetrics,
  structureView,
  depsBetween,
  collaborationsOf,
  describeModule,
  entryResolver,
  gateIssues as gateOf,
  governanceReport,
  assignFiles as assignFilesForFacts,
  type ConfirmStatus,
  levelAssembly,
  levelFacts,
  portEntry,
  portIssues,
  portPanel,
  summarizeLedger,
  unclassifiedRelations,
  type AssemblyFact,
  type PortPanel,
  type SubclassFact,
  type Confirmation,
  type GovernanceReport,
  type Issue,
  type LedgerSummary,
  type LevelAssembly,
  type LevelCycle,
  type LevelFacts,
  type LevelView,
  type ModelIndex,
  type ModuleDep,
  type ModuleDetail,
  type ModuleMetrics,
  type ModuleMetricsDetail,
  type Impact,
  type StructureView,
  type FileDep,
  parseDesignSketches,
  sketchLifetime,
  type RawFile,
  countHiddenByCurrentOnly,
  levelContrast,
  nodeOf,
  type LevelContrast,
  matrixLocate,
  matrixProjection,
  matrixTargets,
  type Coupling,
  type MatrixGrain,
  type MatrixProjection,
} from '@/model'
import { type LayoutTiers } from '@/layout/layout'
import { toLayoutTiers } from './layoutLinks'
import { placeCursor, stepMember, stepPlace, type PlaceCursor } from './places'
import { lensOf, type ViewState } from '../../transition'
import type { SourceSyncPort } from '../ports'
import type { FileDerivations } from './files'

export interface FactsInputs {
  state: ShallowRef<ViewState>
  index: ShallowRef<ModelIndex | null>
  view: ComputedRef<LevelView | null>
  files: FileDerivations
  sync: SourceSyncPort
  /** 设计版本没有代码事实（K8） */
  design: boolean
  /** X4：载荷附带的设计草图（U16：活动草图里层的 mayDependOn 一并画进允许依赖图） */
  sketches?: ShallowRef<{ design: string; file: RawFile }[]>
  /** 过渡（ADR-0086）：表面展开撤掉后不再读；参数留给 useDeskState 的现有传参，C 线删 setSurfaceAlways 时一起删 */
  surfaceAlways?: Readonly<Ref<boolean>>
}

/** C6、L20b：展开节点上一个元素的种类、扇入与所属子模块（本体为 null） */
export interface SurfaceInfo {
  kind: ElementKind
  fanIn: number
  sub: string | null
  /** L20④：使用它的模块（端口点悬停提示「扇入 N（使用它的模块）」） */
  users: string[]
}

/** 为什么没有代码事实，或正在取；源码清单读取失败也是 error（源码在本地是前提，G1） */
export type FactsStatus = 'ready' | 'loading' | 'design' | 'error'

/** B1、B4：结构视角画布的显示偏好（呈现层从 useStructurePrefs 读出后传入，不进视图状态；「总是展开表面」经 setSurfaceAlways 进布局同步） */
export interface StructureFilter {
  /** B1：只引类型的束画出 */
  typeOnly: boolean
  /** B1：只画交互使用档 */
  invokesOnly: boolean
  /** B4：只画未解释的束（Bundle.unexplained，T0 裁决 6） */
  uncoveredOnly: boolean
}

/** L21：束与边界节点的关系——两端都是本层兄弟 / 一端是边界节点（L14 边界、外部、目标态）/ 两端都是边界节点 */
export type BundleReach = 'sibling' | 'cross' | 'outer'

/** B1–B4、C6：结构视角画布要画的束与元素级边，及收起的计数、聚焦与表面展开（structureDisplay） */
export interface StructureDisplay {
  /** 画出的束，同 bundles 的顺序 */
  shown: Bundle[]
  /** 画出的元素级边：属于画出的束、被依赖方的表面展开且元素在展开集合里的（越过入口与整模块的边随展开一并给出） */
  elementEdges: ElementEdge[]
  /** 收起的束的条数：只引类型（B1）、只看交互使用时收起的值使用（B1）、只看未解释时收起的已解释（B4）、跨界折叠（B2）、可推出（L42，F9）、环内（L42，F10） */
  hidden: { type: number; value: number; covered: number; cross: number; reducible: number; cycle: number }
  /** L42（F9）：依赖方节点 → 静息态没画出来的可推出束（「另直连 N」） */
  direct: Map<string, Bundle[]>
  /** L42（F10）：环编号 → 环内静息态没画出来的束数（「环内 N 条」） */
  cycleHidden: Map<number, number>
  /** F10：依赖违背算出的层（「向上」）的束 */
  upward: Set<string>
  /** B2：本层节点 → 折叠进角标的跨界束的入 / 出条数 */
  cross: Map<string, { in: number; out: number }>
  /** 每条束与边界节点的关系 */
  reach: Map<string, BundleReach>
  /** 不论档位、过滤与折叠照画的束——逐条的例外（F10）：基线外违规、向上、逆稳定、未解释（L15a①、B1、B2；环上的按组，见 cycleHidden） */
  anomalies: Set<string>
  /** B3：选中束（K10 的 dep 选中）时与它两端相连的束；没有选中束时为 null */
  focus: { bundle: string; nodes: [string, string]; bundles: Set<string>; deps: string[] } | null
  /** C6：表面展开——模块 ID → 展开的元素名（null 为全部元素）；同 desk.facts.expansion */
  expanded: Map<string, Set<string> | null>
}

export function createFacts({ state, index, view, files, sync, design, sketches, surfaceAlways: _surfaceAlways = ref(false) }: FactsInputs) {
  const resource = sync.facts
  const status = computed<FactsStatus>(() => {
    if (design) return 'design'
    const r = resource.value
    if (!r) return files.payload.value === null ? 'loading' : 'error'
    return r.status === 'ok' ? 'ready' : r.status === 'loading' ? 'loading' : 'error'
  })
  /**
   * 代码事实到齐：事实已读到（status ready）且按需取的导出清单都到了（表面、束的档随导出清单重算）。
   * 计数（图例「只引类型 · N 条」、显示菜单、页脚预算）在这之前可能还会变；E2E 等画布根上的 data-facts="ready" 再读
   */
  const settled = computed(() => status.value === 'ready' && sync.exportsPending.value === 0)
  const error = computed(() => {
    const p = files.payload.value
    if (p?.status === 'error') return p.reason
    return resource.value?.status === 'error' ? resource.value.message : null
  })

  const report = computed<GovernanceReport | null>(() => {
    const r = resource.value
    const p = files.payload.value
    if (design || r?.status !== 'ok' || !index.value || !files.ownership.value || p?.status !== 'local') return null
    return governanceReport(index.value, files.ownership.value, p, r.value.deps, r.value.baseline)
  })

  /** K9、Y4（第二十六轮 C 线只换判断条件，ADR-0083）：对照、事实态的本层投影（主张态不给，取代原事实叠加开关）；画法由 G 改 */
  const level = computed<LevelFacts | null>(() =>
    report.value && index.value && view.value && !state.value.playback && lensOf(state.value) !== 'claim'
      ? levelFacts(index.value, view.value, report.value)
      : null,
  )

  /** L7 / L45：「只看现状」隐藏的目标态模块及其后代数（画布角留痕计数用）——呈现层不直接调模型层的计算，经这里取（U10，波 3 收敛 rule.violation） */
  const hiddenByCurrentOnly = computed<number | null>(() => {
    const idx = index.value
    return idx ? countHiddenByCurrentOnly(idx) : null
  })

  /** O12：交互视角、「组装」开关开启时组装事实与组装根在本层的投影（不参与布局） */
  const assembly = computed<LevelAssembly | null>(() =>
    report.value && index.value && view.value && !state.value.playback && state.value.toggles.assembly
      ? levelAssembly(index.value, view.value, report.value)
      : null,
  )

  /** U9：进问题提示的只有门禁错误 */
  const gateIssues = computed<Issue[]>(() => (report.value ? gateOf(report.value) : []))

  /** Q4：拦截记录摘要 */
  const ledger = computed<LedgerSummary | null>(() => (resource.value?.status === 'ok' ? summarizeLedger(resource.value.value.ledger) : null))

  /** U4、Q1：入口文件（访问面用） */
  const entryOf = computed(() =>
    index.value && files.ownership.value && files.payload.value?.status === 'local'
      ? entryResolver(index.value, files.ownership.value, files.payload.value)
      : null,
  )

  /** K10：选中的代码依赖叠加线 */
  const selectedDep = computed(() => {
    const s = state.value.selection
    if (s?.kind !== 'dep' || !report.value || !index.value || !view.value) return null
    const [from, to] = s.id.split('->')
    return { from, to, detail: depsBetween(index.value, view.value, report.value, from, to) }
  })

  /** Y5：选中的节点（模块或边界节点）所在的本层环；本层投影不可用时为 null（同 K9） */
  const selectedCycle = computed<LevelCycle | null>(() => {
    const s = state.value.selection
    const lv = level.value
    if (s?.kind !== 'module' || !lv || !view.value) return null
    const node = view.value.nodes.some(n => n.id === s.id) ? s.id : `boundary:${s.id}`
    const id = lv.cycles.get(node)
    return id === undefined ? null : (lv.levelCycles.find(c => c.id === id) ?? null)
  })

  /** Q1：模块的治理信息（生效的规则、出入的违规与未解释的交互、所在的环） */
  const moduleDetail = (id: string): ModuleDetail | null =>
    report.value && index.value && files.ownership.value && entryOf.value
      ? describeModule(index.value, files.ownership.value, report.value, entryOf.value, id)
      : null

  /** PC-4：模块的协作——跨子树边界的关系按方向与对端合并（只看描述，不要代码事实） */
  const collaborations = (id: string) => (index.value ? collaborationsOf(index.value, id) : [])

  /** K5：关系的证实与依据的模块依赖 */
  const relationFact = (id: string): (Omit<Confirmation, 'deps'> & { deps: ModuleDep[] }) | null => {
    const c = report.value?.relations.get(id)
    return c ? { ...c, deps: c.deps.map(k => report.value!.moduleDeps.get(k)!).filter(Boolean) } : null
  }

  // ── 端口（ADR-0029）：端口面板（K11）与画布的端口记号（L13）；有代码事实时实现者带证据档、并上「仅代码事实」的实现者，否则只按描述（设计版本） ──

  /** K11：一个端口（接口）的端口面板；不是接口为 null */
  const portOf = (id: string): PortPanel | null => (index.value ? portEntry(index.value, report.value, id) : null)
  /** K11：模块的端口一节——它声明的接口中算端口的（裁决 4） */
  const portsOf = (id: string): PortPanel[] => (index.value ? portPanel(index.value, report.value, id).filter(p => p.isPort) : [])

  /** M17：未分类关系的条数与其中核心之间的（描述查询，设计版本也有） */
  const unclassified = computed(() => {
    if (!index.value) return { all: 0, core: 0 }
    const u = unclassifiedRelations(index.value)
    return { all: u.all.length, core: u.core.length }
  })

  /** U14：当前版本的端口孤立（治理面板；设计版本只在 lint:model 按描述报，T1 裁决 8） */
  const portProblems = computed<Issue[]>(() => (report.value && index.value ? portIssues(index.value, report.value) : []))

  /** K12、K13：模块的子类 / 基类、组装 / 被组装（模块自身或子树内的事实）；组装根标出 */
  const structureOf = (id: string) => {
    const r = report.value
    const inside = (m: string) => !!index.value?.pathOf.get(m)?.includes(id)
    const pick = <T extends SubclassFact | AssemblyFact>(list: readonly T[]) => ({
      out: list.filter(f => inside(f.from) && !inside(f.to)),
      in: list.filter(f => inside(f.to) && !inside(f.from)),
    })
    if (!r) return null
    const sub = pick(r.subclasses)
    const asm = pick(r.assembly)
    return { bases: sub.out, subclasses: sub.in, assembles: asm.out, assembledBy: asm.in, root: r.assemblyRoots.includes(id) }
  }

  /** K12、K13：两端之间（自身或子树，任一方向）的子类与组装事实——关系与代码依赖面板「知识」行旁 */
  const structureBetween = (a: string, b: string): { subclass: SubclassFact[]; assembly: AssemblyFact[] } => {
    const r = report.value
    if (!r || !index.value) return { subclass: [], assembly: [] }
    const under = (m: string, anc: string) => !!index.value!.pathOf.get(m)?.includes(anc)
    const pair = (f: { from: string; to: string }) => (under(f.from, a) && under(f.to, b)) || (under(f.from, b) && under(f.to, a))
    return { subclass: r.subclasses.filter(pair), assembly: r.assembly.filter(pair) }
  }

  // ── 结构视图（ADR-0031）：本层结构边（K14、K17、U15、U17）或允许依赖图（U16）、指标（K16）与影响面（K15） ──

  // ── 模块表面（ADR-0032）：入口导出按需从源码同步取（读到前元素种类按用法推断），只对当前版本 ──

  /** K18：表面的来源——入口、归属与入口导出（读取中或读不到为 null）；没有代码事实时为 null（C8） */
  const surfaceSource = computed<SurfaceSource | null>(() => {
    const own = files.ownership.value
    if (!report.value || !entryOf.value || !own) return null
    const exportsOf = (file: string): readonly ExportedSymbol[] | null => {
      const r = sync.exports(file).value
      return r.status === 'ok' ? r.value : null
    }
    return { entryOf: entryOf.value, own, exportsOf }
  })

  /** K18：模块的表面；没有代码事实时只有声明接口（C8）；不是模块为 null */
  const surfaceOfModule = (id: string): ModuleSurface | null => (index.value ? surfaceOf(index.value, surfaceSource.value, id, report.value) : null)

  /** L20b：模块 m 的表面元素所属的子模块（元素 owner 在 m 之下的那一级）；本体为 null */
  const surfaceSubOf = (m: string, el: SurfaceElement): string | null => (index.value ? elementSub(index.value, files.ownership.value, m, el) : null)

  /** K19、C7：模块的表面指标（W / B、元素扇入、越过入口清单）；没有代码事实时为 null */
  const surfaceMetricsOf = (id: string, valuesOnly = false): SurfaceMetrics | null =>
    report.value && index.value && surfaceSource.value && index.value.modules.has(id)
      ? surfaceMetrics(index.value, report.value, surfaceSource.value, id, { valuesOnly })
      : null

  /** C3、C7：模块的越过入口清单（依赖方文件:行 → 符号）；没有代码事实时为空 */
  const bypassesOf = (id: string): FileDep[] => surfaceMetricsOf(id)?.bypasses ?? []

  /** K5d、K20：全部交互的承载（不判定的不在其中）；没有代码事实时为 null */
  const carriers = computed<Map<string, Carrier> | null>(() => {
    const idx = index.value
    const rep = report.value
    const src = surfaceSource.value
    if (!rep || !idx || !src) return null
    // 1-8、A6（Codex 审核第 5 条）：段内元素按被接方的端口次序取、名字取端口行的名字——与输入输出同一份 portOrder
    const own = files.ownership.value
    const memo = new Map<string, ReturnType<typeof portOrder>[number]['ports']>()
    const ports = (m: string) =>
      memo.get(m) ??
      memo
        .set(
          m,
          portOrder(idx, m, surfaceOfModule(m), own).flatMap(g => g.ports),
        )
        .get(m)!
    return carriersOf(idx, rep, src, undefined, ports)
  })
  /** K5d：一条交互的承载；不判定或没有代码事实时为 null */
  const carrierOf = (relationId: string): Carrier | null => carriers.value?.get(relationId) ?? null
  /** ADR-0052（层面板 V2）：父模块各层的 Ca / Ce / I 与向上依赖；没有代码事实时指标为空 */
  const strataOf = (parent: string): StratumMetrics[] => (index.value ? strataMetrics(index.value, parent, report.value ?? undefined) : [])
  /** S18b：步骤 → 绑定的交互 → 承载段（帧没有绑定交互时 relation 为 null） */
  const stepCarrierOf = (frame: Pick<Frame, 'relation'>): { relation: string | null; carrier: Carrier | null } => ({
    relation: frame.relation ?? null,
    carrier: frame.relation ? carrierOf(frame.relation) : null,
  })

  /** K16：全系统各模块的 Ca / Ce / I（只看值依赖时另算），有入口的另带 W / B（K19）；没有代码事实时为 null（U16 不适用） */
  const metrics = computed<Map<string, ModuleMetrics> | null>(() =>
    report.value && index.value ? structureMetrics(index.value, report.value, surfaceSource.value ? { surface: surfaceSource.value } : {}) : null,
  )
  const valueMetrics = computed<Map<string, ModuleMetrics> | null>(() =>
    report.value && index.value
      ? structureMetrics(index.value, report.value, { valuesOnly: true, ...(surfaceSource.value ? { surface: surfaceSource.value } : {}) })
      : null,
  )

  /**
   * U16：活动草图（X3）里层的 mayDependOn——版本自带的草图与载荷附带的设计草图（与意图核验同一组，desk.intent）。
   * 只在没有代码事实时用到。
   */
  const sketchLayers = computed(() => {
    if (!index.value) return []
    const own = index.value.model.sketches.filter(s => sketchLifetime(s) === 'persistent' || design)
    const all = [...own, ...parseDesignSketches(sketches?.value ?? [])]
    // ADR-0052：层写在草图的 strata 上——成员两两投成允许边（根草图的层即成员）
    return all.flatMap(s =>
      Object.values(s.def.strata ?? {}).flatMap(list =>
        list.flatMap(x => {
          const to = (x.mayDependOn ?? []).flatMap(d => list.find(y => y.id === d)?.members ?? [])
          return to.length ? (x.members ?? []).map(a => ({ layer: a, mayDependOn: to })) : []
        }),
      ),
    )
  })

  /** L15、U16：本层的结构视图，不论视角都算（结构边与交互边并集布局）；代码事实还在读取时为 null */
  const levelStructure = computed<StructureView | null>(() => {
    if (!index.value || !view.value || status.value === 'loading') return null
    if (report.value)
      return structureView(index.value, view.value, report.value, {
        ...(metrics.value ? { metrics: metrics.value } : {}),
        ...(surfaceSource.value ? { surface: surfaceSource.value } : {}),
      })
    return structureView(index.value, view.value, null, { sketch: sketchLayers.value })
  })

  /** L15、U16：结构视角下本层的结构视图；其余视角为 null */
  const structure = computed<StructureView | null>(() => (state.value.playback || lensOf(state.value) !== 'fact' ? null : levelStructure.value))

  /** L28、K21③、K22：本层按值依赖的分层（普通层次、有代码事实时；不论视角，两个视角同一份布局 V12） */
  const tiers = computed<LevelTiers | null>(() => {
    const v = view.value
    return v && index.value && report.value ? levelTiers(index.value, v, report.value) : null
  })

  /**
   * K22、L26（ADR-0041）：本层向上的交互边——普通层次按算出的层号（levelTiers，有代码事实时），分层总览按声明的层的可依赖方向（layerUpward，第十四轮合入裁决）；
   * 不论视角（画布只在交互图与回放写「向上」，面板照说）
   */
  const upward = computed<UpwardEdge[]>(() => {
    const v = view.value
    if (!v || !index.value) return []
    return v.mode === 'layered' ? layerUpward(index.value, v) : (tiers.value?.upward ?? [])
  })

  /** L29、K21③：画布角的分层提示（大环照样分层、本层没有依赖）；回放不给 */
  const tierHints = computed<string[]>(() => (state.value.playback ? [] : (tiers.value?.notes ?? []).map(tierNoteText)))

  /** L36：算出的层整组同一状态——画布角写一次「层 · 算出」与层数（只在画层带时；回放不给） */
  const layerNote = computed<{ status: 'computed'; count: number } | null>(() =>
    !state.value.playback && tiers.value?.banded ? { status: 'computed', count: tiers.value.count } : null,
  )

  /** K21①②：本层（当前父模块）的子模块的拆分信号；没有代码事实时为 null */
  const split = computed<SplitSignals | null>(() => {
    const v = view.value
    const own = files.ownership.value
    return v && index.value && own && report.value ? splitSignals(index.value, own, v.parentId) : null
  })

  /**
   * K21：模块面板「拆分信号」——它自己不占文件、与兄弟共用文件（在父模块一层看），它的子模块不占文件、共用文件、有交互却没有值依赖（在它这一层看）；
   * 没有代码事实时为 null
   */
  const splitOf = (id: string) => {
    const idx = index.value
    const own = files.ownership.value
    const r = report.value
    if (!idx || !own || !r || !idx.modules.has(id)) return null
    const parent = idx.modules.get(id)!.parentId
    const up = parent ? splitSignals(idx, own, parent) : null
    const down = splitSignals(idx, own, id)
    const lv = (idx.childrenOf.get(id) ?? []).length >= 2 ? levelTiers(idx, tierView(idx, id), r) : null
    return {
      noFiles: !!up?.noFiles.includes(id),
      shared: up?.shared.filter(x => x.modules.includes(id)) ?? [],
      children: { noFiles: down.noFiles, shared: down.shared },
      noDeps: !!lv?.notes.some(n => n.kind === 'no-deps'),
      undepended: lv?.undepended.map(p => ({ from: p.from, to: p.to })) ?? [],
    }
  }

  /** PC-3（ADR-0060）：理解卡按深度分组的成员（与画布层带同一函数与同一文字）；只在 ≥7 个子模块且 ≥3 档（层带门槛）时给 */
  type ChildTiers = { count: number; bands: { label: string; ids: string[] }[] }
  /**
   * L28、PC-3（ADR-0060）：任一模块的子模块按值依赖算出的深度（与画布层带同一函数 levelTiers）——理解卡「怎么分」在未声明分层时按它分组成员；
   * 没有代码事实或子模块不足两个为 null。
   */
  const childTiers = (id: string): ChildTiers | null => {
    const idx = index.value
    const r = report.value
    if (!idx || !r || (idx.childrenOf.get(id) ?? []).length < 2) return null
    const t = levelTiers(idx, tierView(idx, id), r)
    if (!t?.banded) return null
    const last = t.count - 1
    const bands = Array.from({ length: t.count }, (_, i) => ({ label: tierBandLabel(i, i, last), ids: [] as string[] }))
    for (const n of t.nodes) bands[t.tier.get(n) ?? 0]?.ids.push(n)
    if (t.isolated.length) bands.push({ label: '无依赖', ids: [...t.isolated] })
    return { count: t.count, bands: bands.filter(b => b.ids.length) }
  }

  /** L28：交给布局的分层（纯数据，进缓存键） */
  const layoutTiers = computed<LayoutTiers | null>(() => toLayoutTiers(tiers.value))

  /** D7、D8：本层交互视图边按接收方表面散开的数据（结构 / 交互视角都给：布局取并集；回放与代码事实未就绪时为 null） */
  const spreads = computed<Map<string, InteractionBundle> | null>(() => {
    const v = view.value
    if (state.value.playback || !v || status.value !== 'ready') return null
    const out = new Map<string, InteractionBundle>()
    for (const e of v.edges) {
      const b = interactionSpread(e.id)
      if (b) out.set(e.id, b)
    }
    return out
  })

  /** K16：面板「结构」一节——模块的 Ca / Ce / I、贡献最多的依赖方 / 被依赖方、本层节点数；没有代码事实时为 null */
  const metricsOf = (id: string, valuesOnly = false): ModuleMetricsDetail | null =>
    report.value && index.value ? moduleMetrics(index.value, report.value, id, { valuesOnly, ...(view.value ? { view: view.value } : {}) }) : null

  /** K15：模块的影响面（全系统）与它在本层的投影；没有代码事实时为 null */
  const impactOfModule = (id: string, valuesOnly = false): { impact: Impact; level: ReturnType<typeof levelImpact> | null } | null => {
    if (!report.value || !index.value) return null
    const impact = impactOf(index.value, report.value, id, { valuesOnly, ...(files.ownership.value ? { own: files.ownership.value } : {}) })
    if (!impact) return null
    return { impact, level: view.value ? levelImpact(index.value, view.value, impact) : null }
  }

  /** K15b、K15d（ADR-0037）：影响面查询的结果——视图状态的 impactQuery 与选中的模块；缺省只看值依赖，「含只引类型」时按全部种类；不看、没选中模块或没有代码事实时为 null */
  const queried = computed(() => {
    const q = state.value.impactQuery
    const sel = state.value.selection
    if (!q || sel?.kind !== 'module') return null
    // 27 U（ADR-0087）：影响面看交互还是依赖跟随当前态——主张态按交互的影响面，对照、事实态按代码依赖的
    if (lensOf(state.value) === 'claim') {
      const impact = index.value ? interactionImpact(index.value, sel.id) : null
      return impact ? { impact, level: view.value && index.value ? levelImpact(index.value, view.value, impact) : null, mode: q.mode } : null
    }
    const hit = impactOfModule(sel.id, !q.types)
    return hit ? { ...hit, mode: q.mode } : null
  })

  /** U17：模块直接依赖的模块中违背稳定依赖方向的（面板「逆稳定」提示行，只看值依赖时按值依赖的指标） */
  const againstOf = (id: string, valuesOnly = false): { module: string; hit: { from: number; to: number } }[] => {
    const all = valuesOnly ? valueMetrics.value : metrics.value
    const i = impactOfModule(id, valuesOnly)
    if (!all || !i || !index.value) return []
    return againstStabilityOf(
      index.value,
      all,
      id,
      i.impact.outgoing.filter(e => e.distance === 1).map(e => e.module),
    )
  }

  /** K17：交互图互查——涉及模块（含子树）、两端之间没有任何依赖的交互关系；没有代码事实时为空 */
  const isolatedOf = (id: string): string[] => (report.value && index.value ? isolatedInteractions(index.value, report.value, id) : [])

  // ── 结构视角画布的派生（ADR-0032 B、C6）：束的过滤、跨界折叠、聚焦与表面展开；呈现层只读这里（工程原则 4） ──

  /** L14、B2：本层的边界节点——外部（boundary:）、边界角色（port / adapter）与目标态模块 */
  const boundaryNodes = computed<Set<string>>(() => {
    const v = view.value
    const idx = index.value
    if (!v || !idx) return new Set()
    return new Set(v.nodes.filter(n => n.role === 'boundary' || n.rim || (idx.modules.has(n.moduleId) && isTarget(idx, n.moduleId))).map(n => n.id))
  })

  /**
   * K23（第十四轮 F9、F10）：本层每条束的级别——逐条的例外、环内、可推出、骨架；结构视图不论视角都算（与聚焦、偏好无关）。
   * 内部节点 = 不是边界节点、不是共用件；「向上」按算出的层（L28），「+N」不判（L39④）。
   */
  const grading = computed<BundleGrading | null>(() => {
    const sv = levelStructure.value
    const v = view.value
    if (!sv?.facts || !v) return null
    const bnd = boundaryNodes.value
    const shelf = shelfOf(v)
    const t = tiers.value
    return gradeBundles({
      bundles: sv.bundles,
      inner: n => !bnd.has(n) && !shelf.has(n),
      cycleEdges: new Set((level.value?.levelCycles ?? []).flatMap(c => c.edges.map(e => `${e.from}->${e.to}`))),
      tier: t?.tier ?? null,
      ...(t?.foldSpan ? { noTier: new Set([t.foldSpan.node]) } : {}),
    })
  })

  /** L42（F10）：环编号 → 环内静息态收起的束数（结构视角缺省偏好；交互视角与没有代码事实时为空） */
  const cycleHidden = computed<Map<number, number>>(
    () => structureDisplay({ typeOnly: false, invokesOnly: false, uncoveredOnly: false })?.cycleHidden ?? new Map(),
  )

  /**
   * L63（ADR-0086；审核 86 G3、Codex 第 8 条修订）：预算提示里视图状态这边的两样——多成员带被折叠时的带名（「区块带已折叠 · 」）与未画条数（undrawn）。
   * 常显关系束的数取画布静息场景实际画出的线（budget.ts restLines，GraphCanvas 组装），与带到带合束、对照态添线同一份；回放中不给。
   */
  const budgetFolded = computed<string[] | null>(() => {
    const v = view.value
    const idx = index.value
    if (!v || !idx || state.value.playback) return null
    return (v.bands ?? []).filter(b => b.hiddenCount > 0 && b.layerId.startsWith('s:')).map(b => stratumByKey(idx, b.stratum)?.name ?? b.stratum)
  })

  /** L15a①、F10、L42：照画的束——逐条的例外（基线外违规、向上、逆稳定；未解释只在两端都是内部节点时）；环上的按组呈现 */
  const anomalies = computed<Set<string>>(() => {
    const g = grading.value
    const sv = levelStructure.value
    const v = view.value
    if (!g || !sv?.facts || !v) return new Set()
    const bnd = boundaryNodes.value
    const shelf = shelfOf(v)
    return forcedExceptions(g, sv.bundles, n => !bnd.has(n) && !shelf.has(n))
  })

  /**
   * B1–B4、C6：结构视角画布按显示偏好要画的束与元素级边。B1：只引类型档收起（typeOnly 时画），invokesOnly 时值使用也收起；B4：uncoveredOnly 时只画未解释的（Bundle.unexplained）；
   * B2：一端是边界节点的束缺省折叠、计入本层另一端节点的「入 · 出」，两端都是边界节点的只在聚焦时画；悬停或选中一端时画出。
   * 基线外违规、环上、逆稳定的束不论档位与折叠照画（B4 只看覆盖）。B3：选中束时与两端相连的束为聚焦集合。
   * C6：表面展开取 expansion（选中模块 → 它的全部元素；surfaceAlways → 本层全部模块；选中束不展开，T2-7）。
   * 没有代码事实（允许依赖图）或不在结构视角时为 null。
   */
  const structureDisplay = (filter: StructureFilter, opts: { rest?: boolean } = {}): StructureDisplay | null => {
    const sv = structure.value
    const v = view.value
    if (!sv?.facts || !v) return null
    const s = state.value
    const bnd = boundaryNodes.value
    const odd = anomalies.value
    const touch = (id: string | null | undefined, node: string) => !!id && (node === id || node === `boundary:${id}`)
    // L43：rest 时按静息态算（不看悬停与选中），线的预算用
    const hoverNode = s.hover?.kind === 'module' || s.hover?.kind === 'actor' ? s.hover.id : null
    const near = (b: Bundle) =>
      !opts.rest && [hoverNode, s.selection?.kind === 'module' ? s.selection.id : null].some(id => touch(id, b.from) || touch(id, b.to))
    const reach = new Map<string, BundleReach>()
    const cross = new Map<string, { in: number; out: number }>()
    const hidden = { type: 0, value: 0, covered: 0, cross: 0, reducible: 0, cycle: 0 }
    const shown: Bundle[] = []
    const g = grading.value
    const cycleNo = level.value?.cycles
    // L42：选中环组（V2，sel=y:<环编号>）时环内的束画出
    const pickedCycle = !opts.rest && s.selection?.kind === 'cycle' ? Number(s.selection.id) : null
    const direct = new Map<string, Bundle[]>()
    const cycleHidden = new Map<number, number>()
    for (const b of sv.bundles) {
      const fb = bnd.has(b.from)
      const tb = bnd.has(b.to)
      const r: BundleReach = fb && tb ? 'outer' : fb || tb ? 'cross' : 'sibling'
      reach.set(b.id, r)
      const keep = odd.has(b.id)
      // B4（T0 裁决 6）：只看未解释——既无交互覆盖、形态也不是端口实现 / 子类 / 组装的束（Bundle.unexplained，K7 口径）
      if (filter.uncoveredOnly && !b.unexplained) {
        hidden.covered++
        continue
      }
      if (!keep && b.tier === 'type' && !filter.typeOnly) {
        hidden.type++
        continue
      }
      if (!keep && b.tier === 'value' && filter.invokesOnly) {
        hidden.value++
        continue
      }
      // L42（F9、F10）：可推出的与环内的束静息态不画、计数；聚焦一端（选中或悬停）时画出，环内的另随选中环组画出
      const grade = g?.grade.get(b.id)
      if (grade === 'reducible' && !near(b)) {
        hidden.reducible++
        direct.set(b.from, [...(direct.get(b.from) ?? []), b])
        continue
      }
      if (grade === 'cycle' && !near(b) && (pickedCycle === null || cycleNo?.get(b.from) !== pickedCycle)) {
        hidden.cycle++
        const no = cycleNo?.get(b.from)
        if (no !== undefined) cycleHidden.set(no, (cycleHidden.get(no) ?? 0) + 1)
        continue
      }
      if (r === 'cross' && !keep) {
        const inner = fb ? b.to : b.from
        const c = cross.get(inner) ?? cross.set(inner, { in: 0, out: 0 }).get(inner)!
        if (fb) c.in++
        else c.out++
      }
      if (r !== 'sibling' && !keep && !near(b)) {
        if (r === 'cross') hidden.cross++
        continue
      }
      shown.push(b)
    }
    // B3：选中束
    let focus: StructureDisplay['focus'] = null
    const sel = s.selection
    // Codex 审核第 4 条：选中依赖落到哪一束、取哪些成员，与面板反查同一个函数（depSelection）
    const pickedSel = sel?.kind === 'dep' ? depSelection(sel.id) : null
    const picked = pickedSel?.bundle ?? undefined
    if (picked)
      focus = {
        bundle: picked.id,
        nodes: [picked.from, picked.to],
        bundles: new Set(sv.bundles.filter(b => [b.from, b.to].some(n => n === picked.from || n === picked.to)).map(b => b.id)),
        deps: pickedSel!.deps,
      }
    // C6（第二十六轮 ADR-0086）：表面展开撤掉，画布上不再散开元素级边（元素级信息在输入输出与承载链）
    const expanded = new Map<string, Set<string> | null>()
    const drawn = new Set(shown.map(b => b.id))
    const elementEdges = sv.elementEdges.filter(e => {
      if (!drawn.has(e.bundle) || !expanded.has(e.toModule)) return false
      const names = expanded.get(e.toModule)
      return names === null || !e.element || names!.has(e.element.name)
    })
    const upward = new Set([...(g?.exceptions ?? [])].filter(([, ks]) => ks.includes('upward')).map(([id]) => id))
    return { shown, elementEdges, hidden, cross, reach, anomalies: odd, focus, expanded, direct, cycleHidden, upward }
  }

  /** D7、D8：交互视图边（本层一对节点、一种类型）按接收方表面散开的数据与束内混合；不是本层的视图边为 null */
  const interactionSpread = (edgeId: string): InteractionBundle | null => {
    const v = view.value
    if (!v || !index.value) return null
    const e = [...v.edges, ...(v.coreEdges ?? []), ...(v.shelfEdges ?? [])].find(x => x.id === edgeId)
    if (!e) return null
    const receiver = v.nodes.find(n => n.id === e.to)?.moduleId
    return interactionBundle(index.value, receiver ? surfaceOfModule(receiver) : null, e.relationIds)
  }

  /**
   * Codex 审核第 4 条（1-6、A5）：选中的依赖键（d:）在本层落到哪一束、成员是哪几条模块依赖——画布（当前线）与面板（DepReverse 反查）同一个函数：
   * ① 键就是一条模块依赖（逐处导航、承载链段、面板列出的）→ 成员只有它，束是本层合了它的那一束；
   * ② 键是一束的两端模块（画布上单击束）→ 成员是这一束合的全部模块依赖；
   * ③ 都不是（本层没有画它的束）→ 成员按两端子树取模块依赖的并集，束为 null；
   * 祖先与后代之间的依赖（「到上级」，K4 不提升）成员为空、nested 为 true
   */
  const depSelection = (key: string): { bundle: Bundle | null; deps: string[]; nested: boolean } => {
    const r = report.value
    const idx = index.value
    const sv = structure.value
    const nested = !!r?.nested?.has(key)
    if (!r || !idx) return { bundle: null, deps: [], nested }
    const bundles = sv?.facts ? sv.bundles : []
    if (r.moduleDeps.has(key)) return { bundle: bundles.find(b => b.deps.includes(key)) ?? null, deps: [key], nested }
    const byEnds = bundles.find(b => `${b.fromModule}->${b.toModule}` === key)
    if (byEnds) return { bundle: byEnds, deps: [...byEnds.deps], nested }
    const [a, b] = key.split('->')
    const under = (m: string, top: string) => m === top || !!idx.pathOf.get(m)?.includes(top)
    return { bundle: null, deps: [...r.moduleDeps.values()].filter(d => under(d.from, a) && under(d.to, b)).map(d => d.key), nested }
  }

  /** V12：本层这对节点之间有没有结构边——模式切换时把关系 / 视图边的选中映射成依赖边；没有代码事实时不给 */
  const structurePair = (fromModule: string, toModule: string): boolean =>
    !!report.value && !!index.value && !!view.value && hasStructureEdge(index.value, view.value, report.value, fromModule, toModule)

  /**
   * DL-85：某一版描述（设计视图里是当前版本）每条关系在代码事实里的证实状态——任务单 code 组的代码证据；
   * 源码与依赖取同一份资源，按索引缓存（同一份当前版本只算一次）；代码事实不可得时为 null
   */
  const confirmCache = new WeakMap<ModelIndex, Map<string, ConfirmStatus>>()
  const confirmationsFor = (idx: ModelIndex): ReadonlyMap<string, ConfirmStatus> | null => {
    const r = resource.value
    const p = files.payload.value
    if (r?.status !== 'ok' || p?.status !== 'local') return null
    const hit = confirmCache.get(idx)
    if (hit) return hit
    const rep = governanceReport(idx, assignFilesForFacts(idx, p.files, idx.model.sourceIgnore), p, r.value.deps, r.value.baseline)
    const out = new Map([...rep.relations].map(([id, c]) => [id, c.status] as const))
    confirmCache.set(idx, out)
    return out
  }

  // ── 线 F（ADR-0086）：「+N 条未画」──────────────────────────────────────────────

  /**
   * L61（ADR-0086，裁决 10、15、20）：「+N 条未画」——静息时没有任何一条线代表的本层关系，可在矩阵查到。主张 / 对照态数交互（投影的 LevelView.undrawn）；
   * 事实态数依赖：模块依赖两端落到本层不同的子模块、却落到同一个视图节点的（undrawnDeps）。按子模块对给出，单击定位到矩阵（C7 locate）。回放中不给。
   */
  const undrawn = computed<UndrawnSummary | null>(() => {
    const v = view.value
    const idx = index.value
    if (!v || !idx || state.value.playback) return null
    // 事实态（Codex 第 8 条）：只数值依赖——只引类型的依赖静息本就收起、矩阵事实格也不计（matrix.ts 的格数 = 值依赖），与矩阵同口径
    if (lensOf(state.value) === 'fact')
      return report.value
        ? undrawnSummary(
            undrawnDeps(
              idx,
              v,
              [...report.value.moduleDeps.values()].filter(d => tierOf(d.files) !== 'type'),
            ),
          )
        : null
    return undrawnSummary((v.undrawn ?? []).map(u => ({ from: u.from, to: u.to, count: u.relationIds.length })))
  })

  /**
   * L62（ADR-0086；Codex 第 8 条修订）：根层层带头的「层内 N」直接读矩阵对角——同一个 matrixProjection、同样的过滤（关系类型、只看现状）与三态，
   * 这一层内部的全部交互（事实态为值依赖），含更深一层内部的；只给按层汇总（根层）时的层。层带视图节点 ID → 条数；回放与非分层总览为 null
   */
  const bandInner = computed<Map<string, number> | null>(() => {
    const v = view.value
    const idx = index.value
    if (!v || !idx || state.value.playback || v.mode !== 'layered') return null
    const s = state.value
    const m = layerInnerCounts(idx, v, lensOf(s), report.value, { relationTypes: s.toggles.relationTypes, currentOnly: s.toggles.currentOnly })
    return m.size ? m : null
  })

  // ── 线 G（ADR-0087）：对照结果，C5 在浏览侧唯一的接线处 ─────────────────────────────

  /**
   * C5（裁决 29–32、39、46）：本层的对照结果。画布的差异线、页头计数与逐处导航、矩阵（D）、核对行都读这一个计算属性，不各算各的（四处同源）。
   * 没有代码事实（设计版本、草图、加载中、出错）时为 null——对照、事实两态置灰（lensAvailability）。已登记违规取 report.baseline（K28）。
   */
  const contrast = computed<LevelContrast | null>(() => {
    const idx = index.value
    const v = view.value
    const r = report.value
    const c = carriers.value
    return idx && v && r && c ? levelContrast(idx, v, r, c, r.baseline) : null
  })

  /** V24：逐处导航——当前选中在本层第几处、第几个成员（不另存状态，见 places.ts）；上一处 / 下一处、上一个 / 下一个成员给出要选中的对象 */
  const place = computed<PlaceCursor>(() => placeCursor(contrast.value, state.value.selection))
  const nextPlace = (dir: 1 | -1) => stepPlace(contrast.value, state.value.selection, dir)
  const nextMember = (dir: 1 | -1) => stepMember(contrast.value, state.value.selection, dir)
  /** 束面板（C3 b:）：投影到这一对视图节点的模块依赖（键同 report.moduleDeps）与它们的对照判定 */
  const pairDeps = (pair: string) => {
    const idx = index.value
    const v = view.value
    const r = report.value
    const c = contrast.value
    if (!idx || !v || !r || !c) return []
    const present = new Set(v.nodes.map(n => n.id))
    const [a, b] = pair.split('=>')
    return [...c.deps]
      .filter(([key]) => {
        const md = r.moduleDeps.get(key)
        return !!md && nodeOf(idx, v, present, md.from) === a && nodeOf(idx, v, present, md.to) === b
      })
      .map(([key, d]) => ({ key, ...d }))
  }

  /**
   * IO（ADR-0085）：一个主语的输入输出投影——视图区「输入输出」与画布的端口联动（V21⑱）读同一份：端口次序 portOrder（K25）、
   * 交互命中端口按交互散开（interactionBundle）
   */
  const io = (subject: IoSubject | null): IoProjection | null => {
    const idx = index.value
    const v = view.value
    if (!idx || !v) return null
    const own = files.ownership.value
    return ioProjection(
      idx,
      v,
      subject,
      m => portOrder(idx, m, surfaceOfModule(m), own),
      (m, ids) => interactionBundle(idx, surfaceOfModule(m), ids),
    )
  }
  /** V21⑱：经一个端口（p:）进来的交互——输入输出那一行的 relations；所属模块不在本层投影里时为空 */
  const portRelations = (key: string): string[] => {
    const p = io({ kind: 'port', id: key })
    return p?.kind === 'module' ? (ioPortFocus(p, key)?.row.relations ?? []) : []
  }

  // ── 线 E（ADR-0085，IO-5、IO-6）：输入输出给呈现层的另两样——可用性（根层置灰的原因）与选中端口的来去方；组件与 registry 只读这里 ──
  /** IO-6：当前层次能不能看输入输出；能为 null，否则为原因（「根层不提供输入输出」）；层次未加载时 null（不置灰） */
  const ioUnavailable = (): string | null => (index.value && view.value ? ioAvailability(index.value, view.value) : null)
  /** IO-5：选中端口时亮的来去方（这一行与它所在的组）；投影不是端口行或这张图里没有这个端口时为 null */
  const ioFocus = (p: IoProjection | null, key: string | null | undefined) => (p?.kind === 'module' && key ? ioPortFocus(p as IoModuleProjection, key) : null)

  // ── 线 H（ADR-0089，X60）：草图的行借打开时当前版本的代码事实（Q3）——设计版本页上 report 为空，这里按给定的索引另算一份，按索引缓存 ──
  const reportCache = new WeakMap<ModelIndex, GovernanceReport>()
  const reportFor = (idx: ModelIndex | null): GovernanceReport | null => {
    const r = resource.value
    const p = files.payload.value
    if (!idx || r?.status !== 'ok' || p?.status !== 'local') return null
    const hit = reportCache.get(idx)
    if (hit) return hit
    const rep = governanceReport(idx, assignFilesForFacts(idx, p.files, idx.model.sourceIgnore), p, r.value.deps, r.value.baseline)
    reportCache.set(idx, rep)
    return rep
  }

  // ── 第二十六轮 · 线 D（MX，ADR-0084；W-01）：矩阵的投影经视图状态层取用——呈现层只依赖契约（U10）；视图区本地的读法（粒度、展开的带、共变）作为参数传进来，不进视图状态 ──
  /** 当前层次、当前三态的矩阵投影；对照读 contrast（四处同源），过滤同画布（P5、L7）；还没有索引或视图时为 null */
  const matrix = (reading: MatrixReading): MatrixProjection | null => {
    const idx = index.value
    const v = view.value
    if (!idx || !v) return null
    const s = state.value
    return matrixProjection(idx, v, lensOf(s), reading.grain, contrast.value, report.value, reading.couples ?? null, {
      expand: reading.expand,
      relationTypes: s.toggles.relationTypes,
      currentOnly: s.toggles.currentOnly,
      couple: reading.couple,
    })
  }

  return {
    matrix,
    reportFor,
    settled,
    contrast,
    place,
    nextPlace,
    nextMember,
    pairDeps,
    depSelection,
    io,
    portRelations,
    ioUnavailable,
    ioFocus,
    confirmationsFor,
    status,
    error,
    report,
    structure,
    layoutTiers,
    tiers,
    upward,
    tierHints,
    layerNote,
    split,
    splitOf,
    childTiers,
    metrics,
    valueMetrics,
    metricsOf,
    impactOf: impactOfModule,
    queried,
    structurePair,
    structureDisplay,
    grading,
    cycleHidden,
    budgetFolded,
    bandInner,
    undrawn,
    spreads,
    surfaceSource,
    surfaceOf: surfaceOfModule,
    surfaceSubOf,
    surfaceMetricsOf,
    bypassesOf,
    carriers,
    carrierOf,
    strataOf,
    stepCarrierOf,
    interactionSpread,
    againstOf,
    isolatedOf,
    level,
    hiddenByCurrentOnly,
    assembly,
    gateIssues,
    ledger,
    entryOf,
    selectedDep,
    selectedCycle,
    moduleDetail,
    collaborations,
    relationFact,
    portOf,
    portsOf,
    portProblems,
    unclassified,
    structureOf,
    structureBetween,
  }
}

export type FactsDerivations = ReturnType<typeof createFacts>

/**
 * 27 U（ADR-0087）：主张态的影响面——按交互（描述里的关系，模块对模块）走的传入 / 传出闭包，各带到 M 子树的最短距离；
 * 与 K15 的 impactOf 同形（Impact），只是图换成交互：传入 = 能经交互到达 M 子树的模块（谁会牵动它），传出 = 从 M 子树经交互能到达的模块。
 * 参与者与目标态不在图里；不标环、不分「可能波及」（那是代码依赖的概念）。
 */
export function interactionImpact(index: ModelIndex, id: string): Impact | null {
  if (!index.modules.has(id)) return null
  const fwd = new Map<string, string[]>()
  const back = new Map<string, string[]>()
  for (const r of index.relations.values()) {
    if (!index.modules.has(r.from) || !index.modules.has(r.to) || r.from === r.to) continue
    ;(fwd.get(r.from) ?? fwd.set(r.from, []).get(r.from)!).push(r.to)
    ;(back.get(r.to) ?? back.set(r.to, []).get(r.to)!).push(r.from)
  }
  const inside = (m: string) => m === id || !!index.pathOf.get(m)?.includes(id)
  const seeds = [...new Set([...fwd.keys(), ...back.keys()])].filter(inside)
  const walk = (adj: Map<string, string[]>) => {
    const dist = new Map<string, number>()
    let frontier = seeds
    for (let k = 1; frontier.length; k++) {
      const next: string[] = []
      for (const m of frontier)
        for (const n of adj.get(m) ?? [])
          if (!inside(n) && !dist.has(n)) {
            dist.set(n, k)
            next.push(n)
          }
      frontier = next
    }
    return [...dist].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([module, distance]) => ({ module, distance, inCycle: false }))
  }
  return { module: id, valuesOnly: false, incoming: walk(back), outgoing: walk(fwd), inCycle: false }
}

// ── 第二十六轮 · 线 D（W-01）：矩阵呈现要用的查询（选中 / 悬停 / 定位映射到格），经视图状态层给呈现层 ──

/** 矩阵的本地读法：粒度、按带汇总时展开的带、共变开关与演化的耦合对（evolution.stats.couplings） */
export interface MatrixReading {
  grain: MatrixGrain
  expand?: readonly string[]
  couple?: boolean
  couples?: readonly Coupling[] | null
}
/** MX-4：选中 / 悬停对象在矩阵里对应的格与行列 */
export const matrixHits = (
  m: MatrixProjection,
  sel: { kind: string; id: string } | null | undefined,
  view: Pick<LevelView, 'edges' | 'coreEdges' | 'shelfEdges'>,
) => matrixTargets(m, sel, view)
/** MX-9：定位的行与格 */
export const matrixLocated = (m: MatrixProjection, rows: readonly string[], pairs: readonly string[] = []) => matrixLocate(m, rows, pairs)
