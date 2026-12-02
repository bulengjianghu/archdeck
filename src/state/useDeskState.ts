/**
 * DeskState：协调者（docs/architecture/view-state.md §2；sketch-editor2「领域优先、领域内按角色分层」）。
 * - 上层是 5 个各组共用的同步适配器：路由（sync/router）、模型源（sync/modelSource）、描述写入（sync/writer）、布局（sync/layout）、源码（sync/source）；
 * - 下层是会话，各持有一个值、各是它唯一的赋值处：浏览（desk/browse，ViewState——写入口 dispatch 与操作 → 派生）、
 *   编辑（desk/edit，EditSession——写入口编辑操作 → 派生 / 写回）、对话（desk/dialogue）；
 * - 这里只接线：组之间的接缝（进出草图、重新加载、设计索引）与工作区、设计说明与设计记录。
 * 呈现层只读这里的状态、只调这里的操作，不直接调用模型层的计算。
 */
import { createTodo } from './desk/browse/todo'
import { computed, ref, shallowRef, watch } from 'vue'
import type { Router } from 'vue-router'
import {
  checksUnrooted,
  RELATION_TYPES,
  depGroupOf,
  DEP_GROUPS,
  nodeOf,
  isLong,
  uncheckedInvariants,
  planScenario,
  type DesignInfo,
  type ModelCommit,
  type Issue,
  type ModelIndex,
  type EvidenceDoc,
  type RawFile,
  reworkList,
  reworkScope as reworkScopeOf,
  reworkItemMarkdown,
  reworkMarkdown,
  type ReworkItem,
  type ReworkList,
  isCommitVersion,
  isDesignVersion,
  isSketchRevision,
  ROOT_MOUNT,
  type RuleKind,
  type TranscriptRecord,
  type PageNoteOp,
  isArchived,
  parseDesignNotes,
  NOTE_LINEAGE_LABEL,
  taskBrief,
  type LevelView,
  reclassified,
  // 线 A（第二十七轮 ST-13）：据此起草
  isLayered,
  moduleName,
  levelPositions,
  tierView,
  draftStrata as draftStrataOf,
  draftPrompt,
  seedFromBaseline,
  taskViewLevel,
  sketchAnchorTarget,
  type AnchorCheck,
} from '@/model'
import {
  DEFAULT_TOGGLES,
  decodeSelection,
  encodeView,
  type Toggles,
  type Lens,
  EMPTY_WORKSPACE,
  docKey,
  hasTab,
  isPreviewView,
  layoutContextOf,
  lensAvailability,
  subjectOf,
  viewsShownOf,
  type Fill,
  type Locate,
  viewKey,
  workspaceTransition,
  type DocRef,
  type Subject,
  type ViewKind,
  type WorkspaceAction,
  type WorkspaceState,
  type TaskLink,
} from './transition'
import { createRouterSync, type RouterSync, type RouterSyncOptions } from './sync/router'
import { attachWorkspaceMemory, type WorkspaceMemory } from './sync/workspaceMemory'
import { fetchAndLoad, watchModelChanges, type Baselines, type ChangeEvents, type DesignNote, type FetchModel } from './sync/modelSource'
import { createLayoutSync } from './sync/layout'
import { bandColumnsFor, layoutView, type LayoutOptions } from '@/layout/layout'
import type { LayoutTiers } from '@/layout/layout'
import { editMarks, withAlwaysDrawn, type EditMarks } from '@/layout/canvas'
import { sketchTiers } from './desk/edit/derive'
import { NO_SOURCE, createSourceSync, type SourceFetcher } from './sync/source'
import { NO_WRITER, type ModelWriter, type WriteOutcome } from './sync/writer'
import { createActions } from './desk/browse/actions'
import { createProjection } from './desk/browse/projection'
import { createRun } from './desk/browse/run'
import { createFiles } from './desk/browse/files'
import { createVersions } from './desk/browse/versions'
import { createFacts } from './desk/browse/facts'
import { codeSourceOf, emptyClaimOf, quietDiffOf } from './desk/browse/code'
import { placeOfTodo, todosOfPlace } from './desk/browse/places'
import { createReview } from './desk/browse/review'
import { createEvolution } from './desk/browse/evolution'
import { createPrinciples, type PrinciplesReader } from './desk/browse/principles'
import { httpPrinciplesReader } from './sync/principles'
import { createIntent } from './desk/intent'
import { createEvidence } from './desk/browse/evidence'
import { createTask, type TaskFetcher } from './desk/browse/task'
import { createEdit } from './desk/edit'
import { createExplainers } from './desk/browse/explainers'
import { handoffEntries } from './desk/edit/checklist'
import { createDesignExplainers } from './desk/browse/explainers'
import { createDialogue, NO_AGENT, type AgentTransport } from './desk/dialogue'
import { createSay, NO_PERSONAL, type PersonalPort, type SayHistoryEvent } from './desk/say'
import { createExplainerQueue } from './desk/edit/explainerQueue'
import { createDecisions } from './desk/browse/decisions'
import { basisViews } from './desk/browse/basisView'
import { createGovernanceConfirm } from './desk/browse/governanceConfirm'

export type { ImpactQuery, Selection, Toggles, DocRef, Tab, TabGroup, ViewKind, Subject, LayoutContext, WorkspaceState, Lens, Fill, Locate } from './transition'
export type { ExplainerRefView, BasisChangeKind } from './desk/browse/explainers'
export type { DesignExplainerViewData, ExplainerWriteOutcome } from './desk/browse/explainers'
export { encodeSelection, decodeSelection } from './transition'
export { isResident, docGroupOf } from './transition'
export { browserMemory } from './sync/workspaceMemory'
export type { CompareSource, ModelPayload, FetchModel } from './sync/modelSource'
export type { SourceFetcher, Resource } from './sync/source'
export type { TaskFetcher, TaskSummary } from './desk/browse/task'
export { parseTaskLink, taskQuery, type TaskLink } from './transition'
export type {
  ModelWriter,
  WriteOutcome,
  SketchSaveOutcome,
  DesignSaveOutcome,
  DesignSketchWrite,
  ArchivePreview,
  EarlyState,
  EarlyAction,
  OwnPreview,
  BaselinePreview,
  DecisionRecord,
} from './sync/writer'

export type DeskOptions = RouterSyncOptions & {
  /** 被描述项目的源码（G1、G2）；缺省为没有源码来源（只看描述的测试） */
  source?: SourceFetcher
  /** 人拥有的文件的追加写入（B1–B5）；缺省没有写入来源 */
  writer?: ModelWriter
  /** 对话的 agent 通道（DA-11）；缺省没有（只看描述的测试） */
  agent?: AgentTransport
  /** SY-9：个人记录（/me，只本机）；缺省不记 */
  personal?: PersonalPort
  /** AP-72：履历（回到项目、自测出题）；缺省为空 */
  history?: () => Promise<SayHistoryEvent[]>
  /** AP-71：往下追（猜一猜揭晓）；缺省为空 */
  trace?: (anchor: string) => Promise<string[]>
  /** LY-3、LY-11：工作区的本机记忆（人改过的排布、视图区与侧栏的开合宽度）；缺省不记 */
  memory?: WorkspaceMemory
  /** 第二十九轮（IA-86）：原则数据的只读端点；缺省有写入来源（真服务）时走 HTTP，没有时为 null（只看描述的测试） */
  principles?: PrinciplesReader | null
  /** TV-1（契约 X5）：任务视角——深链参数与取数；源码来源应指向 head 的检出。缺省不是任务视角 */
  taskView?: { link: TaskLink; fetcher: TaskFetcher }
}

