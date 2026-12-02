<script setup lang="ts">
/**
 * GraphCanvas：把 PositionedView 画成节点和边；处理平移（拖空白处或按住空格拖动）、缩放（Ctrl + 滚轮）、单击、双击、悬停。
 * 回放中作为舞台（V5）：本层参与的节点与走过的边突出、其余变淡，当前消息沿步骤方向流动（P10），
 * 本层没有视图边的消息画临时线（经由上层关系 P15 / 未建模 P11），步骤序号可单击指向（R13），停在分支点时预览各选项（F6）。
 * 舞台按交互关系显示方式（在工具栏「显示 ▾」切换，L49）隐藏或淡化不参与的节点与静态边（V5、V8），「在画布上显示」的对象照常（V9）；
 * 选中步骤时其余走过的边与步骤序号淡为灰色；选中其他对象时不变灰，舞台始终按进度（R15、R16）。
 * 选中文件时，其归属模块在本层的投影节点加文件高亮（G14）。
 * 交互视角开启「代码事实」时叠加证实标记、违规与代码依赖叠加线、本层的环（K9、Y4）；单击叠加线即选中它（K10）。
 * 结构视角（ADR-0031）：节点不动，交互边换成结构边（L15、L16），单击结构边即选中这对节点的代码依赖（`sel=d:`）；节点标指标与不稳定度（L17）、
 * 选中模块时标影响面（K15）、本层的环常显（Y4）；画布角计收起的只引类型依赖边（L15），没有代码事实时说明只画允许依赖（U16）。
 * 第八轮（ADR-0032）：结构边即束，按显示偏好过滤（desk.facts.structureDisplay，L21），画布角计收起的只引类型 / 值使用 / 已解释；
 * 交互视角选中交互时叠加承载（L22）、混合标记（L23）；开启「演化」时叠加热度角标（J5）。
 * 第二十六轮减负（ADR-0086）：表面点阵、端口记号、把手角标、节点上的入出与表面 W、时间耦合线撤掉；画布角的计数只剩「+N 条未画」（右上，
 * 单击列出各对、发 locate 打开矩阵并定位，L61）与画布下沿的预算提示（L63），其余计数的去处见 ADR-0086。
 * 画布角另给「隐藏必留痕」（L45，第十五轮 G13）：关系类型筛选（隐藏 N 类关系）、「只看现状」（目标态 N 个模块已隐藏）两处计数，
 * 单击撤销对应开关（「代码事实已关」随事实叠加开关撤掉，三态取代，ADR-0083）；结构视角既有的只引类型 / 值使用 / 已解释三钮不变。
 * 悬停（V19，ADR-0083）：画布只读统一悬停 desk.hover（树、时序图、视图区、面板与画布自己都写它），经 targetsOf 换成本层的节点与边。
 * 节点右键：「在此设计」（F-10：以该模块为挂载点新建设计，只在当前版本、不能是层）、「据此起草分层」（1-5，ADR-0090；没分层、至少两个子模块）。画布角：子模块多于七个又没分层时「这一级还没分层 · 据此起草 ›」（L44 修订）。
 * 画什么由 Layout 的 canvasScene 算出（ADR-0013）；这里只把结果写入 Vue Flow、把交互转成操作、适应画布。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { VueFlow, useVueFlow, type Edge, type Node } from '@vue-flow/core'
import '@vue-flow/core/dist/style.css'
import { useDesk } from '@/state/inject'
import { linkTargets, pairEnds, targetsOf, type Selection } from '@/state/transition'
import { moduleName, RELATION_TYPES, ROOT_MOUNT, stratumByKey, UNSTRATIFIED_STRATUM } from '@/model'
import { budgetLine, contentBounds, layerStatusOf, restLines, type PositionedView } from '@/layout/layout'
import { canvasScene, withEdgeHover, type NodeData, type RouteEdgeData, type StructureInput } from '@/layout/canvas'
import { edgeOfRelations } from './panel/surfaceFocus'
import { useStage } from './stage/useStageDisplay'
import ModuleNode from './nodes/ModuleNode.vue'
import BoundaryNode from './nodes/BoundaryNode.vue'
import BandNode from './nodes/BandNode.vue'
import CoreNode from './nodes/CoreNode.vue'
import MoreNode from './nodes/MoreNode.vue'
import SharedNode from './nodes/SharedNode.vue'
import ActorNode from './nodes/ActorNode.vue'
import FrameNode from './nodes/FrameNode.vue'
import TierNode from './nodes/TierNode.vue'
import StepBadge from './nodes/StepBadge.vue'
import BranchPreview from './nodes/BranchPreview.vue'
import RouteEdge from './edges/RouteEdge.vue'
import DepEdge from './edges/DepEdge.vue'
import MarkEdge from './edges/MarkEdge.vue'
import { useStructurePrefs } from './display/useDisplayPrefs'
import PrinciplePill from './principle/PrinciplePill.vue'
import Legend from './display/Legend.vue'
import { depGloss, routeGloss, withGloss } from './display/gloss'

const desk = useDesk()
const stageUi = useStage()
const { setViewport, zoomIn, zoomOut, dimensions, setNodes, setEdges, viewport } = useVueFlow('arch-desk')

/** 回放的舞台叠加；不在回放为 null */
const stage = computed(() => (desk.playing.value ? desk.run.overlay.value : null))
/** V17：三态（草图里只有主张）；回放中画布仍是舞台，对照 / 事实态只多当前步的承载链（裁决 26） */
const lens = computed(() => (desk.edit.active.value ? 'claim' : desk.lens.value))
/** 交互线（主张、对照态）；回放另按舞台 */
const interaction = computed(() => lens.value !== 'fact' && !desk.playing.value)
/** ADR-0031、ADR-0032：结构视角的显示偏好（只引类型、只看交互使用、只看未解释、总是展开表面、只看值依赖），与图例、「显示 ▾」共享 */
const structurePrefs = useStructurePrefs(desk.project)

/** 事实态的画布输入（依赖束，ADR-0031 的结构视角）；其余态与回放为 null */
const structure = computed<StructureInput | null>(() => {
  if (lens.value !== 'fact' || desk.playing.value) return null
  const f = desk.facts
  const p = structurePrefs.prefs.value
  const loading = f.status.value === 'loading'
  // K15b（ADR-0037）：影响面只在面板显式查询时投影（视图状态 impactQuery，desk.facts.queried）
  const hit = loading ? null : f.queried.value
  const display = loading ? null : f.structureDisplay({ typeOnly: p.typeOnly, invokesOnly: p.invokesOnly, uncoveredOnly: p.uncoveredOnly })
  return {
    view: loading ? null : f.structure.value,
    display,
    typeOnly: p.typeOnly,
    invokesOnly: p.invokesOnly,
    uncoveredOnly: p.uncoveredOnly,
    metrics: (p.valuesOnly ? f.valueMetrics.value : f.metrics.value) ?? null,
    stability: p.stability,
    impact: hit?.impact ?? null,
    impactMode: hit?.mode ?? 'in',
    cycles: f.level.value?.cycles ?? null,
    report: f.report.value,
    // Codex 审核第 4 条：选中依赖的成员与面板反查同一个函数
    pick: !loading && desk.selection.value?.kind === 'dep' ? { deps: f.depSelection(desk.selection.value.id).deps } : null,
    note: loading ? '正在读取代码事实…' : null,
  }
})

/** 画布用的布局：DeskState 的布局 */
const positioned = computed<PositionedView | null>(() => desk.positioned.value)

/**
 * V23（ADR-0087）：承载链——主张、对照态选中一条交互时画它的承载；场景中切到对照 / 事实态时当前步是主语，只画这一步那条交互的承载证据（裁决 26）
 */
