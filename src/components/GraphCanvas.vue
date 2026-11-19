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
 * 表面展开（C6、L20、L23；ADR-0036）：展开集合与端口点由 DeskState 的布局同步给出（desk.facts.expansion），节点不动、视口不动，只多端口点与重新走线；
 * 悬停端口点或面板「表面」一节的元素行（useSurfaceHover）时落在点上的边与发起方高亮（L20④）；
 * 交互视角选中交互时叠加承载（L22），交互束按接收方表面散开、混合标记（L23）。
 * 开启「演化」时叠加热度角标与时间耦合的波浪线（J5）；单击耦合线即选中它（J7）。
 * 画布角另给「隐藏必留痕」（L45，第十五轮 G13）：关系类型筛选（隐藏 N 类关系）、「只看现状」（目标态 N 个模块已隐藏）两处计数，
 * 单击撤销对应开关（「代码事实已关」随事实叠加开关撤掉，三态取代，ADR-0083）；结构视角既有的只引类型 / 值使用 / 已解释三钮不变。
 * 悬停（V19，ADR-0083）：画布只读统一悬停 desk.hover（树、时序图、视图区、面板与画布自己都写它），经 targetsOf 换成本层的节点与边。
 * 节点右键：「在此设计」（F-10：以该模块为挂载点新建设计，只在当前版本、不能是层）。
 * 画什么由 Layout 的 canvasScene 算出（ADR-0013）；这里只把结果写入 Vue Flow、把交互转成操作、适应画布。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { VueFlow, useVueFlow, type Edge, type Node } from '@vue-flow/core'
import '@vue-flow/core/dist/style.css'
import { useDesk } from '@/state/inject'
import { targetsOf, type Selection } from '@/state/transition'
import { RELATION_TYPES } from '@/model'
import { contentBounds, layerStatusOf, type PositionedView } from '@/layout/layout'
import { canvasScene, withEdgeHover, withElementHover, type NodeData, type RouteEdgeData, type StructureInput } from '@/layout/canvas'
import { edgeOfRelations, useSurfaceHover } from './panel/surfaceFocus'
import { useStage } from './stage/useStageDisplay'
import LayerStatus from './nodes/LayerStatus.vue'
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
import { useStructurePrefs } from './display/useDisplayPrefs'
import Legend from './display/Legend.vue'
import { depGloss, routeGloss, withGloss } from './display/gloss'
import SketchMenu from './sketch/SketchMenu.vue'
import { canDesignAt, openNewDesign } from './edit/designHere'

const desk = useDesk()
const stageUi = useStage()
const { setViewport, zoomIn, zoomOut, dimensions, setNodes, setEdges } = useVueFlow('arch-desk')

/** 回放的舞台叠加；结构 / 交互视角为 null */
const stage = computed(() => (desk.playing.value ? desk.run.overlay.value : null))
const interaction = computed(() => desk.viewpoint.value === 'interaction' && !desk.playing.value)
/** ADR-0031、ADR-0032：结构视角的显示偏好（只引类型、只看交互使用、只看未解释、总是展开表面、只看值依赖），与图例、「显示 ▾」共享 */
const structurePrefs = useStructurePrefs(desk.project)

/** 结构视角的画布输入；其余视角为 null */
const structure = computed<StructureInput | null>(() => {
  if (desk.viewpoint.value !== 'structure') return null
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
    impact: hit?.impact ?? null,
    impactMode: hit?.mode ?? 'in',
    cycles: f.level.value?.cycles ?? null,
    report: f.report.value,
    note: loading ? '正在读取代码事实…' : null,
  }
})

// ── 表面展开（C6、L20、L23）：展开集合与元素端口由 DeskState 的布局同步负责（desk.facts.expansion → layoutLinks），这里只交偏好、读结果 ──

// C6：「总是展开表面」是本地显示偏好，交给 DeskState（意图），本层带元素端口重新布局
watch(
  () => structurePrefs.prefs.value.surfaceAlways,
  on => desk.setSurfaceAlways(on),
  { immediate: true },
)

/** 画布用的布局：DeskState 的并集布局（含表面展开） */
const positioned = computed<PositionedView | null>(() => desk.positioned.value)

/** L22：交互视角选中一条交互时它的承载 */
const carrier = computed(() => {
  const sel = desk.selection.value
  return interaction.value && sel?.kind === 'relation' ? desk.facts.carrierOf(sel.id) : null
})