export function createDeskState(fetchModel: FetchModel, options: DeskOptions = {}) {
  const status = ref<'loading' | 'ready' | 'error'>('loading')
  const loadError = ref<string>()
  const index = shallowRef<ModelIndex | null>(null)
  const issues = shallowRef<Issue[]>([])
  const modelDir = ref('')
  const designs = shallowRef<DesignInfo[]>([])
  const commits = shallowRef<ModelCommit[]>([])
  const baselines = shallowRef<Baselines>({})
  /** DV-10：草图版本的「交给 AI」指令 */
  const sketchPrompt = shallowRef('')
  /** X4：载荷附带的设计草图 */
  const sketches = shallowRef<{ design: string; file: RawFile }[]>([])
  /** 读到的描述的索引；编辑态下核心的 index 换成编辑中的草图的索引（desk.edit，ADR-0024） */
  const loadedIndex = shallowRef<ModelIndex | null>(null)
  /** 载荷的原文与草图文件的指纹（编辑态加载草图、保存时比对用） */
  const payloadFiles = shallowRef<RawFile[]>([])
  const payloadSketch = shallowRef<{ file: string; hash: string; path?: string } | undefined>(undefined)
  const payloadSketchFiles = shallowRef<{ mount?: string; file: string; path?: string; hash: string }[] | undefined>(undefined)
  /** DL-3、DL-10：草图版本里设计的编号表与设计说明 */
  const payloadChanges = shallowRef<unknown>(undefined)
  const notes = shallowRef<DesignNote[]>([])
  /** DL-66、DL-68：设计记录 notes.yaml 的全文（草图版本的载荷带来；面板改删后换成写端点返回的全文） */
  const recordText = shallowRef<string | undefined>(undefined)
  /** DL-51：设计里落盘的对话（草图版本的载荷带来） */
  const transcript = shallowRef<TranscriptRecord[] | undefined>(undefined)
  /** EX-11（R1）：草图版本里设计的图解（目标 → HTML） */
  const designExplainerFiles = shallowRef<Record<string, string>>({})
  /** DA-6：AI 正在修改草图（对话「改」的一轮在跑）——编辑分组据此只读；对话在编辑分组之后创建，这里先占位 */
  const aiEditing = shallowRef(false)
  let router: RouterSync | null = null
  const sourceSync = createSourceSync(options.source ?? NO_SOURCE)

  // ── 浏览组的写入口（dispatch 与操作）：持有视图状态，dispatch 是它唯一的赋值处 ──
  const actions = createActions({
    initial: { levelId: '', selection: null, hover: null, toggles: DEFAULT_TOGGLES(RELATION_TYPES), playback: null },
    index,
    context: () => ({
      plan: plan.value,
      levelView: view.value,
      scenarioView: run.scenarioView.value,
      editable: edit.editable,
      structurePair: facts.structurePair,
      hasFacts: hasFacts(),
    }),
    project: (next, idx, history) => router?.write(encodeView(next, idx, plan.value), history),
    choices: () => run.choices.value,
    edit: () => edit,
    show: idx => (index.value = idx),
  })
  const { state, droppedSelection, droppedReason, levelVersion, dispatch } = actions
  /** V17：有没有代码事实——设计版本、历史提交没有（对照、事实不可用）；读取中、出错仍算有（画布自己说明） */
  function hasFacts(): boolean {
    return facts.status.value !== 'design'
  }

  /** O6：分层总览中临时展开的层（只属于这次浏览，不进视图状态与 URL）；层次变化即收起 */
  const expandedBands = shallowRef<string[]>([])
  const toggleBand = (layerId: string) =>
    (expandedBands.value = expandedBands.value.includes(layerId) ? expandedBands.value.filter(x => x !== layerId) : [...expandedBands.value, layerId])
  /** O7：带内列数随画布宽度变化（只在列数变化时重新布局） */
  const layoutOpts = shallowRef<LayoutOptions>({})
  const setCanvasWidth = (px: number, hpx?: number) => {
    // LY-27：视图区占满时画布收起（宽 0），不当作画布变窄重新布局
    if (px <= 0) return
    const bandColumns = bandColumnsFor(px)
    // 审核 S2：画布安全区的大致宽高（扣掉四周留白与上下浮层），按 20 px 取整，窗口小幅变化不重排
    const q = (v: number) => Math.max(0, Math.floor(v / 20) * 20)
    const area = hpx && hpx > 0 ? { w: q(px - 48), h: q(hpx - 170) } : layoutOpts.value.area
    const same = layoutOpts.value.bandColumns === bandColumns && layoutOpts.value.area?.w === area?.w && layoutOpts.value.area?.h === area?.h
    if (!same) layoutOpts.value = { bandColumns, ...(area ? { area } : {}) }
  }
  // ── 浏览组的派生：核心（层次、选中、视角、回放计划、层次视图） ──
  /** X56、X59、L28⑤（线 H，ADR-0089）：草图的视图加工与草图的行——编辑会话建好后接上（会话依赖下面的派生，先留位置） */
  const editViewHook = shallowRef<((v: LevelView) => LevelView) | null>(null)
  const sketchTiersHook = shallowRef<(() => LayoutTiers | null) | null>(null)
  const projection = createProjection({ state, index, expandedBands, editView: editViewHook })
  const { levelId, selection, hover, impactQuery, playback, levelPath, lens, playing, selected, plan, view } = projection
  watch(levelId, () => (expandedBands.value = []))
  // ── 领域派生（ADR-0013）──
  const files = createFiles({ state, index, view, sync: sourceSync, design: !!options.version })
  // 架构治理先于布局：结构边与交互边并集布局（L15），两个视角共用同一份布局（V12）
  const facts = createFacts({ state, index, view, files, sync: sourceSync, design: !!options.version, sketches })
  /** 交给布局的行：草图里用草图的行（打开时当前版本的依赖深度，sketchTiers），浏览用当前层的（L28） */
  const layoutTiersNow = computed<LayoutTiers | null>(() => (state.value.editing && sketchTiersHook.value ? sketchTiersHook.value() : facts.layoutTiers.value))
  const {
    positioned,
    pending: layoutPending,
    slow: layoutSlow,
    failure: layoutFailure,
    retry: retryLayout,
  } = createLayoutSync(view, layoutView, layoutOpts, layoutTiersNow, {})
  // TV-1–TV-9：任务视角（只在从深链进来时）——head 的事实就是本视图的事实，base 的在这里另算
  const task = options.taskView
    ? createTask({
        ...options.taskView,
        index,
        view,
        headOwn: files.ownership,
        headReport: facts.report,
        headFiles: computed(() => (files.payload.value?.status === 'local' ? files.payload.value.files : null)),
        headEntryOf: facts.entryOf,
        headStatus: facts.status,
        headDeps: computed(() => (sourceSync.facts.value?.status === 'ok' ? sourceSync.facts.value.value.deps.deps : null)),
      })
    : null
  // 步骤的代码证据（S16、S17）：时序图的「?」由 run 交给 Layout，所以先于 run 创建
  const evidence = createEvidence({ state, index, plan, planOf: planScenario, files, sync: sourceSync, design: !!options.version, carrierOf: facts.carrierOf })
  const run = createRun({ state, index, levelId, plan, view, positioned, fileOwners: files.owners, evidence: evidence.levels })
  const versions = createVersions({ state, index, designs, commits, baselines, version: options.version, sketchPrompt, sketches })
  const evolution = createEvolution({ state, index, view, files, facts, sync: sourceSync, design: !!options.version })
  const intent = createIntent({ index, designs, sketches, version: options.version })
  // ── 草图画布（X7，ADR-0024、ADR-0025）：只在草图版本上，打开即进入 ──
  const edit = createEdit({
    version: options.version,
    loaded: loadedIndex,
    files: payloadFiles,
    sketch: payloadSketch,
    sketchFiles: payloadSketchFiles,
    current: () => baselines.value.current?.index ?? null,
    // 持久草图交给 AI 时的改动摘要：与「去掉这张草图贡献后的当前版本」比（同服务端 intentChanges）；偏差仍相对当前版本
    handoffCurrent: () => baselines.value.own?.index ?? baselines.value.current?.index ?? null,
    hasBase: () => !!baselines.value.base,
    // X17：设计的基线——载荷给出 base.commit 那一版时用它，否则为当前版本（新建设计时底稿即从当前版本复制）
    baseline: () => baselines.value.base?.index ?? baselines.value.current?.index ?? null,
    // DL-85：任务单的代码证据——当前版本的关系在代码事实里的证实状态
    codeFacts: () => {
      const cur = baselines.value.current?.index
      const rel = cur ? facts.confirmationsFor(cur) : null
      return rel ? { relations: rel } : null
    },
    // R-09（SY-7、SY-8）：任务单的待定——最近一次认可记录的 refs.say.pending（决定记录分组在下面创建，求值时读）
    taskPending: () => decisions.accepted.value?.say?.pending ?? [],
    // DL-89：任务单的实施约定——设计记录（下面创建，求值时读）与设计里的图解目标
    brief: () => {
      const v = options.version
      return isSketchRevision(v)
        ? taskBrief(v.design, recordGroup.notes.value, Object.keys(designExplainerFiles.value ?? {}), edit.session.value?.doc.sketches)
        : undefined
    },
    prompt: () => sketchPrompt.value,
    selection: () => state.value.selection,
    showDiff: () => state.value.toggles.showDiff,
    levelPath: () => levelPath.value,
    dispatch: action => dispatch(action),
    show: idx => (index.value = idx),
    reload: () => reload(),
    writer: options.writer ?? NO_WRITER,
    changesFile: () => payloadChanges.value,
    aiBusy: () => aiEditing.value,
    designInfo: () => {
      const v = options.version
      return isSketchRevision(v) ? designs.value.find(d => d.id === v.design) : undefined
    },
    // LY-18：认可前检查单读对话里「需要你做的事」的条目（对话在下面创建，这里只在求值时读）
    handoffs: () => handoffEntries(dialogue.state.value.transcript),
    // 03 §2.3（合并接缝）：认可前检查单「没有图解的新模块」——设计里有图解的模块（图解分组在下面创建，求值时读）
    explained: () => designExplainers.modules.value,
    // DL-90–DL-93：设计记录（交接结项、保留草图写法、记录与草图一致）；记录分组在下面创建，求值时读
    notes: () => (noteDesign ? recordGroup.notes.value : null),
    // O5：对话里 AI 做过的改动块操作（设计的删除记录之一）；对话在下面创建，求值时读
    designOps: () => dialogue.state.value.transcript.flatMap(e => (e.role === 'agent' ? e.blocks.flatMap(b => (b.kind === 'edit' ? b.ops : [])) : [])),
  })
  const allIssues = computed(() => [...issues.value, ...files.warnings.value, ...facts.gateIssues.value])
  /** W-6、Q7：返工清单——问题页签与画布角标；源码归属与代码事实只对当前版本（G9、K8），草图偏差对设计各轮也有（X4） */
  /** R-13：锚点核对结果（desk.principles 读 GET /api/anchors，在下面创建，求值时读）；只对当前版本，同源码归属 */
  const anchorCheck = shallowRef<AnchorCheck | null>(null)
  const rework = computed<ReworkList | null>(() => {
    const idx = index.value
    if (!idx) return null
    const p = files.payload.value
    const own = files.ownership.value
    const source = !options.version && own && p?.status === 'local' ? { own, tree: p } : undefined
    const report = options.version ? null : facts.report.value
    const evo = options.version ? null : evolution.stats.value
    const checks = intent.checks.value
    const deps = evidence.deps.value
    return reworkList({
      index: idx,
      issues: issues.value,
      ...(source ? { source } : {}),
      ...(report ? { report } : {}),
      ...(evo ? { evolution: evo } : {}),
      // DL-45：当前版本上的核验按门禁口径（已认可未归档设计的偏差为提醒，与 lint:model、arch issues 同口径）
      ...(checks.length ? { sketches: checks, sketchGate: !options.version } : {}),
      ...(deps ? { deps } : {}),
      ...(facts.carriers.value ? { carriers: facts.carriers.value } : {}),
      ...(!options.version && anchorCheck.value ? { anchors: anchorCheck.value } : {}),
    })
  })
  // ── 写入人拥有的文件（B1–B5，ADR-0019；第二十八轮 ADR-0098 决策 3、规格 §10）：页面只写认可类，结果由文件变化推送回来（N5）──
  // 评审意见（feedback）、角色（role）、归档移出界面（W7、PO-3）：智能体经 CLI / MCP 执行
  const writer = options.writer ?? NO_WRITER
  const dv = isDesignVersion(options.version) ? options.version : undefined
  const write = {
    /** 当前版本可加例外与忽略项（B3、B4），都要写理由（W7） */
    canEditRules: !options.version,
    allow: (input: { from: string; to: string; rule?: RuleKind; reason: string }): Promise<WriteOutcome> =>
      options.version ? Promise.resolve({ ok: false, error: '例外只加在当前版本' }) : writer.allow(input),
    ignore: (pattern: string, reason: string): Promise<WriteOutcome> =>
      options.version ? Promise.resolve({ ok: false, error: '忽略项只加在当前版本' }) : writer.ignore({ pattern, reason }),
    /** X4：认可偏差——只对设计版本（轮次或草图）打开的那个设计 */
    canAccept: !!dv,
    accept: (deviation: string, reason: string): Promise<WriteOutcome> =>
      dv ? writer.accept({ design: dv.design, deviation, reason }) : Promise.resolve({ ok: false, error: '只有设计版本能认可偏差' }),
    /** W4-2：核心模块没有入边时写理由放行——只对打开的那个设计 */
    waive: (module: string, reason: string): Promise<WriteOutcome> =>
      dv ? writer.waive({ design: dv.design, module, reason }) : Promise.resolve({ ok: false, error: '只有设计能写理由放行' }),
  }
  // ── 第二十八轮 PO-8（规格 §10）：own / baseline 的认可——先预览、确认时带 expect；只在当前版本 ──
  const governance = createGovernanceConfirm({ writer, enabled: !options.version })
  // ── DR 组：项目级决定记录（G0-2），按打开的设计过滤；写入后随文件推送重读 ──
  const decisions = createDecisions({ writer, design: dv?.design ?? null })
  // ── 人确认层（Z1–Z6，ADR-0023）：确认状态的派生与确认的写入意图；只对当前版本 ──
  const review = createReview({ index, version: options.version, writer })
  const explainers = createExplainers({ index })
  // R1（ADR-0069）：设计里的图解——草图里「图解」标签的来源、回落与写入
  const designExplainers = createDesignExplainers({
    design: isSketchRevision(options.version) ? options.version.design : null,
    files: designExplainerFiles,
    index,
    current: () => baselines.value.current?.index ?? null,
    active: () => edit.active.value && edit.target?.kind === 'design',
    selection: () => state.value.selection,
    sheet: () => edit.session.value?.mount ?? null,
    writer: options.writer ?? NO_WRITER,
    reload: () => reload(),
    // EX-19（合并接缝）：设计图解引用的设计记录取 A 线的设计记录分组（在下面创建，求值时读）
    record: () => recordGroup.notes.value,
  })

  /** W-6、Q9：给 agent 的指令（Markdown）；不给返工项时为整份清单 */
  /** LY-13：核对标签的系统 / 层汇总——这几棵子树里的返工项按五类计数（口径同返工清单） */
  function reworkScope(roots: readonly string[]) {
    const list = rework.value
    const idx = index.value
    return list && idx ? reworkScopeOf(list, idx, roots) : null
  }

  function reworkPrompt(item?: ReworkItem): string {
    const list = rework.value
    if (!list) return ''
    const p = files.payload.value
    const opts = { modelDir: modelDir.value, ...(p?.status === 'local' ? { sourceRoot: p.root } : {}) }
    return item ? reworkItemMarkdown(item, opts) : reworkMarkdown(list, `${index.value!.model.system.name}（${options.project ?? index.value!.rootId}）`, opts)
  }

  /** 开关：读取来自视图状态，写入即 dispatch(toggle)（呈现层可直接 v-model） */
  const toggles = new Proxy({} as Toggles, {
    get: (_, key) => state.value.toggles[key as keyof Toggles],
    set: (_, key, value) => {
      setToggles({ [key]: value } as Partial<Toggles>)
      return true
    },
    has: (_, key) => key in state.value.toggles,
    ownKeys: () => Reflect.ownKeys(state.value.toggles),
    getOwnPropertyDescriptor: (_, key) => ({ ...Reflect.getOwnPropertyDescriptor(state.value.toggles, key), configurable: true }),
  })

  // ── 加载（模型源同步）──
  /**
   * N5：重新加载按发起先后算——文件变化与写入后的重新加载会并发，先发起、后返回的旧载荷不能盖住已经用上的新载荷（认可后迟到的旧状态曾把信息条回滚成「起草中」）；
   * 没有更新的结果落地时照常用上（不等「最后一次」：别处一直在改文件时那样会永远落不了地）
   */
  let reloadStarted = 0
  let reloadApplied = 0
  async function reload() {
    const n = ++reloadStarted
    try {
      const loaded = await fetchAndLoad(fetchModel)
      if (n < reloadApplied) return
      reloadApplied = n
      const prevIndex = index.value
      const previousPath = prevIndex && levelId.value ? (prevIndex.pathOf.get(levelId.value) ?? []) : []
      modelDir.value = loaded.payload.dir
      // X6（联调 64 A-2）：开发服务器给的人拥有文件指纹比对并进描述问题，核对卡出「人拥有的文件改了」（→ R1 after: own）
      issues.value = [...loaded.model.issues, ...(loaded.payload.ownedIssues ?? [])]
      // DR 组：决定记录随描述一起重读（写入后由文件推送触发，N5）
      void decisions.refresh()
      designs.value = loaded.payload.designs ?? []
      commits.value = loaded.payload.commits ?? []
      sketchPrompt.value = loaded.payload.sketchPrompt ?? ''
      sketches.value = loaded.payload.sketches ?? []
      baselines.value = loaded.baselines
      payloadFiles.value = loaded.payload.files
      payloadSketch.value = loaded.payload.sketch
      payloadSketchFiles.value = loaded.payload.sketchFiles
      payloadChanges.value = loaded.payload.changes
      notes.value = loaded.payload.notes ?? []
      recordText.value = loaded.payload.record
      transcript.value = loaded.payload.transcript
      designExplainerFiles.value = loaded.payload.designExplainers ?? {}
      loadedIndex.value = loaded.model.index
      status.value = 'ready'
      loadError.value = undefined
      // 编辑中的草图先比对并给出要显示的索引；首次加载由 init() 按 URL 决定层次，重新加载时保留层次与选中（N5）
      actions.reloaded(prevIndex ? previousPath : null)
      if (prevIndex) void sourceSync.refresh()
    } catch (e) {
      if (n < reloadApplied) return
      status.value = index.value ? 'ready' : 'error'
      loadError.value = e instanceof Error ? e.message : String(e)
    }
  }

  /** 订阅本项目的描述变化（开发态 import.meta.hot），返回取消订阅函数 */
  function watchChanges(events: ChangeEvents | undefined) {
    return watchModelChanges(events, options.project, () => void reload())
  }

  function attachRouter(r: Router) {
    router?.stop()
    router = createRouterSync(r, options, query => {
      dispatch({ type: 'restore', query })
      // 联调 54 A-3：同一任务视角里只改 `sel`（不重建视图）也按 TV-12 认草图实体
      const s = task?.sketch.value?.sketch
      if (!query.sel || state.value.selection || !s || !index.value) return
      const t = sketchAnchorTarget(index.value, s, query.sel)
      if (t) dispatch({ type: 'select', selection: t })
    })
  }

  const sameSelection = (a: { kind: string; id: string } | null, b: { kind: string; id: string }) => !!a && a.kind === b.kind && a.id === b.id

  /** 首次加载：以 URL 为准 */
  async function init() {
    void sourceSync.refresh()
    await reload()
    if (!index.value) return
    const query = router?.query() ?? {}
    dispatch({ type: 'restore', query })
    // TV-2（X5 `m`）：地址没指定层次时，定位到涉及模块的公共父层
    if (task) {
      // TV-12（联调 48 C-2）：约定草图到了以后，`sel` 指草图实体（描述里没有，恢复时被丢弃）的换成描述里能选中的
      void task.init().then(() => {
        const s = task.sketch.value?.sketch
        if (!query.sel || state.value.selection || !s || !index.value) return
        const t = sketchAnchorTarget(index.value, s, query.sel)
        if (t) dispatch({ type: 'select', selection: t })
      })
      const landing = query.level ? null : taskViewLevel(index.value, task.link.modules)
      if (landing && landing !== state.value.levelId) dispatch({ type: 'goTo', id: landing, select: state.value.selection })
    }
    // X7a：草图版本打开即进入草图画布
    if (edit.editable && edit.enter()) {
      // AP-39（T6 N3，规格 §8.2）：深链带 level / sel 时，进草图画布后落到 level 那一张、选中 sel——检视的主语落在 sel 上（进画布按会话的挂载点定层次、恢复被挡，这里补上）
      const sel = decodeSelection(query.sel)
      const root = index.value.rootId
      if (query.level && query.level !== state.value.levelId) edit.openMount(query.level === root ? ROOT_MOUNT : query.level)
      if (sel && (sel.kind === 'module' || sel.kind === 'relation') && !sameSelection(state.value.selection, sel)) dispatch({ type: 'select', selection: sel })
    }
    levelVersion.value++
  }

  // ── 操作：构造动作并 dispatch（浏览组的写入口） ──
  const {
    drillInto,
    goTo,
    goUp,
    select,
    revealRelation,
    revealModule,
    setHover,
    queryImpact,
    setToggles,
    openScenario,
    closeScenario,
    setLens,
    next,
    prev,
    seek,
    chooseBranch,
    selectFile,
    pressKey,
  } = actions

  // ── 工作区（LY，ADR-0064）：视图区的排布与开合是另一个值，只经 workspaceTransition 改变；不进 URL ──
  // 视图标签跟随主语（内容是（主语, 标签类型）的纯函数），这里没有「打开资料」的协调，只有：情境 → setContext（LY-11）、选中另一个文件 → 源代码预览（G15）
  const workspaceState = shallowRef<WorkspaceState>(EMPTY_WORKSPACE)
  const workspaceDispatch = (a: WorkspaceAction) => void (workspaceState.value = workspaceTransition(workspaceState.value, a))
  /** IA-86：竖栏在「原则」页（呈现层的 SIDE_NAV 写进来）——没有选中时主语是「全部原则」 */
  const principlePage = shallowRef(false)
  /** LY-7、LY-7a：主语——选中；没有时为当前层次的父模块，根层即系统（原则页为全部原则，IA-86） */
  const subject = computed<Subject | null>(() => (index.value ? subjectOf(state.value, index.value.rootId, principlePage.value) : null))
  /** LY-11c：情境由视图状态（场景）与编辑会话推出；IA-86：原则类主语换「支撑 · 履历 · 核对」，一次设计换「改了什么」 */
  const principleContext = computed<'principle' | 'event' | null>(() => {
    const k = subject.value?.kind
    return k === 'design' ? 'event' : k === 'principles' || k === 'goal' || k === 'principle' || k === 'conclusion' ? 'principle' : null
  })
  const layoutContext = computed(() => layoutContextOf(!!playback.value, edit.active.value, principleContext.value))
  watch(layoutContext, context => workspaceDispatch({ type: 'setContext', context }), { immediate: true })
  watch(
    () => files.selected.value,
    (path, was) => path && path !== was && workspaceDispatch({ type: 'open', doc: { kind: 'source', path } }),
    { immediate: true },
  )
  // ── 对话（DA-1、DL-12）：选中 / 视角 → 锚点；进入草图画布的对话标签由草图情境的排布给出（LY-11） ──
  // 对话锚点的画布情境：草图；主张态与回放按交互；对照 / 事实态按结构（DA-1 的 perspective 仍是这三个词）
  const canvas = computed(() => (edit.active.value ? 'sketch' : lens.value === 'claim' || playing.value ? 'interaction' : 'structure'))
  const dialogue = createDialogue({
    project: options.project,
    index,
    // F4（第二十七轮审核）：锚点跟着视图区的主语（选中；没有时为当前父模块，根层为系统），不只跟选中
    selection: subject,
    level: levelId,
    step: computed(() => {
      const f = run.frame.value
      const sc = playback.value?.scenarioId
      return f && sc ? { scenario: sc, frame: { id: f.id, from: f.from, to: f.to, ...(f.label ? { label: f.label } : {}) } } : null
    }),
    perspective: canvas,
    transport: options.agent ?? NO_AGENT,
    // 线 C（ADR-0092，DL-104）：对话常驻视图区底部——「打开对话」= 展开对话条（原「对话」资料标签删除）
    openTab: () => workspaceDispatch({ type: 'setDialogueBar', open: true }),
    history: () => transcript.value,
    // DA-6：草图里的「改」——锚点带当前张，请求带草图上下文，一轮说完应用到编辑会话（提议卡）
    sketch: {
      active: () => edit.active.value && edit.target?.kind === 'design',
      design: () => (edit.target?.kind === 'design' ? edit.target.design : undefined),
      mount: () => edit.session.value?.mount ?? null,
      context: () => edit.changes.context(),
      // DL-98（线 I）：发送时把本回合人的改动作为附件交给 AI
      handOff: () => edit.changes.handOff(),
      apply: (blocks, turn) => edit.changes.applyAgentRound(blocks, turn),
      explainers: (blocks, turn) => void designExplainers.accept(blocks, turn),
      nameOf: id => (id === ROOT_MOUNT ? (baselines.value.current?.index.model.system.name ?? id) : edit.nameOf(id)),
      lock: () => edit.statusLock.value,
      sheetHas: id => edit.sheetHas(id),
    },
  })
  // ── 第二十九轮（ADR-0100）：说一说 / 猜一猜 / 回忆——与「问一问」同一个主语，另一条线（不进对话转录） ──
  const say = createSay({
    project: options.project,
    transport: options.agent ?? NO_AGENT,
    personal: options.personal ?? NO_PERSONAL,
    anchor: () => dialogue.state.value.anchor,
    anchorLabel: () => dialogue.anchorText(dialogue.state.value.anchor),
    ...(options.history ? { history: options.history } : {}),
    ...(options.trace ? { trace: options.trace } : {}),
    todoCount: () => todo.project.value?.count ?? 0,
    noDecision: () => edit.noDecision.value,
    // 验收 #21：认可后地图上的「待定 / 没讲」
    acceptedSay: () => {
      const d = versions.design.value
      const a = decisions.accepted.value
      return d && a ? { design: d.id, pending: a.say?.pending ?? [] } : null
    },
    relationEnds: id => {
      const r = index.value?.relations.get(id)
      return r ? [r.from, r.to] : []
    },
    // B1：在设计草图里说一说，带草图上下文（锚点可以是草图根或草图里新建的模块）
    sketch: () => (edit.active.value && edit.target?.kind === 'design' ? edit.changes.context() : null),
  })
  // ── 线 H（ADR-0089）：编辑层——草图的行、总是画出的被改动关系、改动晕与徽标（只在编辑态；校验与改动清单读设计索引，不受影响） ──
  /**
   * 裁决 22：因换带变了归类的关系——改动项里的（设计索引口径），加上画布索引里同一层的（更深一层聚合上来的关系只在画布索引里，X60）
   */
  const reclassifiedNow = (): string[] => {
    const items = edit.changes.items.value
    const out = new Set(items.flatMap(it => it.reclassified ?? []))
    const base = baselines.value.base?.index ?? baselines.value.current?.index
    const idx = index.value
    const parent = state.value.levelId
    if (base && idx && parent && items.some(it => it.kind === 'restratified')) for (const r of reclassified(base, idx, parent)) out.add(r)
    return [...out]
  }
  editViewHook.value = v => {
    const idx = index.value
    return idx ? withAlwaysDrawn(v, editMarks(v, edit.changes.items.value, reclassifiedNow()).alwaysDrawn, idx) : v
  }
  sketchTiersHook.value = () => {
    const cur = baselines.value.current?.index ?? null
    return view.value ? sketchTiers(cur, facts.reportFor(cur), view.value) : null
  }
  /** C8：画布场景的编辑输入（浏览时为 null） */
  const editMarksNow = computed<EditMarks | null>(() =>
    state.value.editing && view.value ? editMarks(view.value, edit.changes.items.value, reclassifiedNow()) : null,
  )
  // EX-21（R6）：检查单「没有图解的新模块」的批量生成——逐个排队成对话的一轮，每轮锚到那个模块，可停
  const explainerQueue = createExplainerQueue({
    running: () => (dialogue.state.value.run.status === 'running' ? dialogue.state.value.run.turn : null),
    generate: target => {
      dialogue.open(target)
      dialogue.send({ text: designExplainers.request(target), mode: dialogue.state.value.lock ? 'ask' : 'edit', images: [] })
    },
    stop: () => dialogue.dispatch({ type: 'stop' }),
  })
  // DA-6、ADR-0063 决策 10：AI 修改草图的一轮在跑时，编辑分组只读
  watch(
    () => dialogue.editing(),
    on => (aiEditing.value = on),
    { immediate: true },
  )

  /** DA-10、DL-10：设计说明——草图版本里设计的 notes/；存为设计说明（写端点）后重新加载并打开预览标签 */
  const noteDesign = isSketchRevision(options.version) ? options.version.design : null
  const notesGroup = {
    list: notes,
    design: noteDesign,
    open: (file: string) => workspaceDispatch({ type: 'open', doc: { kind: 'note', file } }),
    async save(input: { title: string; text: string; module?: string }): Promise<{ ok: true; file: string } | { ok: false; error: string }> {
      if (!noteDesign) return { ok: false, error: '设计说明只在设计的草图里存' }
      const r = await writer.saveNote({ design: noteDesign, ...input })
      if (!r.ok) return r
      await reload()
      workspaceDispatch({ type: 'open', doc: { kind: 'note', file: r.file } })
      return r
    },
  }

  /**
   * DL-66、DL-68、DL-70：设计记录——读（宽进，坏条目的原因一并给出）、人在面板上改 / 删一条（经写端点，返回全文后就地换上）、
   * 采纳 AI 给的目标草稿（写 design.yaml 并登记指纹，重新加载）
   */
  const parsedRecord = computed(() => parseDesignNotes(recordText.value ?? ''))
  const recordGroup = {
    design: noteDesign,
    notes: computed(() => parsedRecord.value.notes),
    issues: computed(() => parsedRecord.value.issues),
    /** ⑨、⑯（SY-44、SY-45）：每条决定的依据视图（记号、已生效 / 目标、落点模块）；无根只在 CL-11 要查的设计里标 */
    basis: computed(() => {
      const p = index.value?.principles
      const info = noteDesign ? designs.value.find(d => d.id === noteDesign) : undefined
      return basisViews(noteDesign ?? '', parsedRecord.value.notes, p, !!p && checksUnrooted(info?.createdAt))
    }),
    /** ⑯：设计目标（design.yaml 的 goal） */
    goal: computed(() => (noteDesign ? (designs.value.find(d => d.id === noteDesign)?.goal ?? '') : '')),
    /** ⑯：在资料区打开这份设计的「方案」标签 */
    openPlan: () => noteDesign && workspaceDispatch({ type: 'open', doc: { kind: 'plan', design: noteDesign } }),
    /** 血缘关系的中文名（搬移 / 合并 / 拆分） */
    lineageLabel: NOTE_LINEAGE_LABEL,
    /** 设计已实现 / 已放弃时只看 */
    readonly: computed(() => {
      const st = edit.approval.status.value
      return !noteDesign || (!!st && isArchived(st))
    }),
    async update(id: string, patch: Record<string, unknown>): Promise<{ ok: true } | { ok: false; error: string }> {
      if (!noteDesign) return { ok: false, error: '设计记录只在设计的草图里' }
      const r = await writer.editRecord({ design: noteDesign, update: { id, patch } })
      if (!r.ok) return r
      recordText.value = r.text
      return { ok: true }
    },
    async remove(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
      if (!noteDesign) return { ok: false, error: '设计记录只在设计的草图里' }
      const r = await writer.editRecord({ design: noteDesign, remove: id })
      if (!r.ok) return r
      recordText.value = r.text
      return { ok: true }
    },
    /** DL-90：检查单上的交接结项、作废、保留草图写法（经写端点，返回全文后就地换上） */
    async act(op: PageNoteOp): Promise<{ ok: true } | { ok: false; error: string }> {
      if (!noteDesign) return { ok: false, error: '设计记录只在设计的草图里' }
      const r = await writer.editRecord({ design: noteDesign, op })
      if (!r.ok) return r
      recordText.value = r.text
      return { ok: true }
    },
    /** DL-70：采纳为目标 */
    async adoptGoal(goal: string): Promise<{ ok: true } | { ok: false; error: string }> {
      if (!noteDesign) return { ok: false, error: '目标只在设计的草图里采纳' }
      const r = await writer.setGoal({ design: noteDesign, goal })
      if (!r.ok) return r
      await reload()
      return { ok: true }
    },
  }

  /** V17：三态各自是否可用（null = 可用，否则为原因）——草图、没有代码事实的版本只有主张 */
  const lensAvailable = computed(() => lensAvailability(state.value, hasFacts()))
  /**
   * ADR-0096（第二十八轮批 4）：「代码 ▾」——画法、可用性、事实来源（W4-3）、两处静息补救（W2，CV-9、CV-10）与打开动作。
   * 呈现层只读这里、只发 open。
   */
  const quietInputs = () => ({
    lens: lens.value,
    contrastAvailable: !lensAvailable.value.contrast,
    playing: playing.value,
    contrast: facts.contrast.value,
    view: view.value,
    drawableDeps: drawableDeps.value,
  })
  /**
   * W4-11：只看依赖静息时画得出来的、本级兄弟之间的依赖——只引类型的缺省收起、一端是框外芯片（边界节点）的不算；描述为空引导据此判断，
   * 免得点了引导看到的是空图
   */
  const drawableDeps = computed(() => {
    const c = facts.contrast.value
    const r = facts.report.value
    const idx = index.value
    const v = view.value
    if (!c || !r || !idx || !v) return 0
    const present = new Set(v.nodes.map(n => n.id))
    const inFrame = (m: string) => {
      const id = nodeOf(idx, v, present, m)
      return !!id && !id.startsWith('boundary:')
    }
    let n = 0
    for (const k of c.deps.keys()) {
      const md = r.moduleDeps.get(k)
      if (md && depGroupOf(md) !== 'type' && inFrame(md.from) && inFrame(md.to)) n++
    }
    return n
  })
  const code = {
    source: computed(() => {
      const p = files.payload.value
      const local = p?.status === 'local' ? p : null
      return codeSourceOf({
        hasFacts: hasFacts() && !state.value.editing,
        taskHead: options.taskView?.link.head ?? null,
        head: local?.commitDelta?.head ?? null,
        described: index.value?.model.system.source?.commit ?? null,
      })
    }),
    quietDiff: computed(() => quietDiffOf(quietInputs())),
    emptyClaim: computed(() => emptyClaimOf(quietInputs())),
    /** CV-1、CV-9：切画法；给 at（处的键）时打开对照并停在那一处（同一步进历史） */
    open: (l: Lens, at?: string) => setLens(l, at ? { kind: 'pair', id: at } : undefined),
    /**
     * H5、W4-6、W4-7：一对视图节点的全部代码联系——两个方向（a→b、b→a）投影到这一对的模块依赖，一条只进一组（depGroupOf），
     * 组按 DEP_GROUPS 次序、空组不列；行带未解释 / 违规与第一处文件依赖（`文件名:行`，全路径另给）
     */
    pairCode: (pair: string) => {
      const r = facts.report.value
      if (!r) return []
      const [a, b] = pair.split('=>')
      const rows = [...facts.pairDeps(`${a}=>${b}`), ...facts.pairDeps(`${b}=>${a}`)].map(d => {
        const md = r.moduleDeps.get(d.key)
        const f = md?.files[0]
        return {
          ...d,
          group: md ? depGroupOf(md) : ('type' as const),
          files: md?.files.length ?? 0,
          at: f ? `${f.from.split('/').pop()}:${f.line}` : '',
          path: f ? `${f.from}:${f.line}` : '',
          names: [...new Set((md?.files ?? []).flatMap(x => x.names ?? []))],
        }
      })
      return DEP_GROUPS.map(g => ({ ...g, items: rows.filter(x => x.group === g.group) })).filter(g => g.items.length)
    },
    /** CV-7、TD-13：这一处（键）对应的件（待确认、待修） */
    todosAt: (placeKey: string) => {
      const p = facts.contrast.value?.places.find(x => x.key === placeKey)
      const t = todo.project.value
      return p && t ? todosOfPlace(p, [...t.confirm, ...t.fix]) : []
    },
    /** CV-7：一件待办落在本层哪一处（键）；不在任何一处为 null */
    placeOf: (item: Parameters<typeof placeOfTodo>[1]) => {
      const c = facts.contrast.value
      const i = placeOfTodo(c, item)
      return i === null ? null : c!.places[i].key
    },
  }
  // C7：视图区的定位是一次性的——主语（层次、选中）或三态一变即清（「用户再操作即清」的视图状态一半；工作区一半在 workspaceTransition）
  watch([levelId, selection, lens], () => {
    if (workspaceState.value.locate) workspaceDispatch({ type: 'locate', target: null })
  })

  const workspace = {
    state: workspaceState,
    context: layoutContext,
    dispatch: workspaceDispatch,
    /** IA-17：在预览位打开一份资料（文档、依据）——替换预览位里原来的；视图区收起时展开 */
    open: (doc: DocRef) => {
      if (!viewsShownOf(workspaceState.value)) workspaceDispatch({ type: 'setCollapsed', collapsed: false })
      workspaceDispatch({ type: 'open', doc })
    },
    /** IA-20：「依据 ›」——在预览位打开这个锚点的依据（锚点自带上下文，agent-interface §6） */
    openEvidence: (anchor: string) => {
      if (!viewsShownOf(workspaceState.value)) workspaceDispatch({ type: 'setCollapsed', collapsed: false })
      workspaceDispatch({ type: 'open', doc: { kind: 'evidence', anchor } })
    },
    /** 这份资料是否已在视图区开着（任一组） */
    isOpen: (doc: DocRef) => hasTab(workspaceState.value, docKey(doc)),
    /** 视图里的引用请求看某个视图标签：常驻的激活，按需的（看接口来去、关系总览、履历）开在预览位；视图区收起时展开。canvas 线的「关系总览 ›」入口调 showView('matrix') */
    showView: (view: ViewKind) => {
      if (!viewsShownOf(workspaceState.value)) workspaceDispatch({ type: 'setCollapsed', collapsed: false })
      // IA-17、IA-19：看接口来去、关系总览、履历按需开在预览位（替换原来的）；常驻标签只激活
      if (isPreviewView(view)) workspaceDispatch({ type: 'openView', view })
      else workspaceDispatch({ type: 'activate', id: viewKey(view) })
    },
    /** LY-27：占满切换（再点同一个还原；主语不丢） */
    setFill: (fill: Fill) => workspaceDispatch({ type: 'setFill', fill }),
    /** C7：打开矩阵并定位（「+N 条未画」、输入输出「层内 N 条」发）；null = 清掉 */
    locate: (target: Locate | null) => workspaceDispatch({ type: 'locate', target }),
    /** LY-27：视图区是否露出 */
    shown: computed(() => viewsShownOf(workspaceState.value)),
    // ── 线 C（ADR-0092）：对话条与闪带 ──
    /** LY-36：对话条展开 / 收起、拖高度 */
    setDialogueBar: (bar: { open?: boolean; height?: number }) => workspaceDispatch({ type: 'setDialogueBar', ...bar }),
    /** I8 flashBand：让画布上这条带（层模块）闪一下；画布读 state.flash（线 B） */
    flashBand: (band: string) => workspaceDispatch({ type: 'flashBand', band }),
  }

  if (options.memory) attachWorkspaceMemory(options.memory, workspaceState, workspaceDispatch)

  /**
   * LY-15、EX-5：看某个模块的图解 = 选中它（系统 = 回到根层、取消选中），并激活图解标签——视图标签跟随主语，没有「按模块开图解」
   */
  // 线 D（ADR-0093 TD-1）：待办分组；对照计数（levelContrast）不另算，违规条目与它同源（TD-9）
  const todo = createTodo({
    index: () => index.value,
    rework: () => rework.value,
    review,
    evolution,
    report: () => (options.version ? null : facts.report.value),
    ownersOf: file => files.ownership.value?.owners.get(file) ?? [],
    // 线 A（审核 S10）：与描述页同口径，没有代码事实时写了 rule 的也算没检查
    uncheckedInvariants: (idx, root) => uncheckedInvariants(idx, root, options.version ? null : facts.report.value),
    againstOf: id => (facts.status.value === 'ready' ? facts.againstOf(id) : []),
    longFilesOf: id => {
      const max = files.maxLines.value
      const list = files
        .filesOf(id)
        .map(file => ({ file, lines: files.lines.value[file] ?? 0 }))
        .filter(f => isLong(f.lines, max))
        .sort((a, b) => b.lines - a.lines)
      return { files: list, max }
    },
  })

  // 第二十九轮（ADR-0099，IA-86–IA-92）：原则页、支撑二级图、履历、对比基线、地图透镜与贴身记号；核对只读上面的 todo
  const principles = createPrinciples({
    project: options.project,
    version: options.version,
    index,
    state,
    view,
    todo,
    reader: options.principles !== undefined ? options.principles : options.writer ? httpPrinciplesReader() : null,
  })
  watch(principlePage, on => (principles.page.value = on), { immediate: true })
  if (!options.version) watch(principles.anchorCheck, a => (anchorCheck.value = a), { immediate: true })

  function readExplainer(id: string) {
    const idx = index.value
    if (!idx) return
    if (id === idx.rootId) {
      if (state.value.levelId !== idx.rootId) goTo(idx.rootId, null)
      else select(null)
    } else if (edit.active.value) select({ kind: 'module', id })
    else revealModule(id)
    workspace.showView('explainer')
  }

  // ── 线 A（第二十七轮，ADR-0090 ST-13，I8 draftStrata）：据此起草分层——新建一个设计、草图里写入按依赖深度排的草案，展开对话并预填请 AI 起名与自查 ──
  /**
   * 草案取当前版本（loadedIndex）：位置按 levelPositions（有代码事实取值依赖，没有时由交互推出，Q14）。
   * 挂载点：根与根的子模块画在根草图里（X9），其余挂在父模块自己；草案写在草图的 strata[父模块]（多成员层在草图里只提醒，ST-8）。
   * 新建成功后不在这里换路由——调用方（模块树右键、画布角）按返回的 design 打开 /d/<设计>/sketch；对话的预填在这里先放好。
   * 非根草图里编辑分层（ADR-0052 Q6）本轮不做：草案只是写进文件交给对话。
   */
  async function draftStrata(parentId: string): Promise<{ ok: true; design: string } | { ok: false; error: string }> {
    const idx = loadedIndex.value ?? index.value
    if (!idx) return { ok: false, error: '描述还没加载' }
    if (options.version) return { ok: false, error: '只在当前版本上起草' }
    if (parentId !== idx.rootId && !idx.modules.has(parentId)) return { ok: false, error: `没有模块「${parentId}」` }
    if (isLayered(idx, parentId)) return { ok: false, error: `「${moduleName(idx, parentId)}」已经声明了分层` }
    const positions = levelPositions(idx, tierView(idx, parentId), facts.reportFor(idx))
    if (!positions) return { ok: false, error: '这一级不能按依赖深度起草' }
    const draft = draftStrataOf(idx, parentId, positions)
    const parentOfMount = parentId === idx.rootId || idx.modules.get(parentId)?.parentId === idx.rootId
    const mount = parentOfMount ? ROOT_MOUNT : parentId
    const key = parentId === idx.rootId ? ROOT_MOUNT : parentId
    const id = `draft-strata-${parentId.replace(/[^A-Za-z0-9]+/g, '-')}-${Date.now().toString(36)}`
    const seed = seedFromBaseline(mount, idx, { id })
    const sketch = { ...seed, strata: { ...(seed.strata ?? {}), [key]: draft.strata } }
    const r = await writer.createDesign({
      id,
      name: `据此起草：${moduleName(idx, parentId)} 的分层`,
      goal: '按依赖深度给出分层草案，请 AI 起名与按升维判据自查（ADR-0090）',
      mount,
      sketch,
    })
    if (!r.ok) return { ok: false, error: r.error }
    dialogue.ask(draftPrompt(idx, parentId, draft), parentId === idx.rootId ? undefined : parentId)
    return { ok: true, design: id }
  }

  /**
   * IA-20、EV-7（C4）：「依据 ›」——锚点按当前打开的版本带上下文（设计 @design:<ID>，历史提交 @<提交>，当前版本省略），
   * 读取与 `arch evidence` 同一个出口；界面不加工。没有服务端（只看描述的测试）时 read 回原因。
   */
  const basis = {
    anchorOf: (key: string): string => {
      const v = options.version
      return isDesignVersion(v) ? `${key}@design:${v.design}` : isCommitVersion(v) ? `${key}@${v.commit}` : key
    },
    read: (anchor: string): Promise<{ ok: true; doc: EvidenceDoc } | { ok: false; error: string }> => {
      const w = options.writer
      return w?.evidence ? w.evidence({ anchor }) : Promise.resolve({ ok: false, error: '没有架构台服务：依据由 `npm run arch -- evidence` 给出' })
    },
    open: (key: string) => workspace.openEvidence(basis.anchorOf(key)),
  }

  return {
    project: options.project,
    version: options.version,
    /** IA-20：「依据 ›」的锚点与读取 */
    basis,
    // 核心（只读使用）
    state,
    status,
    loadError,
    index,
    issues,
    allIssues,
    rework,
    reworkScope,
    reworkPrompt,
    expandedBands,
    toggleBand,
    setCanvasWidth,
    write,
    governance,
    decisions,
    modelDir,
    levelId,
    levelPath,
    selection,
    selected,
    hover,
    impactQuery,
    playing,
    /** V17：三态与各自可用性 */
    lens,
    lensAvailable,
    plan,
    subject,
    droppedSelection,
    /** CV-5：被清空的原因 */
    droppedReason,
    /** ADR-0096：代码 ▾ */
    code,
    toggles,
    view,
    positioned,
    /** C8（线 H）：草图画布的编辑记号；浏览时为 null */
    editMarks: editMarksNow,
    /** C1：交给布局的行的来源（草图里为 sketchTiers）；编辑层按它求行（rowsFor） */
    layoutTiers: layoutTiersNow,
    layoutPending,
    /** L52：布局等得久（画布写「正在排布…」）、失败的原因（画布给错误与「重试」）、重试 */
    layoutSlow,
    layoutFailure,
    retryLayout,
    levelVersion,
    playback,
    // 领域派生
    /** TV-1–TV-9：任务视角；不是从深链进来时为 null */
    task,
    run,
    files,
    versions,
    facts,
    review,
    explainers,
    designExplainers,
    explainerQueue,
    evolution,
    intent,
    evidence,
    edit,
    workspace,
    dialogue,
    /** ADR-0100：说与猜（会话里的值；个人记录只本机） */
    say,
    notes: notesGroup,
    record: recordGroup,
    // 操作
    dispatch,
    init,
    reload,
    attachRouter,
    watchChanges,
    drillInto,
    goTo,
    goUp,
    // L1-2（ADR-0100）：猜一猜 / 回忆在地图上作答时，点模块只切换「猜了」、主语不变
    select: (sel: Parameters<typeof select>[0]) => (say.pick(sel?.kind === 'module' ? sel.id : null) ? undefined : select(sel)),
    revealRelation,
    revealModule,
    // 验收 #23：地图上作答期间悬停模块不出一跳聚焦（像换了主语，也会露答案）
    setHover: (h: Parameters<typeof setHover>[0]) => setHover(h && (h.kind === 'module' || h.kind === 'actor') && say.answering() ? null : h),
    queryImpact,
    setToggles,
    pressKey,
    openScenario,
    closeScenario,
    setLens,
    next,
    prev,
    seek,
    chooseBranch,
    selectFile,
    readExplainer,
    // 线 A（第二十七轮，ST-13）：据此起草分层（模块树右键、画布角都调它）
    draftStrata,
    // ── 线 D（第二十七轮，ADR-0093 TD-1）：待办的唯一数据源——核对卡、待办页、胶囊、竖栏徽标、模块树 ⚠N 都读它 ──
    todo,
    /** 第二十九轮：原则（desk.principles）；principlePage 由侧栏写 */
    principles,
    principlePage,
    /** IA-87、IA-88：透镜与对比基线的意图 */
    setPrincipleLens: (anchor: string | null) => dispatch({ type: 'setPrincipleLens', anchor }),
    setCompare: (base: string | null) => dispatch({ type: 'setCompare', base }),
  }
}

export type DeskState = ReturnType<typeof createDeskState>