const carrier = computed(() => {
  const sel = desk.selection.value
  if (desk.playing.value) {
    const f = desk.run.frame.value
    return lens.value !== 'claim' && f ? desk.facts.stepCarrierOf(f).carrier : null
  }
  return interaction.value && sel?.kind === 'relation' ? desk.facts.carrierOf(sel.id) : null
})

/** V20–V22：对照态的线集合（出自 facts.contrast，四处同源）与弱承载细分开关；其余态为 null */
const contrast = computed(() => {
  const c = desk.facts.contrast.value
  const r = desk.facts.report.value
  if (lens.value !== 'contrast' || desk.playing.value || !c || !r) return null
  const p = structurePrefs.prefs.value
  return { result: c, report: r, weak: { module: p.weakModule, external: p.weakExternal } }
})

/** L36：分层总览的带（声明的层）的状态记号——按层模块的确认状态（Z3） */
const layerStatus = computed(() => {
  const v = positioned.value?.view
  if (v?.mode !== 'layered') return null
  // ADR-0052：单成员层按成员模块，多成员层的原则随父模块确认（Z2）
  return new Map(
    v.nodes
      // X60（线 H）：草图里合成的「未归层」带不是声明的层，没有确认状态
      .filter(n => n.role === 'layer' && !n.moduleId.endsWith(`/${UNSTRATIFIED_STRATUM}`))
      .map(n => [n.moduleId, layerStatusOf(desk.review.of(n.moduleId.startsWith('s:') ? v.parentId : n.moduleId).status)] as const),
  )
})

/** 27 U、裁决 8③（ADR-0087）：主张、对照态的影响面（facts.queried：主张按交互、对照按依赖）与对照态可选的不稳定度色条；事实态在 structure 里 */
const lensMarks = computed(() => {
  if (lens.value === 'fact' || desk.playing.value) return null
  const f = desk.facts
  const p = structurePrefs.prefs.value
  const hit = f.status.value === 'loading' ? null : f.queried.value
  return {
    impact: hit?.impact ?? null,
    impactMode: hit?.mode ?? ('in' as const),
    metrics: (p.valuesOnly ? f.valueMetrics.value : f.metrics.value) ?? null,
    stability: p.stability,
  }
})

/** K22、L26（ADR-0041；裁决 40）：向上又不是控制反转的视图边 → 那些关系（标签位写「向上」）；主张、对照态标，事实态不标 */
const upwardRelations = computed(() =>
  lens.value === 'fact' ? null : new Map(desk.facts.upward.value.filter(u => !u.inversion).map(u => [u.edge, u.relations] as const)),
)
// ── V19：统一悬停——画布的鼠标悬停也写 desk.hover；读时经 targetsOf / 边的数据换回本层的节点与画布边 ──

/** 画布自己悬停着的节点（别处写来的悬停才加 LY-15a 的 peek 描边） */
const ownNode = ref<string | null>(null)
/** 悬停在画布上的节点：模块 / 参与者节点按选中键写 */
function onNodeEnter({ node }: { node: Node<NodeData> }) {
  ownNode.value = node.id
  if (node.type === 'actor') desk.setHover({ kind: 'actor', id: node.data!.moduleId })
  else if (node.type === 'core' || node.type === 'module' || node.type === 'shared' || node.type === 'boundary')
    desk.setHover({ kind: 'module', id: node.data!.moduleId })
}

function onNodeLeave() {
  ownNode.value = null
  desk.setHover(null)
}