/** L36：分层总览的带（声明的层）的状态记号——按层模块的确认状态（Z3） */
const layerStatus = computed(() => {
  const v = positioned.value?.view
  if (v?.mode !== 'layered') return null
  // ADR-0052：单成员层按成员模块，多成员层的原则随父模块确认（Z2）
  return new Map(
    v.nodes
      .filter(n => n.role === 'layer')
      .map(n => [n.moduleId, layerStatusOf(desk.review.of(n.moduleId.startsWith('s:') ? v.parentId : n.moduleId).status)] as const),
  )
})

/** K22、L26（ADR-0041）：向上又不是控制反转的视图边 → 那些关系（标签位写「向上」）；结构视角不给 */
const upwardRelations = computed(() =>
  structure.value ? null : new Map(desk.facts.upward.value.filter(u => !u.inversion).map(u => [u.edge, u.relations] as const)),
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
  if (!d || d.temp === 'unmodeled' || d.temp === 'carrier-gap' || d.dep?.carrier) return null
  const ends = d.dep ?? d.overlay ?? d.assembly
  if (ends) return { kind: 'dep', id: `${ends.fromModule}->${ends.toModule}` }
  if (d.couple) return { kind: 'couple', id: d.couple.primary }
  const e = d.edge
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
      return edges.find(e => [e.data?.dep, e.data?.overlay].some(x => x?.fromModule === from && x?.toModule === to))?.id ?? null
    }
    case 'couple':
      return edges.find(e => e.data?.couple?.primary === h.id)?.id ?? null
    case 'edge':
    case 'pair': {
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

/** 画布场景（Layout 的纯函数 canvasScene，ADR-0013）：节点与边的数据、显隐、变淡、回放态与选中突出 */
const scene = computed(() =>
  canvasScene({
    positioned: positioned.value,
    index: desk.index.value,
    selection: desk.selection.value,
    hover: hoverNode.value,
    stage: stage.value,
    scenarioView: desk.run.scenarioView.value,
    emphasis: desk.run.emphasis.value,
    participants: desk.run.stageParticipants.value,
    mode: stageUi.mode.value,
    reveal: stageUi.reveal.value,
    diff: desk.toggles.showDiff ? desk.versions.diff.value : null,
    fileHits: desk.files.hits.value?.nodes ?? null,
    branchPointId: desk.run.branchPoint.value?.id ?? null,
    // 代码事实与组装叠加只在交互视角（K9、O12）；结构视角另给 structure
    facts: interaction.value ? desk.facts.level.value : null,
    evolution: desk.evolution.level.value,
    ports: desk.facts.portMarks.value,
    assembly: interaction.value ? (desk.facts.assembly.value?.overlays ?? null) : null,
    assemblyRoots: interaction.value ? (desk.facts.assembly.value?.roots ?? null) : null,
    layerStatus: layerStatus.value,
    structure: structure.value,
    spreads: interaction.value ? desk.facts.spreads.value : null,
    upward: upwardRelations.value,
    carrier: carrier.value,
    surfaceInfo: desk.facts.surfaceInfo.value,
  }),
)
/** L20④：悬停的端口点（画布或面板「表面」一节）——模块换成本层的视图节点 */
const surfaceHover = useSurfaceHover()
const dotHover = computed(() => {
  const h = surfaceHover.value
  const node = h && positioned.value?.view.nodes.find(n => n.moduleId === h.module && positioned.value?.elements?.has(n.id))
  return node && h ? { node: node.id, element: h.element } : null
})
/** L25、V19：悬停的边——统一悬停对应的那条画布边（这条边高亮、提到最上层，两端节点加描边环） */
const hoverEdge = computed(() => edgeOfHover(desk.hover.value))
const hovered = computed(() => {
  const id = hoverEdge.value
  const e = withEdgeHover(scene.value.nodes, scene.value.edges, id)
  return id ? e : withElementHover(e.nodes, e.edges, dotHover.value)
})
/** LY-15a：视图区、树等别处悬停一个模块时，它在本层的节点加强调色虚线描边（peek），不移动视口 */
const nodes = computed<Node<NodeData>[]>(() => {
  const p = hoverNode.value
  if (!p || p === ownNode.value || p.startsWith('step:')) return hovered.value.nodes
  return hovered.value.nodes.map(n => (n.id === p ? { ...n, class: `${n.class ?? ''} peek`.trim() } : n))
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
  else if (node.type === 'more') desk.toggleBand(node.id.slice('more:'.length))
  // ADR-0052：多成员层的带是层，不是模块——选中层（V2）
  else if (node.data!.moduleId.startsWith('s:')) desk.select({ kind: 'stratum', id: node.data!.moduleId.slice(2) })
  else desk.select({ kind: 'module', id: node.data!.moduleId })
}

function onNodeDoubleClick({ node }: { node: Node<NodeData> }) {
  if (node.type === 'actor' || node.type === 'frame' || node.type === 'tier' || node.type === 'step' || node.type === 'preview') return
  if (node.data?.moduleId.startsWith('s:')) return
  if (node.type === 'boundary') desk.revealModule(node.data!.moduleId)
  // O5：带内的 +N 双击下钻到这一层；O8：普通层次的 +N 双击无动作
  else if (node.type === 'more') {
    if (!node.data!.graphFold) desk.drillInto(node.id.slice('more:'.length))
  } else desk.drillInto(node.data!.moduleId)
}

/** F-10：节点右键「在此设计」 */
const menu = ref<{ x: number; y: number; id: string } | null>(null)
function onNodeMenu({ event, node }: { event: MouseEvent | TouchEvent; node: Node<NodeData> }) {
  const id = node.type === 'module' || node.type === 'boundary' || node.type === 'core' || node.type === 'shared' ? node.data?.moduleId : undefined
  if (!id || desk.version) return
  event.preventDefault()
  const ev = event as MouseEvent
  menu.value = { x: ev.clientX, y: ev.clientY, id }
}
function onMenu(key: string) {
  const id = menu.value?.id
  menu.value = null
  if (key === 'design' && id) openNewDesign(id)
}

function onEdgeClick({ edge }: { edge: Edge<RouteEdgeData> }) {
  if (edge.data!.temp === 'unmodeled' || edge.data!.temp === 'carrier-gap') return
  // L22 反向：结构视角里临时画出的承载交互——切到交互视角并选中它（同 K17 面板）
  if (edge.data!.temp === 'carried' && !edge.data!.dep) {
    desk.setMode('interaction')
    return desk.select({ kind: 'relation', id: edge.data!.edge.relationIds[0] })
  }
  // L22：承载段不改选中（选中仍是那条交互）
  if (edge.data!.dep?.carrier) return
  // L15：结构边落到这对节点的代码依赖（K10 的 sel=d:），同一对节点的各种类同一个键
  const d = edge.data!.dep
  if (d) return desk.select({ kind: 'dep', id: `${d.fromModule}->${d.toModule}` })
  const o = edge.data!.overlay
  if (o) return desk.select({ kind: 'dep', id: `${o.fromModule}->${o.toModule}` })
  // O12：组装叠加线同样落到这对节点的代码依赖（K10）
  const a = edge.data!.assembly
  if (a) return desk.select({ kind: 'dep', id: `${a.fromModule}->${a.toModule}` })
  const c = edge.data!.couple
  if (c) return desk.select({ kind: 'couple', id: c.primary })
  const e = edge.data!.edge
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
  desk.setCanvasWidth(host.value.clientWidth)
  if (typeof ResizeObserver !== 'undefined') {
    resize = new ResizeObserver(entries => desk.setCanvasWidth(entries[0].contentRect.width))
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
// 进出回放、切换显示方式后重新适应
watch(
  () => [desk.viewpoint.value, desk.playing.value, stageUi.mode.value] as const,
  async () => {
    pendingFit.value = true
    await nextTick()
    tryPendingFit()
  },
)
function fitNow(only?: ReadonlySet<string>): boolean {
  const pv = positioned.value
  const { height } = dimensions.value
  const width = dimensions.value.width
  if (!pv || width <= 0 || height === 0) return false
  const b = contentBounds(pv, only ?? visibleIds.value ?? undefined)
  if (!b) return false
  const pad = 0.08
  const zoom = Math.min(1.2, (width * (1 - 2 * pad)) / b.w, (height * (1 - 2 * pad)) / b.h)
  void setViewport({ x: (width - b.w * zoom) / 2 - b.x * zoom, y: (height - b.h * zoom) / 2 - b.y * zoom, zoom })
  return true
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
/** L44、F7：只能临时出现的线收起时的计数 */
const pending = computed(() => scene.value.pending ?? null)
/** L43：线的预算（超出时提示） */
const lineBudget = computed(() => desk.facts.lineBudget.value)
/** L36：算出的依赖深度的状态记号（一组同一状态，写一次） */
const layerNote = computed(() => desk.facts.layerNote.value)
/** L28、ST-1（ADR-0052）：子模块多于七个又没声明分层时画布角一行；回放与草图编辑态不给 */
const undeclared = computed(() => {
  const v = desk.positioned.value?.view
  const idx = desk.index.value
  if (!v || !idx || v.mode !== 'graph' || desk.playing.value || desk.edit.active.value) return 0
  const n = (idx.childrenOf.get(v.parentId) ?? []).length
  return n > 7 && !idx.strata.has(v.parentId) ? n : 0
})
/** L15、U16：结构视角的画布角——收起的只引类型依赖边条数、没有代码事实时的说明 */
const structureCorner = computed(() => scene.value.structure ?? null)
const isEmpty = computed(() => desk.positioned.value !== null && desk.positioned.value.view.nodes.length === 0)

// ── L45：隐藏画布内容的开关在画布角留痕计数、单击撤销（第十五轮 G13）；回放与草图编辑态不受这些开关影响（L9），不留痕 ──
const traceable = computed(() => !desk.playing.value && !desk.edit.active.value)
/** 关系类型筛选隐藏的类数（L8：只适用于交互视角） */
const hiddenRelationTypes = computed(() => (interaction.value && traceable.value ? RELATION_TYPES.length - desk.toggles.relationTypes.length : 0))
const showAllTypes = () => desk.setToggles({ relationTypes: [...RELATION_TYPES] })
/** 「只看现状」隐藏的目标态模块及其后代数（L7，交互与结构视角）——计算经视图状态层取（desk.facts，U10；呈现层不直接调模型层的计算） */
const hiddenTargets = computed(() => {
  if (!desk.index.value || !desk.toggles.currentOnly || !traceable.value) return 0
  return desk.facts.hiddenByCurrentOnly.value ?? 0
})
</script>

<template>
  <div ref="host" class="canvas" :class="{ unrevealed: !revealed }">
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
      @node-context-menu="onNodeMenu"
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
    </VueFlow>

    <div v-if="isEmpty" class="empty">这个模块没有子模块</div>
    <!-- L52（第二十三轮 R8）：布局失败或等得久时不留旧层——写明状态，失败给「重试」 -->
    <div v-if="desk.layoutFailure.value" class="layout-state failed" role="alert" data-testid="layout-failed">
      <span>这一层没排出来：{{ desk.layoutFailure.value }}</span>
      <button class="retry" data-testid="layout-retry" @click="desk.retryLayout()">重试</button>
    </div>
    <div v-else-if="desk.layoutSlow.value" class="layout-state" role="status" data-testid="layout-slow">正在排布…</div>
    <!-- L48：画布右上角一列——图例在顶端，留痕与提示排在它下面，图例再长也不盖住它们；视图区收起时让出顶上的「视图 ›」胶囊（LY-12，--views-pill-h） -->
    <div class="top-right">
      <Legend />
      <div v-if="foldHint || structureCorner || tierHints.length || layerNote || lineBudget || pending || hiddenRelationTypes || hiddenTargets" class="corner">
        <span
          v-if="pending?.overlays"
          class="fold-hint"
          data-testid="overlay-corner"
          title="一端在框外的代码依赖叠加线不进静息态的布局（L44），同框外的交互边，悬停或选中一端时画出"
          >框外代码依赖 {{ pending.overlays }} 条{{ pending.overlayViolations ? `（违规 ${pending.overlayViolations}）` : '' }}：悬停或选中一端时画出</span
        >
        <span
          v-if="pending?.couples"
          class="fold-hint"
          data-testid="couple-corner"
          title="时间耦合不是交互也不是依赖，不进布局（F7、L44）：悬停或选中一端时画出，清单在面板"
          >时间耦合 {{ pending.couples }} 对：悬停或选中一端时画出</span
        >
        <div v-if="lineBudget" class="fold-hint" data-testid="line-budget">{{ lineBudget }}</div>
        <div v-if="layerNote" class="fold-hint" data-testid="layer-note">
          依赖深度<LayerStatus :status="layerNote.status" />本层按值依赖算出 {{ layerNote.count }} 个深度（L28）：是证据，不是分层（ADR-0052）
        </div>
        <div
          v-if="undeclared"
          class="fold-hint"
          data-testid="undeclared-strata"
          title="子模块多于七个：能归纳出 2–5 个有原则的层就声明分层，归纳不出就记一条拆分信号（ST-1）"
        >
          本层未声明分层 · {{ undeclared }} 个模块
        </div>
        <div v-if="foldHint" class="fold-hint" data-testid="fold-hint">{{ foldHint }} 个模块，考虑标出核心</div>
        <div v-for="h in tierHints" :key="h" class="fold-hint" data-testid="tier-hint">{{ h }}</div>
        <div v-if="structureCorner?.note" class="structure-note" data-testid="structure-note">{{ structureCorner.note }}</div>
        <span
          v-if="structureCorner?.reducibleHidden"
          class="fold-hint"
          data-testid="reducible-corner"
          title="可由别的路径推出的依赖（传递约简，L42）静息态不画；依赖方节点下边右标「另直连 N」，悬停或选中节点时画出"
          >另直连 {{ structureCorner.reducibleHidden }} 条已收起</span
        >
        <span
          v-if="structureCorner?.cycleHidden"
          class="fold-hint"
          data-testid="cycle-corner"
          title="环是组的属性（L42）：环内的依赖静息态只计数，单击节点上的「↻ N」选中环组或聚焦成员时画出"
          >环内 {{ structureCorner.cycleHidden }} 条已收起</span
        >
        <button
          v-if="structureCorner?.typeOnlyHidden"
          class="type-only"
          data-testid="type-only-corner"
          title="只引类型的束缺省收起（L15、L21②）；单击画出，图例「只引类型」一行可再收起"
          @click="structurePrefs.setTypeOnly(true)"
        >
          只引类型 {{ structureCorner.typeOnlyHidden }} 条已收起
        </button>
        <button
          v-if="structureCorner?.valueHidden"
          class="type-only"
          data-testid="value-hidden-corner"
          title="「只看交互使用」开启时值使用档的束收起（B1）；单击关闭这个开关"
          @click="structurePrefs.setInvokesOnly(false)"
        >
          值使用 {{ structureCorner.valueHidden }} 条已收起
        </button>
        <button
          v-if="structureCorner?.coveredHidden"
          class="type-only"
          data-testid="covered-hidden-corner"
          title="「只看未解释」开启时已解释的束（有交互覆盖，或形态是端口实现 / 子类 / 组装）收起（B4）；单击关闭这个开关"
          @click="structurePrefs.setUncoveredOnly(false)"
        >
          已解释 {{ structureCorner.coveredHidden }} 条已收起
        </button>
        <button
          v-if="hiddenRelationTypes"
          class="type-only"
          data-testid="filter-corner"
          title="关系类型筛选隐藏了部分类别的交互（L8）；单击全部显示，图例的关系类型行可逐类切换"
          @click="showAllTypes"
        >
          隐藏 {{ hiddenRelationTypes }} 类关系
        </button>
        <button
          v-if="hiddenTargets"
          class="type-only"
          data-testid="current-only-corner"
          title="「只看现状」开启：status 为目标态的模块及其后代不显示（L7）；单击显示全部"
          @click="desk.setToggles({ currentOnly: false })"
        >
          目标态 {{ hiddenTargets }} 个模块已隐藏
        </button>
      </div>
    </div>
    <SketchMenu
      v-if="menu"
      :x="menu.x"
      :y="menu.y"
      :items="[{ key: 'design', label: '在此设计', disabled: !canDesignAt(desk, menu.id) }]"
      @choose="onMenu"
      @close="menu = null"
    />
    <div v-if="stage?.hiddenCurrent" class="play-hint">
      当前步骤在本层不可见（两端都在本层之外）：
      <button class="link" @click="desk.goTo(desk.run.frameLevel.value!)">到能看到它的层次</button>
    </div>

    <!-- CD-1：缩放胶囊（与回放胶囊同一行、同一样式，CD-7）；手势说明在胶囊旁，回放让位给回放胶囊（悬停胶囊仍可看到） -->
    <div class="zoom">
      <div class="zoom-pill desk-pill" title="空格 + 拖动 = 平移，Ctrl + 滚轮 = 缩放">
        <button title="放大" @click="zoomIn()">＋</button>
        <button title="缩小" @click="zoomOut()">－</button>
        <button title="适应画布" @click="fitNow()">适应</button>
      </div>
      <span v-if="!desk.playing.value" class="gesture">空格 + 拖动 = 平移，Ctrl + 滚轮 = 缩放</span>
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

.structure-note,
.type-only {
  padding: 3px 10px;
  font-size: 12px;
  color: var(--text-2);
  background: var(--card-bg);
  border: 1px solid var(--card-border);
  border-radius: var(--pill-radius);
  box-shadow: var(--card-shadow);
}

.type-only {
  pointer-events: auto;
  cursor: pointer;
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

.zoom {
  position: absolute;
  left: 12px;
  bottom: 12px;
  height: 40px;
  display: flex;
  align-items: center;
  gap: 4px;
  z-index: 5;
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

/* 空白处直接拖动即平移（Vue Flow 缺省 panOnDrag），按住空格拖动同样平移（缺省 panActivationKeyCode） */
.zoom .gesture {
  align-self: center;
  margin-left: 6px;
  font-size: 11.5px;
  color: var(--text-3);
  pointer-events: none;
}
</style>