/** 画布边 → 它代表的可选中对象（同 onEdgeClick 的落点，不改选中）；临时线、承载段不悬停 */
function hoverTargetOfEdge(edge: Edge<RouteEdgeData>): Selection | null {
  const d = edge.data
  if (!d || d.temp === 'unmodeled' || d.temp === 'chain' || d.mark || d.dep?.carrier) return null
  if (d.contrastDep) return { kind: 'dep', id: d.contrastDep.deps[0] }
  if (d.dep?.bundle) return { kind: 'pair', id: d.dep.bundle.pair }
  const ends = d.dep ?? d.overlay ?? d.assembly
  if (ends) return { kind: 'dep', id: `${ends.fromModule}->${ends.toModule}` }
  const e = d.edge
  // 原型 1 号：带到带合成的一束——这一对带（b:）
  if (e.id.startsWith('pair:')) return { kind: 'pair', id: e.id.slice('pair:'.length) }
  const part = e.id.includes('#to:')
  if (e.kind === 'direct' || (part && e.relationIds.length === 1) || d.temp === 'carried') return { kind: 'relation', id: e.relationIds[0] }
  return { kind: 'edge', id: part ? e.id.replace(/#to:.*$/, '') : e.id }
}
/** 悬停的画布边：自己写进统一悬停时记下是哪一条，别处写来的按对象找本层对应的第一条 */
const ownEdge = ref<{ id: string; target: Selection } | null>(null)
function onEdgeEnter({ edge }: { edge: Edge<RouteEdgeData> }) {
  const target = hoverTargetOfEdge(edge)
  ownEdge.value = target ? { id: edge.id, target } : null
  desk.setHover(target)
}
function onEdgeLeave({ edge }: { edge: Edge<RouteEdgeData> }) {
  if (ownEdge.value?.id !== edge.id) return
  ownEdge.value = null
  desk.setHover(null)
}
// 换层次后旧的画布边不留（统一悬停本身由 withLevel 清空）
watch(desk.levelVersion, () => (ownEdge.value = null))
const same = (a: Selection | null, b: Selection | null) => a?.kind === b?.kind && a?.id === b?.id

/** V19：统一悬停 → 本层的一条画布边（没有则 null；模块、参与者悬停不对应边，走节点的一跳聚焦） */
function edgeOfHover(h: Selection | null): string | null {
  if (!h) return null
  if (ownEdge.value && same(ownEdge.value.target, h)) return ownEdge.value.id
  const edges = scene.value.edges
  switch (h.kind) {
    case 'relation':
      return edgeOfRelations(edges, [h.id])
    case 'dep': {
      const [from, to] = h.id.split('->')
      return (
        edges.find(e => [e.data?.dep, e.data?.overlay].some(x => x?.fromModule === from && x?.toModule === to) || e.data?.contrastDep?.deps.includes(h.id))
          ?.id ?? null
      )
    }
    case 'edge':
    case 'pair': {
      if (h.kind === 'pair' && edges.some(e => e.id === `pair:${h.id}`)) return `pair:${h.id}`
      const v = positioned.value?.view
      const want = new Set(v ? targetsOf(h, v).edges : [])
      return edges.find(e => want.has(e.id) || want.has(e.id.replace(/#to:.*$/, '')))?.id ?? null
    }
    default:
      return null
  }
}

/**
 * V19 → 画布场景的悬停输入（视图节点 ID，或回放中 `step:<帧>`）：模块、参与者取它在本层的节点；
 * 回放中悬停一条关系（时序图消息、步骤树）取本层路径上第一条落在这条关系上的帧
 */
const hoverNode = computed<string | null>(() => {
  const h = desk.hover.value
  const v = positioned.value?.view
  if (!h || !v) return null
  if (h.kind === 'module' || h.kind === 'actor') return targetsOf(h, v).nodes[0] ?? null
  const sv = desk.run.scenarioView.value
  const plan = desk.plan.value
  if (h.kind === 'relation' && sv && plan) {
    for (const f of sv.messageOf.keys()) if (plan.frames.get(f)?.relation === h.id) return `step:${f}`
  }
  return null
})

/**
 * V21⑱（审核 S1、I2）：二级图的悬停与选中在本层的联动目标——DeskState 的 linkTargets（同一份映射，端口经它进来的交互取输入输出同一份投影），
 * 画布只管画：悬停的束加黄色光晕、没画的临时画出；选中端口时所属模块保持选中样子与一跳、端口所在的束加选中光晕。
 * 画布自己悬停的边（ownEdge）、模块与参与者的悬停（走节点的一跳）不经这里；回放不用
 */
const link = computed(() => {
  const idx = desk.index.value
  const v = positioned.value?.view
  if (!idx || !v || desk.playing.value) return null
  const of = (s: Selection | null) => (s ? linkTargets(s, v, idx, desk.facts.portRelations) : null)
  const h = desk.hover.value
  const ownHover = !h || h.kind === 'module' || h.kind === 'actor' || (ownEdge.value && same(ownEdge.value.target, h))
  return { hover: ownHover ? null : of(h), select: of(desk.selection.value) }
})

/**
 * 审核 M3（ADR-0091）：上一次选中的模块（本层的视图节点 ID）——单击它的一束（b:）时以它为聚焦端，进来的线不把聚焦跳到对端；
 * 选中别的（不是模块、也不是这一对束）或换层次时清掉
 */
const lastModule = ref<string | null>(null)
watch(
  () => [desk.selection.value, desk.levelVersion.value] as const,
  ([sel], prev) => {
    if (prev && prev[1] !== desk.levelVersion.value) lastModule.value = null
    if (sel?.kind === 'module') lastModule.value = sel.id
    else if (sel?.kind === 'pair' && lastModule.value && sel.id.split('=>').includes(lastModule.value)) return
    else lastModule.value = null
  },
  { immediate: true },
)

/** 画布场景（Layout 的纯函数 canvasScene，ADR-0013）：节点与边的数据、显隐、变淡、回放态与选中突出 */
/** 画布场景的输入里与选中、悬停无关的部分（静息场景与当前场景共用） */
const sceneBase = computed(() => ({
  positioned: positioned.value,
  index: desk.index.value,
  stage: stage.value,
  scenarioView: desk.run.scenarioView.value,
  emphasis: desk.run.emphasis.value,
  participants: desk.run.stageParticipants.value,
  mode: stageUi.mode.value,
  reveal: stageUi.reveal.value,
  // X56（线 H）：草图里改动只用编辑层的晕与徽标（同一份改动清单），不再叠版本对比的标记
  diff: desk.toggles.showDiff && !desk.edit.active.value ? desk.versions.diff.value : null,
  fileHits: desk.files.hits.value?.nodes ?? null,
  // TV-8：任务视角的叠加（三态都画，回放与草图不画）
  task: desk.task && !desk.edit.active.value && !desk.playback.value ? desk.task.nodeMarks.value : null,
  branchPointId: desk.run.branchPoint.value?.id ?? null,
  // 本层的环（Y4）在对照态给；主张态没有事实叠加（裁决 34），事实态另给 structure；组装叠加归主张、对照态的「显示」（O12，27 V）
  facts: interaction.value && lens.value === 'contrast' ? desk.facts.level.value : null,
  evolution: desk.evolution.level.value,
  assembly: interaction.value ? (desk.facts.assembly.value?.overlays ?? null) : null,
  assemblyRoots: interaction.value ? (desk.facts.assembly.value?.roots ?? null) : null,
  layerStatus: layerStatus.value,
  structure: structure.value,
  upward: upwardRelations.value,
  lens: lens.value,
  contrast: contrast.value,
  depCarries: lens.value === 'claim' ? null : (desk.facts.contrast.value?.deps ?? null),
  lensMarks: lensMarks.value,
  // C8（线 H，ADR-0089）：草图的编辑层记号（改动晕、徽标、「含换带 N」）；浏览时为 null
  edit: desk.editMarks.value,
  bandInner: desk.facts.bandInner.value,
}))
const scene = computed(() =>
  canvasScene({
    ...sceneBase.value,
    selection: desk.selection.value,
    hover: hoverNode.value,
    carrier: carrier.value,
    pair: desk.selection.value?.kind === 'pair' ? desk.selection.value.id : null,
    bundleFocus: lastModule.value,
    link: link.value,
  }),
)
/**
 * 代码事实到齐（data-facts="ready"）：先算一次画布场景（它会按需取本层用到的导出清单），再看事实已读到、导出清单都已到；
 * 没有代码事实可等（设计版本、读取失败）时也算到齐。图例与菜单的计数在这之前可能还会变，E2E 等它再读
 */
const factsSettled = computed(() => {
  void scene.value
  const st = desk.facts.status.value
  return st === 'ready' ? desk.facts.settled.value : st !== 'loading'
})
/**
 * L63（审核 86 G3、Codex 第 8 条）：静息场景——同一份输入去掉选中、悬停、承载链与聚焦（事实态的束按静息过滤），预算数它实际画出的线；
 * 只随层次、三态、显示开关重算，悬停与选中不触发
 */
const restScene = computed(() => {
  if (desk.playing.value || !positioned.value) return null
  const st = structure.value
  const f = desk.facts
  const p = structurePrefs.prefs.value
  const restStructure =
    st && st.display
      ? {
          ...st,
          impact: null,
          display: f.structureDisplay({ typeOnly: p.typeOnly, invokesOnly: p.invokesOnly, uncoveredOnly: p.uncoveredOnly }, { rest: true }),
        }
      : st
  return canvasScene({ ...sceneBase.value, structure: restStructure, selection: null, hover: null, carrier: null, pair: null })
})
/** L25、V19：悬停的边——统一悬停对应的那条画布边（这条边高亮、提到最上层，两端节点加描边环） */
const hoverEdge = computed<string[]>(() => {
  const h = desk.hover.value
  if (ownEdge.value && same(ownEdge.value.target, h)) return [ownEdge.value.id]
  // V21⑱：联动目标落到的画布边（束、一跳、同一对节点之间的依赖线）；依赖的悬停仍按依赖线找
  if (scene.value.hoverEdges?.length) return scene.value.hoverEdges
  const one = edgeOfHover(h)
  return one ? [one] : []
})
const hovered = computed(() => withEdgeHover(scene.value.nodes, scene.value.edges, hoverEdge.value))
/**
 * I8 flashBand（ADR-0093 描述「在图上 ›」，第二十七轮跨线许可 2）：工作区的一次性信号 `flash = { band, seq }`，序号变了、这条带在本层画着时闪一下（约 1.2 秒）；
 * 不改选中、不进 URL。带还没画出来（刚下钻、布局未到）时等它出现再闪，同一个序号只闪一次
 */
const flashing = ref<string | null>(null)
let flashedSeq = 0
let flashTimer: ReturnType<typeof setTimeout> | null = null
watch(
  () => [desk.workspace.state.value.flash, positioned.value] as const,
  ([f, pv]) => {
    if (!f || f.seq === flashedSeq || !pv?.nodes.has(f.band)) return
    flashedSeq = f.seq
    flashing.value = f.band
    if (flashTimer) clearTimeout(flashTimer)
    flashTimer = setTimeout(() => (flashing.value = null), 1200)
  },
  { immediate: true },
)
onBeforeUnmount(() => flashTimer && clearTimeout(flashTimer))

/** LY-15a：视图区、树等别处悬停一个模块时，它在本层的节点加强调色虚线描边（peek），不移动视口；I8：闪的那条带加 band-flash */
const nodes = computed<Node<NodeData>[]>(() => {
  const p = hoverNode.value
  const f = flashing.value
  const base = !f ? hovered.value.nodes : hovered.value.nodes.map(n => (n.id === f ? { ...n, class: `${n.class ?? ''} band-flash`.trim() } : n))
  if (!p || p === ownNode.value || p.startsWith('step:')) return base
  return base.map(n => (n.id === p ? { ...n, class: `${n.class ?? ''} peek`.trim() } : n))
})
/**
 * L50：悬停说明末尾附上这个记号的图例释义（文字与图例行同一份词表，display/gloss）；在这里附、不在边组件里附——
 * 边组件被图例的示意线引用，反过来引用图例会成环。按边对象缓存，悬停时只重算变了的那几条。
 */
const glossed = new WeakMap<Edge<RouteEdgeData>, Edge<RouteEdgeData>>()
function withLegendGloss(e: Edge<RouteEdgeData>): Edge<RouteEdgeData> {
  const hit = glossed.get(e)
  if (hit) return hit
  const d = e.data
  const out = !d
    ? e
    : { ...e, data: d.dep ? { ...d, dep: { ...d.dep, title: withGloss(d.dep.title, depGloss(d.dep)) } } : { ...d, title: withGloss(d.title, routeGloss(d)) } }
  glossed.set(e, out)
  return out
}
const edges = computed<Edge<RouteEdgeData>[]>(() => hovered.value.edges.map(withLegendGloss))

// 节点与边直接写入 Vue Flow 的 store，不走 :nodes / :edges 属性：
// 属性同步在「上一层次有选中、切到分层总览」时会被跳过（store 停留在旧节点），这里绕开它
watch(nodes, n => setNodes(n), { immediate: true })
watch(edges, e => setEdges(e), { immediate: true })

// Vue Flow 内部错误默认静默，统一打到控制台便于排查
function onFlowError(err: unknown) {
  console.warn('[vue-flow]', err)
}

// ── 交互 ──
function onNodeClick({ node }: { node: Node<NodeData> }) {
  if (node.type === 'step' || node.type === 'preview') return
  if (node.type === 'frame' || node.type === 'tier') desk.select(null)
  else if (node.type === 'actor') desk.select({ kind: 'actor', id: node.data!.moduleId })
  // O6、O8：单击 +N 临时展开（再单击「收起」），不改层次、不改选中；普通层次的占位 ID 是 more:<父模块>
  else if (node.type === 'more') {
    const band = node.id.slice('more:'.length)
    const req = { id: band, from: positioned.value }
    revealBand.value = req
    desk.toggleBand(band)
    // 审核 S4②：布局没变（缓存命中同一份、或展开被拦）时请求不留到以后某次重排才意外平移——一会儿还没等到新布局就作废
    setTimeout(() => revealBand.value === req && (revealBand.value = null), 3000)
  }
  // ADR-0052：多成员层的带是层，不是模块——选中层（V2）
  else if (node.data!.moduleId.startsWith('s:')) desk.select({ kind: 'stratum', id: node.data!.moduleId.slice(2) })
  else desk.select({ kind: 'module', id: node.data!.moduleId })
}

/** 草图里双击 = 进入下一层（只看：根草图里的层按层看，其余切到挂在它身上的那张；会话里没有时按基线推出，不写文件） */
function sketchDrill(id: string) {
  const e = desk.edit
  const idx = desk.index.value
  if (e.mount.value === ROOT_MOUNT && idx?.childrenOf.get(idx.rootId)?.includes(id)) return void e.viewLayer(id)
  const r = e.openChild(id)
  if (!r.ok) e.notice.value = r.reason
}

function onNodeDoubleClick({ node }: { node: Node<NodeData> }) {
  if (node.type === 'actor' || node.type === 'frame' || node.type === 'tier' || node.type === 'step' || node.type === 'preview') return
  if (node.data?.moduleId.startsWith('s:')) return
  // X56：草图里下钻 = 进入下一层（挂在它身上的草图；根草图里的层按层看），不走浏览的层次导航
  if (desk.edit.active.value) {
    if (node.type !== 'boundary' && node.type !== 'more') sketchDrill(node.data!.moduleId)
    return
  }
  if (node.type === 'boundary') desk.revealModule(node.data!.moduleId)
  // O5：带内的 +N 双击下钻到这一层；O8：普通层次的 +N 双击无动作
  else if (node.type === 'more') {
    if (!node.data!.graphFold) desk.drillInto(node.id.slice('more:'.length))
  } else desk.drillInto(node.data!.moduleId)
}

function onEdgeClick({ edge }: { edge: Edge<RouteEdgeData> }) {
  if (edge.data!.temp === 'unmodeled' || edge.data!.temp === 'chain') return
  // 原型 12 号⑤：框外芯片的差异聚合——停在这一处（b:）
  const mk = edge.data!.mark
  if (mk) {
    if (mk.kind === 'chip' && mk.place) desk.select({ kind: 'pair', id: mk.place })
    // 审核 I4：「到上级 · N 条」选中第一条到上级的依赖（面板写反查）
    else if (mk.kind === 'up' && mk.deps[0]) desk.select({ kind: 'dep', id: mk.deps[0] })
    return
  }
  // V22：对照态的依赖差异线——选中它的第一条模块依赖（d:，反查撑着的交互）
  const cd = edge.data!.contrastDep
  if (cd) return desk.select({ kind: 'dep', id: cd.deps[0] })
  // L22 反向：事实 / 对照态里临时画出的承载交互——选中它（三态都有效，V12；不切态）
  if (edge.data!.temp === 'carried' && !edge.data!.dep) return desk.select({ kind: 'relation', id: edge.data!.edge.relationIds[0] })
  // L22：承载段不改选中（选中仍是那条交互）
  if (edge.data!.dep?.carrier) return
  // L15：结构边落到这对节点的代码依赖（K10 的 sel=d:），同一对节点的各种类同一个键
  const d = edge.data!.dep
  // ADR-0091（审核 F3）：事实态收成的一束——选中这一束（b:），它散开
  if (d?.bundle) return desk.select({ kind: 'pair', id: d.bundle.pair })
  if (d) return desk.select({ kind: 'dep', id: `${d.fromModule}->${d.toModule}` })
  const o = edge.data!.overlay
  if (o) return desk.select({ kind: 'dep', id: `${o.fromModule}->${o.toModule}` })
  // O12：组装叠加线同样落到这对节点的代码依赖（K10）
  const a = edge.data!.assembly
  if (a) return desk.select({ kind: 'dep', id: `${a.fromModule}->${a.toModule}` })
  const e = edge.data!.edge
  // 原型 1 号：带到带合成的一束——选中这一对带（b:，束面板按种类、按条展开）
  if (e.id.startsWith('pair:')) return desk.select({ kind: 'pair', id: e.id.slice('pair:'.length) })
  // D7：散开到元素的一段——一条关系即选中它，几条即选中原视图边
  const part = e.id.includes('#to:')
  if (e.kind === 'direct' || (part && e.relationIds.length === 1)) desk.select({ kind: 'relation', id: e.relationIds[0] })
  else desk.select({ kind: 'edge', id: part ? e.id.replace(/#to:.*$/, '') : e.id })
}

// ── 视角：切换层次后自动适应画布 ──
// 视野：内容边界直接取自布局结果（不依赖 Vue Flow 对节点尺寸的测量，首帧即可用）；
// 只需等画布容器有尺寸，切换层次后自动适应
const pendingFit = ref(true)

// WS-3 首次适应：打开项目后，布局（含代码事实到达后的并集重排，L15）与画布容器尺寸（侧栏、视图区的开合与宽度）
// 都定下来之前画布不可见；连续两帧不变才适应一次再显示，之后的变化照常重新适应。
// 兜底：迟迟定不下来（代码事实读得很慢）时到点照常显示，之后按原来的触发重新适应。
const revealed = ref(false)
const REVEAL_DEADLINE = 4000
let revealProbe = 0
let revealDeadline: ReturnType<typeof setTimeout> | undefined
let layoutSeen: PositionedView | null = null
let lastKey = ''
let stableFrames = 0
function reveal() {
  if (revealed.value) return
  revealed.value = true
  cancelAnimationFrame(revealProbe)
  clearTimeout(revealDeadline)
  if (fitNow()) pendingFit.value = false
  else tryPendingFit()
}
function probeReveal() {
  const flow = host.value?.querySelector<HTMLElement>('.vue-flow')
  const pv = positioned.value
  const ready = !!flow && !!pv && !desk.layoutPending.value && desk.facts.status.value !== 'loading'
  const w = flow?.offsetWidth ?? 0
  const h = flow?.offsetHeight ?? 0
  // Vue Flow 的 dimensions 由它自己的 ResizeObserver 更新，晚一拍；与实测尺寸一致才算定下来
  const synced = Math.abs(dimensions.value.width - w) < 1 && Math.abs(dimensions.value.height - h) < 1
  const key = ready && synced && w > 0 && h > 0 ? `${w}x${h}` : ''
  stableFrames = key && key === lastKey && pv === layoutSeen ? stableFrames + 1 : 0
  lastKey = key
  layoutSeen = pv
  if (stableFrames >= 2) reveal()
  else revealProbe = requestAnimationFrame(probeReveal)
}
onMounted(() => {
  revealDeadline = setTimeout(reveal, REVEAL_DEADLINE)
  revealProbe = requestAnimationFrame(probeReveal)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(revealProbe)
  clearTimeout(revealDeadline)
})

// O7：分层总览的带按画布宽度铺开——容器宽度交给协调者，换算成带内列数（只在列数变化时重新布局）
const host = ref<HTMLElement | null>(null)
let resize: ResizeObserver | null = null
onMounted(() => {
  if (!host.value) return
  desk.setCanvasWidth(host.value.clientWidth, host.value.clientHeight)
  if (typeof ResizeObserver !== 'undefined') {
    resize = new ResizeObserver(entries => desk.setCanvasWidth(entries[0].contentRect.width, entries[0].contentRect.height))
    resize.observe(host.value)
  }
})
onBeforeUnmount(() => resize?.disconnect())
watch(desk.levelVersion, () => (pendingFit.value = true))
// L15 并集布局：代码事实读到后结构边进布局、重排一次，重排后的布局再适应一次
watch(desk.facts.status, (now, was) => {
  if (was === 'loading' && now !== 'loading') pendingFit.value = true
})
/** V5：回放隐藏了静态内容时只按可见节点适应画布；否则为 null（取全部内容） */
const visibleIds = computed(() => scene.value.visibleIds)
// 进出回放、切换显示方式后重新适应；切三态不适应——节点不动、缩放与视口焦点不变（V12，验收 A2）
watch(
  () => [desk.playing.value, stageUi.mode.value] as const,
  async () => {
    pendingFit.value = true
    await nextTick()
    tryPendingFit()
  },
)
/**
 * O6 修订（第二十七轮，验收 75 第四节第 2 条）：展开或收起「+N」后，那条带（连同它的块与「收起」）要在视口里——新布局到了以后，
 * 不在可见范围（扣掉安全区）里就平移到刚好放下，不改缩放；放不下时对齐左上
 */
const revealBand = shallowRef<{ id: string; from: PositionedView | null } | null>(null)
watch(positioned, pv => {
  const req = revealBand.value
  // 等新布局（展开后重排的那一份）到了再看，不按点下去时的旧布局
  if (!req || !pv || pv === req.from) return
  const id = req.id
  const band = pv.nodes.get(id)
  if (!band) return
  revealBand.value = null
  const boxes = [band, ...[...pv.nodes].filter(([k]) => k === `more:${id}`).map(([, b]) => b)]
  const b = {
    x: Math.min(...boxes.map(x => x.x)),
    y: Math.min(...boxes.map(x => x.y)),
    r: Math.max(...boxes.map(x => x.x + x.w)),
    d: Math.max(...boxes.map(x => x.y + x.h)),
  }
  void nextTick(() => {
    const { width, height } = dimensions.value
    if (width <= 0 || height <= 0) return
    const { top, bottom } = safeInsets(height)
    const { x: vx, y: vy, zoom } = viewport.value
    const pad = 24
    // 屏幕坐标：sx = x * zoom + vx
    const shift = (lo: number, hi: number, min: number, max: number) => (hi - lo > max - min ? min - lo : lo < min ? min - lo : hi > max ? max - hi : 0)
    const dx = shift(b.x * zoom + vx, b.r * zoom + vx, pad, width - pad)
    const dy = shift(b.y * zoom + vy, b.d * zoom + vy, top, height - bottom)
    if (dx || dy) void setViewport({ x: vx + dx, y: vy + dy, zoom })
  })
})

function fitNow(only?: ReadonlySet<string>): boolean {
  const pv = positioned.value
  const { height } = dimensions.value
  const width = dimensions.value.width
  if (!pv || width <= 0 || height === 0) return false
  const b = contentBounds(pv, only ?? visibleIds.value ?? undefined)
  if (!b) return false
  // 第二十六轮「密度」（线 A）：缩放上限 1——小层次不放大成巨块、居中即可；内容放在「安全区」里（验收 round1）
  const { top, bottom } = safeInsets(height)
  const pad = 24
  const zoom = Math.min(1, (width - 2 * pad) / b.w, (height - top - bottom) / b.h)
  void setViewport({ x: (width - b.w * zoom) / 2 - b.x * zoom, y: top + (height - top - bottom - b.h * zoom) / 2 - b.y * zoom, zoom })
  return true
}

/** 画布四角浮层（视口层，不随画布缩放，W3）：上方状态胶囊一行、对照页头、右上角图例按钮（展开的卡不算，人自己展开的）与三类提示；左下预算与状态行、右下缩放 */
const OVERLAYS = '.canvas-title > *, .top-right .head-btn, .top-right .corner, .bottom-left > *, .zoom, .contrast-bar, .play-hint'

/**
 * 适应的安全区（线 A，验收 round1）：量画布上此刻显示的浮层，上半边的浮层下沿以上、下半边的浮层上沿以下都算不可用，
 * 内容不落进去；四周至少留 24 px（原型）。放不下时宁可缩小（仍不超过 1 倍）。
 */
function safeInsets(height: number): { top: number; bottom: number } {
  const el = host.value
  let top = 24
  let bottom = 24
  if (!el) return { top, bottom }
  const H = el.getBoundingClientRect()
  for (const o of (el.parentElement ?? el).querySelectorAll<HTMLElement>(OVERLAYS)) {
    const r = o.getBoundingClientRect()
    if (!r.width || !r.height || r.height > height / 2) continue
    const mid = (r.top + r.bottom) / 2 - H.top
    if (mid < height / 2) top = Math.max(top, r.bottom - H.top + 12)
    else bottom = Math.max(bottom, H.bottom - r.top + 12)
  }
  return { top, bottom }
}

/**
 * 待适应时先等定下来再适应（第二十二轮 T3.5）：布局不在计算中、代码事实不在读取中、布局与画布尺寸连续两帧不变——
 * 下钻、改地址、侧栏或视图区开合后，布局（含代码事实到达后的并集重排）与容器宽度会接连变化，适应过早会落在半途的几何上（画布缩在一角）。
 * 迟迟定不下来时到点照常适应（与首次显示同一兜底）。
 */
let fitProbe = 0
function tryPendingFit(attempt = 0) {
  if (!pendingFit.value || !revealed.value) return
  cancelAnimationFrame(fitProbe)
  let last = ''
  let seen: PositionedView | null = null
  let stable = 0
  const started = Date.now()
  const probe = () => {
    if (!pendingFit.value) return
    const pv = positioned.value
    const busy = desk.layoutPending.value || desk.facts.status.value === 'loading'
    const key = `${dimensions.value.width}x${dimensions.value.height}`
    stable = !busy && pv && key === last && pv === seen ? stable + 1 : 0
    last = key
    seen = pv
    if (stable >= 2 || Date.now() - started > REVEAL_DEADLINE) {
      if (fitNow()) pendingFit.value = false
      else if (attempt < 40) setTimeout(() => tryPendingFit(attempt + 1), 50)
      return
    }
    fitProbe = requestAnimationFrame(probe)
  }
  fitProbe = requestAnimationFrame(probe)
}
onBeforeUnmount(() => cancelAnimationFrame(fitProbe))
watch(
  () => positioned.value,
  async () => {
    await nextTick()
    if (pendingFit.value) tryPendingFit()
  },
  { immediate: true },
)

// 画布容器尺寸变化（进入 / 退出回放、切换分屏方向、拖动分隔条或折叠两侧栏）后重新适应
let resizeTimer: ReturnType<typeof setTimeout> | undefined
watch(
  () => [dimensions.value.width, dimensions.value.height] as const,
  ([w, h], [pw, ph]) => {
    if (!revealed.value || !pw || !ph || (Math.abs(w - pw) < 24 && Math.abs(h - ph) < 24)) return
    clearTimeout(resizeTimer)
    resizeTimer = setTimeout(fitNow, 120)
  },
)

/** O8：本层没有核心模块、普通模块超过七个时不折叠，只在画布角提示（结构 / 交互视角同一套节点，V12） */
const foldHint = computed(() => (!desk.playing.value ? (desk.positioned.value?.view.foldHint ?? 0) : 0))
/** L29、K21③：按依赖分层的提示——本层没有依赖（拆分信号）、大环照样分层；回放不给 */
const tierHints = computed(() => desk.facts.tierHints.value)
/**
 * IA-8（ADR-0095，W1）：线的预算——超出时画布左下「这一层关系较多 · 关系总览 ›」，有折叠中的线另起一行「另有 N 条折叠中 ›」；没超出不出。
 * 常显关系束数画布静息场景实际画出的线（L63）；回放不给；草图里照样有（1-1，线 H）
 */
const lineBudget = computed(() => {
  const rest = restScene.value
  const v = positioned.value?.view
  if (!rest || !v) return null
  const actors = new Set(v.nodes.filter(n => n.role === 'actor').map(n => n.id))
  return budgetLine({ ...restLines(rest.edges, actors), folded: folded.value?.total ?? 0 })
})
/** IA-18：「关系总览 ›」只负责打开（预览位由视图区实现，W6） */
const openOverview = () => desk.workspace.showView('matrix')

// ── IA-7①（ADR-0095，W1）：「+N 条折叠中 ›」——两端都在当前视图里、因折叠没画出的线；点开展开相关的层（不是关系总览的入口）；为 0 时不出 ──
const folded = computed(() => (desk.playing.value || !desk.facts.folded.value?.total ? null : desk.facts.folded.value))
function expandFolded() {
  const bands = (folded.value?.bands ?? []).filter(b => !desk.expandedBands.value.includes(b))
  for (const b of bands) desk.toggleBand(b)
  // 展开后重排：等新布局定下来再适应一次（同下钻）
  if (bands.length) {
    pendingFit.value = true
    void nextTick(() => tryPendingFit())
  }
}
/** L36：算出的依赖深度的状态记号（一组同一状态，写一次） */
/** L28、ST-1（ADR-0052）：子模块多于七个又没声明分层时画布角一行；回放与草图编辑态不给 */
const undeclared = computed(() => {
  // 审核 S12：判定在模型层 needsDraft（经 facts 取，不在这里写死 7）；草图里不出
  if (desk.positioned.value?.view.mode !== 'graph' || desk.edit.active.value) return 0
  return desk.facts.draftNeeded.value
})
/** L15、U16：结构视角的画布角——收起的只引类型依赖边条数、没有代码事实时的说明 */
const structureCorner = computed(() => scene.value.structure ?? null)
const isEmpty = computed(() => desk.positioned.value !== null && desk.positioned.value.view.nodes.length === 0)
/**
 * W2（ADR-0096 决策 9，CV-9、CV-10）：代码 ▾ 关时的两处补救——右上一行静息差异提示（点了打开对照并停在第 1 处），
 * 描述为空时画布中间一句引导（点了切到只看依赖，不自动切换）；两者互斥（W4-4），都在视口层（W3）。
 */
const quietDiff = computed(() => desk.code.quietDiff.value)
const emptyClaim = computed(() => !isEmpty.value && desk.code.emptyClaim.value)
const openQuietDiff = () => quietDiff.value && desk.code.open('contrast', quietDiff.value.first)

// ── L45：隐藏画布内容的开关在画布角留痕计数、单击撤销（第十五轮 G13）；回放与草图编辑态不受这些开关影响（L9），不留痕 ──
const traceable = computed(() => !desk.playing.value && !desk.edit.active.value)
/** 关系类型筛选隐藏的类数（L8：只适用于交互视角） */
const hiddenRelationTypes = computed(() => (interaction.value && traceable.value ? RELATION_TYPES.length - desk.toggles.relationTypes.length : 0))
/** 「只看现状」隐藏的目标态模块及其后代数（L7，交互与结构视角）——计算经视图状态层取（desk.facts，U10；呈现层不直接调模型层的计算） */
const hiddenTargets = computed(() => {
  if (!desk.index.value || !desk.toggles.currentOnly || !traceable.value) return 0
  return desk.facts.hiddenByCurrentOnly.value ?? 0
})

/**
 * IA-7②（ADR-0095）：右上一条合并的筛选痕迹——隐藏的关系类别、收起的值使用、收起的已解释、隐藏的目标态（含显示菜单的三个聚焦筛选），
 * 「恢复」一次撤掉全部（单类的恢复在图例的淡色行，IA-11）；SP5 事实不可隐藏、折叠必有计数
 */
const filterTrace = computed(() => {
  const sc = structureCorner.value
  return [
    hiddenRelationTypes.value ? `隐藏 ${hiddenRelationTypes.value} 类关系` : '',
    sc?.valueHidden ? `收起值使用 ${sc.valueHidden} 条` : '',
    sc?.coveredHidden ? `收起已解释 ${sc.coveredHidden} 条` : '',
    hiddenTargets.value ? `隐藏目标态 ${hiddenTargets.value} 个模块` : '',
  ].filter(Boolean)
})
function restoreFilters() {
  desk.setToggles({ relationTypes: [...RELATION_TYPES], currentOnly: false })
  structurePrefs.setInvokesOnly(false)
  structurePrefs.setUncoveredOnly(false)
}

// ── IA-5、IA-6（ADR-0095，W3）：左下状态行——选中对象、影响面的色块即图例、Esc 清除；不随缩放 ──
const endName = (id: string) => {
  const idx = desk.index.value
  const m = id.startsWith('boundary:') ? id.slice('boundary:'.length) : id
  return idx ? (idx.actors.get(m)?.name ?? (idx.modules.has(m) ? moduleName(idx, m) : m.replace(/^s:/, ''))) : m
}
const statusLine = computed(() => {
  const idx = desk.index.value
  const sel = desk.selection.value
  if (!idx || !sel || desk.playing.value) return null
  const pairName = (a: string, b: string) => `${endName(a)} → ${endName(b)}`
  let name: string
  switch (sel.kind) {
    case 'relation': {
      const r = idx.relations.get(sel.id)
      name = r ? pairName(r.from, r.to) : sel.id
      break
    }
    case 'edge': {
      const e = positioned.value?.view.edges.find(x => x.id === sel.id)
      name = e ? pairName(e.from, e.to) : sel.id
      break
    }
    case 'pair':
    case 'dep': {
      const ends = sel.kind === 'pair' ? pairEnds(sel.id) : sel.id.split('->')
      name = ends && ends.length === 2 ? pairName(ends[0], ends[1]) : sel.id
      break
    }
    case 'stratum':
      name = stratumByKey(idx, sel.id)?.name ?? sel.id
      break
    case 'module':
    case 'actor':
      name = endName(sel.id)
      break
    // 第二十九轮：原则类主语写人话名（目标 / 原则 / 结论；设计写履历事件的标题）
    case 'goal':
    case 'principle':
    case 'conclusion':
      name = desk.principles.nameOf(sel.id)
      break
    case 'design':
      name = desk.principles.eventOf(sel.id)?.title.split('：')[0] ?? sel.id
      break
    default:
      name = sel.id.split('/').pop() ?? sel.id
  }
  // 影响面（K15b 显式查询时才有）：画布上描边的节点按方向计数——牵动（传入）橙、依赖（传出）青
  let pull = 0
  let push = 0
  if (sel.kind === 'module')
    for (const n of scene.value.nodes) {
      const d = n.data?.impact?.direction
      if (d === 'in' || d === 'both') pull++
      if (d === 'out' || d === 'both') push++
    }
  return { name, pull, push }
})
</script>

<template>
  <div
    ref="host"
    class="canvas"
    :class="{ unrevealed: !revealed }"
    :data-facts="factsSettled ? 'ready' : 'loading'"
    :data-sketch="desk.edit.active.value && positioned ? 'readonly' : undefined"
  >
    <VueFlow
      id="arch-desk"
      :min-zoom="0.1"
      :max-zoom="2.5"
      :zoom-on-double-click="false"
      :nodes-draggable="false"
      :nodes-connectable="false"
      :elements-selectable="false"
      :only-render-visible-elements="false"
      @node-click="onNodeClick"
      @node-double-click="onNodeDoubleClick"
      @edge-click="onEdgeClick"
      @pane-click="desk.select(null)"
      @node-mouse-enter="onNodeEnter"
      @node-mouse-leave="onNodeLeave"
      @edge-mouse-enter="onEdgeEnter"
      @edge-mouse-leave="onEdgeLeave"
      @error="onFlowError"
    >
      <template #node-module="p"><ModuleNode :data="p.data" /></template>
      <template #node-boundary="p"><BoundaryNode :data="p.data" /></template>
      <template #node-band="p"><BandNode :data="p.data" /></template>
      <template #node-core="p"><CoreNode :data="p.data" /></template>
      <template #node-more="p"><MoreNode :data="p.data" /></template>
      <template #node-shared="p"><SharedNode :data="p.data" /></template>
      <template #node-actor="p"><ActorNode :data="p.data" /></template>
      <template #node-frame="p"><FrameNode :data="p.data" /></template>
      <template #node-tier="p"><TierNode :data="p.data" /></template>
      <template #node-step="p"><StepBadge :data="p.data" /></template>
      <template #node-preview="p"><BranchPreview :data="p.data" /></template>
      <template #edge-route="p"><RouteEdge :id="p.id" :data="p.data" /></template>
      <template #edge-dep="p"><DepEdge :id="p.id" :data="p.data" /></template>
      <template #edge-mark="p"><MarkEdge :id="p.id" :data="p.data" /></template>
    </VueFlow>
    <div v-if="isEmpty" class="empty">这个模块没有子模块</div>
    <div v-else-if="emptyClaim" class="empty empty-claim" data-testid="empty-claim">
      <span
        >这一层还没有描述关系 ·
        <button class="link" data-testid="empty-claim-go" title="切到「代码 ▾ 只看依赖」，看代码里这一层的依赖（不自动切换）" @click="desk.code.open('fact')">
          先看代码依赖 ›
        </button></span
      >
    </div>
    <!-- L52（第二十三轮 R8）：布局失败或等得久时不留旧层——写明状态，失败给「重试」 -->
    <div v-if="desk.layoutFailure.value" class="layout-state failed" role="alert" data-testid="layout-failed">
      <span>这一层没排出来：{{ desk.layoutFailure.value }}</span>
      <button class="retry" data-testid="layout-retry" @click="desk.retryLayout()">重试</button>
    </div>
    <div v-else-if="desk.layoutSlow.value" class="layout-state" role="status" data-testid="layout-slow">正在排布…</div>
    <!-- L48：画布右上角一列——图例在顶端，留痕与提示排在它下面，图例再长也不盖住它们；视图区收起时让出顶上的「视图 ›」胶囊（LY-12，--views-pill-h） -->
    <div class="top-right">
      <!-- IA-87、IA-88（第二十九轮）：原则透镜 / 对比 / 覆盖——视口提示位一行 -->
      <PrinciplePill />
      <Legend />
      <!-- IA-7（ADR-0095）：右上只有三类提示——「+N 条折叠中 ›」、一条筛选痕迹、条件出现的说明 -->
      <div v-if="folded || quietDiff || filterTrace.length || foldHint || structureCorner?.note || tierHints.length || undeclared" class="corner">
        <button
          v-if="folded"
          class="hint-pill folded-pill"
          data-testid="folded-pill"
          :data-count="folded.total"
          title="两端都在这张图里、因折叠没画出的线；单击展开相关的层（IA-7①）"
          @click="expandFolded"
        >
          +{{ folded.total }} 条折叠中 ›
        </button>
        <!-- CV-9（W2）：本层与代码有差异时的静息提示；N 与对照画布条同源（levelContrast.counts.places） -->
        <button
          v-if="quietDiff"
          class="hint-pill folded-pill quiet-diff"
          data-testid="quiet-diff"
          :data-count="quietDiff.places"
          title="代码 ▾ 是关：画布只画描述。单击打开对照，停在第 1 处"
          @click="openQuietDiff"
        >
          本层与代码有 {{ quietDiff.places }} 处差异 · <span class="go">对照 ›</span>
        </button>
        <span v-if="filterTrace.length" class="hint-pill filter-trace" data-testid="filter-trace" :data-parts="filterTrace.join(' · ')">
          已筛选：{{ filterTrace.join(' · ') }} ·
          <button class="link" data-testid="filter-restore" title="撤掉全部筛选；单独恢复某一类在图例的淡色行" @click="restoreFilters">恢复</button>
        </span>
        <!-- IA-7③：条件出现的说明——写操作建议改为说明文字，执行交给智能体 -->
        <div v-if="undeclared" class="fold-hint" data-testid="undeclared-strata" :data-count="undeclared">这一级还没分层（子模块多于七个）</div>
        <div v-if="foldHint" class="fold-hint" data-testid="fold-hint">{{ foldHint }} 个模块，没有标出核心</div>
        <div v-for="h in tierHints" :key="h" class="fold-hint" data-testid="tier-hint">{{ h }}</div>
        <div v-if="structureCorner?.note" class="structure-note" data-testid="structure-note">{{ structureCorner.note }}</div>
      </div>
    </div>
    <!-- IA-5、IA-6、IA-8（ADR-0095，W3）：左下——预算提示（超出时）与状态行（选中时），不随缩放 -->
    <div v-if="lineBudget?.over || statusLine" class="bottom-left">
      <div
        v-if="lineBudget?.over"
        class="line-budget"
        data-testid="line-budget"
        :data-shown="lineBudget.shown"
        :data-folded="lineBudget.folded"
        :title="`静息常显的关系束 ${lineBudget.shown} 条（含参与者 ${lineBudget.actors} 条），超出预算 ${lineBudget.budget}；只提示，不收线`"
      >
        <span>这一层关系较多 · <button class="link" data-testid="budget-overview" @click="openOverview">关系总览 ›</button></span>
        <button v-if="lineBudget.folded" class="link" data-testid="budget-folded" @click="expandFolded">另有 {{ lineBudget.folded }} 条折叠中 ›</button>
      </div>
      <div v-if="statusLine" class="status-line" data-testid="status-line">
        <b>{{ statusLine.name }}</b>
        <template v-if="statusLine.pull || statusLine.push">
          ·
          <span v-if="statusLine.pull" class="sq pull" />
          <template v-if="statusLine.pull">牵动 {{ statusLine.pull }}</template>
          <span v-if="statusLine.push" class="sq push" />
          <template v-if="statusLine.push">依赖 {{ statusLine.push }}</template>
        </template>
        · <kbd>Esc</kbd> 清除
      </div>
    </div>
    <div v-if="stage?.hiddenCurrent" class="play-hint">
      当前步骤在本层不可见（两端都在本层之外）：
      <button class="link" @click="desk.goTo(desk.run.frameLevel.value!)">到能看到它的层次</button>
    </div>

    <!-- CD-1：缩放胶囊（浏览在右下，原型 H1；回放时左下空着，回到左下给回放胶囊让出居中位，CD-7）；手势说明在悬停 -->
    <div class="zoom" :class="{ 'at-left': desk.playing.value }">
      <div class="zoom-pill desk-pill" title="空格 + 拖动 = 平移，Ctrl + 滚轮 = 缩放">
        <button title="放大" aria-label="放大" @click="zoomIn()">＋</button>
        <button title="缩小" aria-label="缩小" @click="zoomOut()">－</button>
        <button title="适应画布" @click="fitNow()">适应</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.canvas {
  position: absolute;
  inset: 0;
}
/* WS-3：首次适应之前不显示，不让一个错误的缩放先露面（Vue Flow 给量过尺寸的节点内联 visibility: visible，所以用透明度）；布局的状态（L52）不受此限 */
.canvas.unrevealed > :not(.layout-state) {
  opacity: 0;
  pointer-events: none;
}

.empty {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  color: var(--text-3);
  pointer-events: none;
}

.empty-claim {
  /* CV-10：放在画布下方三分之一处，不压住这一层的模块（W3：说明在视口层） */
  place-content: end center;
  padding-bottom: 22vh;
  color: var(--text-2);
  font-size: 13px;
}

.empty-claim > span {
  padding: 6px 14px;
  background: var(--card-bg);
  border: 1px solid var(--card-border);
  border-radius: var(--pill-radius);
  box-shadow: var(--card-shadow);
}

.empty-claim .link {
  pointer-events: auto;
  font-size: inherit;
}

.quiet-diff .go {
  color: var(--accent);
}

.layout-state {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--text-3);
  font-size: 13px;
}

.layout-state.failed {
  color: var(--text-2);
}

.layout-state .retry {
  padding: 4px 14px;
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  background: var(--surface);
  color: var(--text);
  font-size: 12.5px;
}

.play-hint {
  position: absolute;
  top: 10px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 6;
  padding: 4px 12px;
  font-size: 12.5px;
  color: var(--warning);
  background: var(--warning-soft);
  border-radius: 14px;
}

/* 左沿也定下来（12px）：这一列的宽度就是画布可见宽度，图例卡不会伸出画布、盖到导航上（CD-1，与 X1 集成） */
.top-right {
  position: absolute;
  top: calc(10px + var(--views-pill-h, 0px));
  bottom: 52px;
  left: 12px;
  right: 12px;
  z-index: 5;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  pointer-events: none;
}

.corner {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  pointer-events: none;
}

.structure-note {
  padding: 3px 10px;
  font-size: 12px;
  color: var(--text-2);
  background: var(--card-bg);
  border: 1px solid var(--card-border);
  border-radius: var(--pill-radius);
  box-shadow: var(--card-shadow);
}

.fold-hint {
  padding: 3px 10px;
  font-size: 12px;
  color: var(--text-2);
  background: var(--surface);
  border: 1px dashed var(--border-strong);
  border-radius: var(--pill-radius);
  pointer-events: none;
}

/* IA-7（ADR-0095）：右上提示位的胶囊——「+N 条折叠中 ›」（可点）与筛选痕迹（内有「恢复」） */
.hint-pill {
  padding: 3px 10px;
  font-size: 12px;
  color: var(--text-2);
  background: var(--card-bg);
  border: 1px solid var(--card-border);
  border-radius: var(--pill-radius);
  box-shadow: var(--card-shadow);
  white-space: nowrap;
  pointer-events: auto;
}

.folded-pill {
  cursor: pointer;
}

.folded-pill:hover {
  border-color: var(--accent);
  color: var(--text);
}

.hint-pill .link,
.bottom-left .link {
  font-size: inherit;
}

/* IA-5、IA-6、IA-8（W3）：左下一列——预算提示在上、状态行在下；视口层，不随缩放 */
.bottom-left {
  position: absolute;
  left: 12px;
  bottom: 12px;
  z-index: 5;
  max-width: calc(100% - 180px);
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  pointer-events: none;
}

.line-budget {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 4px 12px;
  font-size: 12px;
  color: var(--warning);
  background: var(--warning-soft);
  border: 1px solid #f0d9a8;
  border-radius: 14px;
  pointer-events: auto;
}

.status-line {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  font-size: 12px;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.status-line b {
  color: var(--text);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
}

.status-line .sq {
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: 2px;
  box-sizing: border-box;
}

.status-line .sq.pull {
  border: 2px solid var(--impact-in);
}

.status-line .sq.push {
  border: 2px solid var(--impact-out);
}

.status-line kbd {
  padding: 0 4px;
  font:
    11px ui-monospace,
    'SF Mono',
    Menlo,
    monospace;
  color: var(--text-2);
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 4px;
}

.zoom {
  position: absolute;
  right: 12px;
  bottom: 12px;
  height: 40px;
  display: flex;
  align-items: center;
  gap: 4px;
  z-index: 5;
}

.zoom.at-left {
  right: auto;
  left: 12px;
}

.zoom-pill {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 100%;
  padding: 0 6px;
}

.zoom-pill button {
  min-width: 30px;
  height: 28px;
  font-size: 12px;
  padding: 0 8px;
  color: var(--text-2);
  background: none;
  border: 0;
  border-radius: var(--pill-radius);
}

.zoom-pill button:hover {
  background: var(--surface-2);
}

/* 原型 16 号①：横幅 #1c2330 底、白字 12、圆角 16，顶部居中；薄罩 rgba(246,247,249,.35) 不挡指针（可看、可选、可下钻） */
.ai-veil {
  position: absolute;
  inset: 0;
  background: rgba(246, 247, 249, 0.35);
  pointer-events: none;
  z-index: 5;
}
.ai-banner {
  position: absolute;
  left: 50%;
  top: 12px;
  transform: translateX(-50%);
  background: #1c2330;
  color: #fff;
  border-radius: 16px;
  padding: 5px 6px 5px 14px;
  font-size: 12px;
  display: flex;
  gap: 10px;
  align-items: center;
  z-index: 7;
  white-space: nowrap;
}
.ai-banner button {
  border: 1px solid #dde1e7;
  background: #fff;
  border-radius: 7px;
  padding: 2px 9px;
  font-size: 12px;
  color: #4d5767;
  font-family: inherit;
}
</style>

<style>
/* I8 flashBand：带闪一下（强调色光圈两次） */
.vue-flow__node.band-flash {
  animation: band-flash 0.6s ease-in-out 2;
  border-radius: 10px;
}
@keyframes band-flash {
  50% {
    box-shadow: 0 0 0 6px var(--accent-soft);
    outline: 2px solid var(--accent);
  }
}

/* ADR-0091（L70）：悬停一束时它的成员模块描黄（同 L25 悬停的黄，不加线）；类名由画布场景的悬停叠加加在 Vue Flow 节点外层 */
.vue-flow__node.bundle-peek {
  outline: 1.8px solid var(--hover-ink);
  outline-offset: 2px;
  border-radius: 8px;
  box-shadow: 0 0 0 5px var(--hover-halo);
}
</style>
