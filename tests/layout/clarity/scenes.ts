/**
 * W（ADR-0039）：把三个项目所有层次的布局结果换成几何检查器的场景（checker.ts）。
 *   分层总览：常显的一组（层间边、侧边通道边、框外边）为一个场景；每个核心模块被聚焦时再加它的核心跨层边（O4）为一个场景。
 *   普通层次（主张态，ADR-0081）：常显的内部边 + 参与者的线为一个场景；每个框外芯片（与压在框线上的边界角色）聚焦时它的线另成一个场景（L58：静息不画、选中一跳才画）。
 * 布局与产品一致：结构边（L15 并集布局）、分层总览的核心跨层束与按值依赖的分层（L28）由 state/desk/browse/layoutLinks.ts 构造，代码事实按 vite/readHealth.ts 同样读出。
 * 层带的层号、环组框的环编号是文字区（障碍），环组框是框线。
 * 标签文字取画布同一口径：把手角标（L23b）或 ×N（L10）。
 * 结构视角（有代码事实时）另成一组：缺省显示偏好下画出来的束——照画的异常束（基线外违规、环上、逆稳定，L15a①）、
 *   交互使用与值使用的兄弟束（只引类型收起 B1、一端是边界节点的折叠 B2、共用件按 O13② 收起；第十四轮 F9、F10：例外照画、环内与可推出的静息态不画，K23、L42），
 *   走线与标签同画布（canvas/structure.ts、edges.ts）。
 */
import path from 'node:path'
import {
  assignFiles,
  mechanismCounts,
  gradeBundles,
  forcedExceptions,
  governanceReport,
  isTarget,
  levelFacts,
  levelTiers,
  layerUpward,
  loadModel,
  shelfOf,
  projectLevel,
  structureView,
  type ClarityCounts,
  type Carrier,
  carriersOf,
  entryResolver,
  levelContrast,
  type GovernanceReport,
  type LevelView,
  type ModelIndex,
  type StructureView,
  type ViewEdge,
} from '../../../src/model'
import {
  BAND,
  bandTextBoxes,
  isRootBands,
  edgeLabel,
  isOutsideEdge,
  labelWidth,
  layoutView,
  outsideRoutes,
  routeOverlay,
  tierTextBoxes,
  type Box,
  type EdgeRoute,
  type PositionedView,
} from '../../../src/layout/layout'
import { labelObstacles, routeMidpoint } from '../../../src/layout/canvas'
import { bundleItem, depLabel, routeToPoint } from '../../../src/layout/canvas/structure'
import { contrastLines, contrastSegments, depLineSegments, segmentsText, spreadLabels, tonesWidth } from '../../../src/layout/canvas/contrast'
import { mergeBandEdges } from '../../../src/layout/canvas/bands'
import { actorRoutes, bundleHead, bundleRoutes, bundleViewEdge, sameBandRoutes, selectionBundles } from '../../../src/layout/canvas/bundles'
import { hopRoutes } from '../../../src/layout/canvas/hops'
import { composePill, pillWidth, tagText } from '../../../src/layout/labels'
import { mechTags } from '../../../src/layout/routes'
import { frameTitleBox } from '../../../src/layout/frame'
import { readModelDir } from '../../../vite/readModelDir'
import { resolveProjectDir } from '../../../vite/modelProjects'
import { readSourceTree } from '../../../vite/readSource'
import { readCodeDeps } from '../../../vite/readDeps'
import { governanceDir, readBaseline } from '../../../vite/governanceStore'
import { layoutTiersOf } from '../../../src/state/desk/browse/layoutLinks'
import { check, countFindings, type CheckLine, type Counts, type Finding, type Obstacle, type Scene } from './checker'
import { pilotFrozenSourceAvailable } from '../../pilot-fixture'

/** 参与清晰度测量的项目：自项目 + 冻结源码在本机可解析的试点项目（快照带描述，源码按 commit 从活仓库克隆；
 * 试点项目的仓库不在本机（缺 ARCH_WORKSPACE_ROOT 指向上游检出）时退出名单，用例保留、环境配好即全量） */
const ALL_PROJECTS = ['archdeck', 'h5player', 'media-web-player'] as const
export type ProjectId = (typeof ALL_PROJECTS)[number]
export const PROJECTS: readonly ProjectId[] = ALL_PROJECTS.filter(p => p === 'archdeck' || pilotFrozenSourceAvailable(p))

const MODEL_ROOT = path.resolve(__dirname, '../../../model')

export interface Project {
  index: ModelIndex
  /** 代码事实；源码读不到时为 null（布局退回只按交互边与允许边） */
  report: GovernanceReport | null
  /** K5d：承载判定（对照态的场景用，线 G 新增，ADR-0087）；没有代码事实时不给 */
  carriers?: Map<string, Carrier>
}

const PACKAGE_ROOT = path.resolve(__dirname, '../../..')

/** 从哪里读：模型根目录（缺省本包 model/）与解析源码根用的环境（测试传冻结的副本，L54） */
export interface ProjectSource {
  modelRoot?: string
  env?: NodeJS.ProcessEnv
}

export function loadProject(id: string, from: ProjectSource = {}): Project {
  const modelRoot = from.modelRoot ?? MODEL_ROOT
  const dir = resolveProjectDir(modelRoot, id, from.env ?? process.env)
  if (!dir) throw new Error(`没有项目 ${id}`)
  const { files } = readModelDir(dir, modelRoot)
  const { index } = loadModel(files)
  const tree = readSourceTree(modelRoot, id, PACKAGE_ROOT, from.env)
  if (!tree || tree.status !== 'local') return { index, report: null }
  const own = assignFiles(index, tree.files, index.model.sourceIgnore)
  const report = governanceReport(index, own, tree, readCodeDeps(tree.root, tree.files, tree.packages), readBaseline(governanceDir(modelRoot, id)))
  return { index, report, carriers: carriersOf(index, report, { entryOf: entryResolver(index, own, tree), own }) }
}

/**
 * 审核 S4①：量具按产品的布局输入量——1440×900、三栏全开时画布约 758 宽：列数 bandColumnsFor(758) = 7，安全区按 20 px 取整为 700 × 660
 * （useDeskState.setCanvasWidth 的同一算法）；分层总览按安全区宽度换排（O7 修订），不给宽度量不到产品实际的换排
 */
export const PRODUCT_LAYOUT = { bandColumns: 7, area: { w: 700, h: 660 } } as const

/** 有子模块的全部层次（含根），按路径排序 */
export function levelIds(index: ModelIndex): string[] {
  const ids = [index.rootId, ...[...index.childrenOf.keys()].filter(id => id !== index.rootId && (index.childrenOf.get(id)?.length ?? 0) > 0)]
  return [...new Set(ids)].sort()
}

/**
 * 主张态静息的标签位（与画布 makeEdge 同口径，L26②、ADR-0041）：×N（把手角标随 1-7 撤掉，ADR-0081）、向上（K22，分层是事实、不随开关）、机制（L35）、混合（L23），
 * 按两段与上限组装；只随「代码事实」开关出现的异常（违规、未证实）不算
 */
function labelOf(index: ModelIndex, view: LevelView, e: ViewEdge, up: ReadonlyMap<string, readonly string[]>) {
  const n = e.relationIds.length
  const ups = up.get(e.id)?.filter(id => e.relationIds.includes(id)) ?? []
  return composePill(edgeLabel(e), [
    ups.length > 0 && { tag: '向上', count: ups.length, total: n },
    ...mechTags(e.mechs, n),
    e.mode === 'mixed' && { tag: '混合' },
  ])
}

function lineOf(index: ModelIndex, view: LevelView, e: ViewEdge, r: EdgeRoute, up: ReadonlyMap<string, readonly string[]>, id = e.id): CheckLine {
  const pill = labelOf(index, view, e, up)
  const at = r.label ?? routeMidpoint(r)
  return {
    id,
    points: r.points,
    ...(r.curve ? { curve: r.curve } : {}),
    ...(pill.text ? { label: { at, text: pill.text, w: pillWidth(pill.segments) } } : {}),
    ends: [e.from, e.to],
  }
}

function obstaclesOf(pv: PositionedView, root: boolean): { obstacles: Obstacle[]; frames: Box[]; anchors: Box[] } {
  const bandIds = new Set((pv.view.bands ?? []).map(b => b.layerId))
  const obstacles: Obstacle[] = []
  const anchors: Box[] = []
  for (const [id, box] of pv.nodes) {
    if (!bandIds.has(id)) {
      obstacles.push({ id, box, kind: 'node' })
      continue
    }
    anchors.push(box)
    // 带的文字区：非根层左侧标签列与右侧「可依赖」列，根层上沿一行
    const band = pv.view.bands!.find(b => b.layerId === id)!
    bandTextBoxes(box, !!(band.shelf?.length || band.hiddenCount), isRootBands(pv.view)).forEach((t, i) =>
      obstacles.push({ id: `${id}#text${i}`, box: t, kind: 'text' }),
    )
  }
  tierTextBoxes(pv.tiers).forEach((box, i) => obstacles.push({ id: `tier-text:${i}`, box, kind: 'text' }))
  // 审核 G11：框标题（线不压框标题）
  const title = frameTitleBox(pv)
  if (title) obstacles.push({ id: 'frame-title', box: title, kind: 'text' })
  // 画出来的框（第二十六轮「密度」：下钻后不再画系统框，只有根层画）
  const frames = [root ? pv.frame : undefined, pv.parentFrame, ...[...bandIds].map(id => pv.nodes.get(id)), ...(pv.tiers?.groups ?? []).map(g => g.box)].filter(
    (b): b is Box => !!b,
  )
  return { obstacles, frames, anchors }
}

export interface LevelResult {
  level: string
  findings: Finding[]
  counts: Counts
}

/**
 * 结构视角缺省（不聚焦、不展开表面、显示偏好全关）时画出来的束——与 facts.ts 的 anomalies / structureDisplay、canvas/structure.ts 的 keep 同口径。
 */
function structureLines(
  index: ModelIndex,
  view: LevelView,
  sv: Extract<StructureView, { facts: true }>,
  report: GovernanceReport,
  pv: PositionedView,
): CheckLine[] {
  const facts = levelFacts(index, view, report)
  const cycEdges = new Set(facts.levelCycles.flatMap(c => c.edges.map(e => `${e.from}->${e.to}`)))
  const bnd = new Set(view.nodes.filter(n => n.role === 'boundary' || n.rim || (index.modules.has(n.moduleId) && isTarget(index, n.moduleId))).map(n => n.id))
  const shelf = shelfOf(view)
  // K23、L42（第十四轮 F9、F10）：同 desk.facts 的 grading——逐条的例外照画，环内与可推出的静息态不画
  const t = levelTiers(index, view, report)
  const g = gradeBundles({
    bundles: sv.bundles,
    inner: n => !bnd.has(n) && !shelf.has(n),
    cycleEdges: cycEdges,
    tier: t?.tier ?? null,
    ...(t?.foldSpan ? { noTier: new Set([t.foldSpan.node]) } : {}),
  })
  const forced = forcedExceptions(g, sv.bundles, n => !bnd.has(n) && !shelf.has(n))
  const shown = sv.bundles.filter(b => {
    if (forced.has(b.id)) return true
    if (b.tier === 'type') return false
    const grade = g.grade.get(b.id)
    if (grade === 'reducible' || grade === 'cycle') return false
    if (bnd.has(b.from) || bnd.has(b.to)) return false
    if (shelf.has(b.from) || shelf.has(b.to)) return shelf.has(b.from) && !shelf.has(b.to)
    return true
  })
  const items = shown.map(b => {
    const it = bundleItem(index, b, [])
    return g.exceptions.get(b.id)?.includes('upward') ? { ...it, look: { ...it.look, upward: true as const } } : it
  })
  // L57、C2（ADR-0081）：事实态的依赖束（框内的、连框外芯片的）都在固定的节点上经 routeOverlay 走线，与画布事实态同一个走线器
  const routed = routeOverlay(
    pv,
    items
      .filter(e => !shelf.has(e.from) && !shelf.has(e.to))
      .map(e => {
        const t = depLabel(e.look).label
        return { id: e.id, from: e.from, to: e.to, ...(t ? { label: { w: labelWidth(t), h: 18 } } : {}) }
      }),
  )
  return items.flatMap(e => {
    const r = routed.get(e.id) ?? (shelf.has(e.from) || shelf.has(e.to) ? routeToPoint(pv.nodes.get(e.from), undefined, pv.nodes.get(e.to)) : undefined)
    if (!r) return []
    const text = depLabel(e.look).label
    const at = r.label ?? routeMidpoint(r)
    return [{ id: e.id, points: r.points, ...(r.curve ? { curve: r.curve } : {}), ...(text ? { label: { at, text } } : {}), ends: [e.from, e.to] as const }]
  })
}

/** 量哪一态的常显线：interaction = 主张态（缺省）；structure = 事实态的束；contrast = 对照态（线 G 新增，ADR-0087）。后两者只在有代码事实时，否则为 null */
export type Perspective = 'interaction' | 'structure' | 'contrast'

export async function checkLevel(project: Project, level: string, perspective: Perspective = 'interaction'): Promise<LevelResult | null> {
  const scenes = await levelScenes(project, level, perspective)
  if (!scenes) return null
  // 第二十九轮 F1：交叉只数静息态的一幅（第一组），聚焦的各幅不数
  const findings = scenes.flatMap((s, i) => check(i === 0 ? s : { ...s, crossings: false }))
  return { level, findings, counts: countFindings(findings) }
}

/** 第十四轮：静息态常显的线（场景的第一组）；不适用时为 null */
export async function restLines(project: Project, level: string, perspective: Perspective): Promise<readonly CheckLine[] | null> {
  const scenes = await levelScenes(project, level, perspective)
  return scenes ? (scenes[0]?.lines ?? []) : null
}

export async function levelScenes({ index, report, carriers }: Project, level: string, perspective: Perspective): Promise<Scene[] | null> {
  let view: LevelView
  try {
    view = projectLevel(index, level)
  } catch {
    return null
  }
  if (!view.nodes.length) return null
  // 与 DeskState 同一份布局输入（facts.ts 的 layoutTiers，C1）：行由声明的分层或依赖深度给出，依赖线不进布局（ADR-0081）
  const sv = structureView(index, view, report)
  const tiers = layoutTiersOf(index, view, report)
  const pv = { ...(await layoutView(view, PRODUCT_LAYOUT, tiers)), view }
  const { obstacles, frames, anchors } = obstaclesOf(pv, level === index.rootId)
  // K22（ADR-0041）：向上又不是控制反转的边——普通层次按算出的层号（有代码事实时），分层总览按声明的层序
  const ups = view.mode === 'layered' ? layerUpward(index, view) : report ? (levelTiers(index, view, report)?.upward ?? []) : []
  const up0 = new Map(ups.filter(u => !u.inversion).map(u => [u.edge, u.relations] as const))
  // 第二十九轮 F2（量具与画布同口径）：画布静息先把带到带、兄弟模块对按方向合成一束（mergeBandEdges，W1），走线取合成后的；
  // 此前量具按种类各量一条，比画布多出同一走廊里的「重合」与标签
  const merge = mergeBandEdges(pv)
  const up = new Map<string, readonly string[]>([...merge.merged].map(([id, parts]) => [id, parts.flatMap(x => up0.get(x) ?? [])]))
  for (const [k, v] of up0) if (!up.has(k)) up.set(k, v)
  const mpv = merge.pv
  const mview = mpv.view
  const scenes: Scene[] = []
  if (perspective === 'contrast') {
    if (!report || !carriers) return null
    scenes.push({ lines: contrastSceneLines(index, view, pv, report, carriers, up0), obstacles, frames, anchors })
  } else if (perspective === 'structure') {
    if (!sv.facts || !report) return null
    scenes.push({ lines: structureLines(index, view, sv, report, pv), obstacles, frames, anchors })
  } else if (view.mode === 'layered') {
    const base = mview.edges.flatMap(e => {
      const r = mpv.edges.get(e.id)
      return r ? [lineOf(index, mview, e, r, up)] : []
    })
    scenes.push({ lines: base, obstacles, frames, anchors })
    // 第十四轮合入（B-09 2(b)）：同时性口径——聚焦核心模块时层间边变淡、不写标签（RouteEdge），只算核心跨层边之间的标签互压；
    // 只有选中一条核心跨层边、没有聚焦模块时，它才与带标签的层间边同时出现
    const quiet = base.map(({ label: _label, ...l }) => l)
    // ADR-0091（L68–L72）：聚焦一个带内模块 / 共用件时按层收束（与画布同一份 selectionBundles、hopRoutes + bundleRoutes 走线）；
    // 同时画着的是带到带的线（变淡、不写标签）——带到框外芯片的边界边只在聚焦带时画（L4），这一幅里没有
    const focusQuiet = quiet.filter(l => !l.ends.some(id => id.startsWith('boundary:')))
    for (const n of view.nodes.filter(x => x.role === 'core' || x.role === 'shared')) {
      const extra = bundleLines(index, pv, n.id)
      // 审核 S1：与画布同——聚焦节点所在带的带对带淡线不画
      if (extra.length) scenes.push({ lines: [...focusQuiet.filter(l => !n.layerId || !l.ends.includes(n.layerId)), ...extra], obstacles, frames, anchors })
    }
    // 单独选中一条核心跨层边（矩阵格 e:）：画布用 hopRoutes 另行走正交线，走不出来才退回布局给的曲线（canvas.ts，同一个走线器）
    for (const e of view.coreEdges ?? []) {
      const r = hopRoutes(pv, [e]).get(e.id) ?? pv.coreEdges.get(e.id)
      if (r) scenes.push({ lines: [...base, { ...lineOf(index, view, e, r, up, `core:${e.id}`), selected: true }], obstacles, frames, anchors })
    }
  } else {
    const inner = mview.edges.flatMap(e => {
      const r = mpv.edges.get(e.id)
      return r && !isOutsideEdge(mview, e) ? [lineOf(index, mview, e, r, up)] : []
    })
    // 主张态（ADR-0081）：只画交互。静息常显的是内部边与参与者的线（1-4：参与者的线常显）——一个场景；
    // 框外芯片的线只在选中一跳时画（L58）：每个芯片聚焦时它的线与常显的线一起走线、分轨，各一个场景
    const isActorEdge = (e: ViewEdge) => [e.from, e.to].some(id => view.nodes.some(n => n.id === id && n.role === 'actor'))
    const outerLines = (visible: readonly ViewEdge[]) => {
      const outside = outsideRoutes(mpv, visible)
      return visible.flatMap(e => {
        const r = outside.get(e.id)
        return r ? [lineOf(index, mview, e, r, up)] : []
      })
    }
    const actorEdges = mview.edges.filter(e => isOutsideEdge(mview, e) && isActorEdge(e))
    scenes.push({ lines: [...inner, ...outerLines(actorEdges)], obstacles, frames, anchors })
    for (const n of view.nodes.filter(x => x.role === 'boundary' || x.rim)) {
      const mine = mview.edges.filter(e => isOutsideEdge(mview, e) && !isActorEdge(e) && (e.from === n.id || e.to === n.id))
      if (mine.length) scenes.push({ lines: [...inner, ...outerLines([...actorEdges, ...mine])], obstacles, frames, anchors })
    }
  }
  // 与画布同（canvas.ts withSpreadLabels）：标签压到别的标签、节点或别的线时沿自己的线滑开
  return perspective === 'contrast' ? scenes : scenes.map(sc => ({ ...sc, lines: spreadSceneLabels(sc.lines, pv, perspective === 'structure') }))
}

/** 画布的标签避让（withSpreadLabels 的同一份 spreadLabels 与 labelObstacles）；结构视角另避开线头线尾（14 px 小方块） */
export function spreadSceneLabels(lines: readonly CheckLine[], pv: PositionedView, arrowTips = false): CheckLine[] {
  const tips = arrowTips
    ? lines.flatMap(l => (l.points.length ? [l.points[l.points.length - 1], l.points[0]].map(p => ({ x: p.x - 7, y: p.y - 7, w: 14, h: 14 })) : []))
    : []
  const moved = spreadLabels(
    // 与画布同（L79 例外，终审 R-21）：选中的线的标签 rank 0——先放、放不下也不收、占位
    lines.flatMap(l => (l.label ? [{ id: l.id, points: l.points, at: l.label.at, w: l.label.w ?? labelWidth(l.label.text), rank: l.selected ? 0 : 1 }] : [])),
    [...labelObstacles(pv), ...tips],
    lines.map(l => ({ id: l.id, points: l.points })),
  )
  return moved.size ? lines.map(l => placedLabel(l, moved.get(l.id))) : [...lines]
}

/** 挪了位置的标签换位置；F4 收进悬停的标签静息不画，不量 */
function placedLabel(l: CheckLine, m: { x: number; y: number; folded?: true } | undefined): CheckLine {
  if (!m || !l.label) return l
  if (m.folded) {
    const { label: _label, ...rest } = l
    return rest
  }
  return { ...l, label: { ...l.label, at: { x: m.x, y: m.y } } }
}

/** ADR-0091：聚焦 focus 时画布画出的收束线（标签与 makeEdge 同口径：束头「×N · k 个模块」、机制；单根不写数、混合只在悬停说明） */
export function bundleLines(index: ModelIndex, pv: PositionedView, focus: string): CheckLine[] {
  const sc = selectionBundles(index, pv, focus, 'claim')
  if (!sc.bundles.length) return []
  const edges = sc.bundles.map(b => bundleViewEdge(index, b))
  const routes = hopRoutes(pv, edges)
  for (const [id, r] of [...bundleRoutes(pv, sc.bundles), ...sameBandRoutes(pv, sc.bundles), ...actorRoutes(pv, sc.bundles)]) routes.set(id, r)
  return sc.bundles.flatMap((b, i) => {
    const r = routes.get(b.id)
    if (!r) return []
    const e = edges[i]
    const rels = b.relationIds.flatMap(id => (index.relations.has(id) ? [index.relations.get(id)!] : []))
    const pill = composePill(bundleHead(b), [...mechTags(mechanismCounts(rels), rels.length)])
    const at = r.label ?? routeMidpoint(r)
    return [
      { id: b.id, points: r.points, ...(pill.text ? { label: { at, text: pill.text, w: pillWidth(pill.segments) } } : {}), ends: [e.from, e.to] as const },
    ]
  })
}

/**
 * 线 G（ADR-0087）新增：对照态静息的常显线——与画布同一份线集合（canvas/contrast.ts contrastLines）：交互线（内部边、参与者的线、分层总览的层间边）
 * 标签换成对照的文字；一端是框外芯片的只画有新违规的；同方向没有交互的依赖差异线另行走线（routeOverlay，框外的与框外边一起分轨）。
 * 芯片上的聚合标签与选中才出现的承载链、反查不在静息画面里，不量。
 */
function contrastSceneLines(
  index: ModelIndex,
  view0: LevelView,
  pv0: PositionedView,
  report: GovernanceReport,
  carriers: Map<string, Carrier>,
  up0: ReadonlyMap<string, readonly string[]>,
): CheckLine[] {
  // 与画布同：分层总览带到带每个方向一束（bands.ts）
  const bands = mergeBandEdges(pv0)
  const pv = bands.pv
  const view = pv.view
  const up = new Map<string, readonly string[]>([...bands.merged].map(([id, parts]) => [id, parts.flatMap(p => up0.get(p) ?? [])]))
  for (const [k, v] of up0) if (!up.has(k)) up.set(k, v)
  const c = levelContrast(index, view0, report, carriers, report.baseline)
  const lines = contrastLines(index, view, c, report)
  const fresh = (id: string) => {
    const x = lines.edges.get(id)
    return !!x && x.violations > x.knownViolations
  }
  const isActor = (id: string) => view.nodes.some(n => n.id === id && n.role === 'actor')
  const tonesOf = (e: ViewEdge) => {
    const x = lines.edges.get(e.id)
    const ups = up.get(e.id)?.filter(id => e.relationIds.includes(id)) ?? []
    const tones = x ? contrastSegments(x, edgeLabel(e), undefined, mechTags(e.mechs, e.relationIds.length).map(tagText)) : []
    // 同画布（edges.ts contrastOf）：「向上」插在违规之后
    if (ups.length) {
      const at = tones.findIndex(t => t.tone !== 'violation')
      tones.splice(at === -1 ? tones.length : at, 0, { text: ups.length < e.relationIds.length ? `向上 ${ups.length}` : '向上', tone: 'up' })
    }
    return tones
  }
  const line = (e: ViewEdge, r: EdgeRoute, id = e.id): CheckLine => {
    const tones = tonesOf(e)
    const text = segmentsText(tones)
    const at = r.label ?? routeMidpoint(r)
    return {
      id,
      points: r.points,
      ...(r.curve ? { curve: r.curve } : {}),
      ...(text ? { label: { at, text, w: tonesWidth(tones) } } : {}),
      ends: [e.from, e.to],
    }
  }
  const out: CheckLine[] = []
  const outside: ViewEdge[] = []
  for (const e of view.edges) {
    const r = pv.edges.get(e.id)
    if (view.mode === 'layered') {
      if (r) out.push(line(e, r))
    } else if (!isOutsideEdge(view, e)) {
      if (r) out.push(line(e, r))
    } else if ([e.from, e.to].some(isActor) || fresh(e.id)) outside.push(e)
  }
  const isOut = (d: { from: string; to: string }) => d.from.startsWith('boundary:') || d.to.startsWith('boundary:')
  const shownDeps = lines.deps.filter(
    d => !isOut(d) || ((!d.from.startsWith('boundary:') || !d.to.startsWith('boundary:')) && d.violations > d.knownViolations),
  )
  const size = (d: (typeof shownDeps)[number]) => ({ w: labelWidth(segmentsText(depLineSegments(d))), h: 16 })
  const inner = routeOverlay(
    pv,
    shownDeps.filter(d => !isOut(d)).map(d => ({ id: d.id, from: d.from, to: d.to, label: size(d) })),
  )
  const outerDeps = shownDeps.filter(isOut)
  const sizes = new Map(outerDeps.map(d => [d.id, size(d)] as const))
  const routed =
    view.mode === 'layered'
      ? new Map<string, EdgeRoute>()
      : outsideRoutes(
          pv,
          [
            ...outside,
            ...outerDeps.map(d => ({
              id: d.id,
              kind: 'direct' as const,
              from: d.from,
              to: d.to,
              type: 'calls' as const,
              relationIds: [],
              mode: 'sync' as const,
            })),
          ],
          sizes,
          inner.size ? inner : undefined,
        )
  for (const e of outside) {
    const r = routed.get(e.id)
    if (r) out.push(line(e, r))
  }
  for (const d of shownDeps) {
    const r = routed.get(d.id) ?? inner.get(d.id)
    if (!r) continue
    const tones = depLineSegments(d)
    out.push({
      id: d.id,
      points: r.points,
      ...(r.curve ? { curve: r.curve } : {}),
      label: { at: r.label ?? routeMidpoint(r), text: segmentsText(tones), w: tonesWidth(tones) },
      ends: [d.from, d.to],
    })
  }
  // 与画布同：标签压到别的标签、节点或别的线时沿自己的线滑开（spreadLabels）
  const moved = spreadLabels(
    out.flatMap(l => (l.label ? [{ id: l.id, points: l.points, at: l.label.at, w: l.label.w ?? labelWidth(l.label.text) }] : [])),
    labelObstacles(pv),
    // 与画布同（审核 I3）：标签尽量不落在别的线上
    out.map(l => ({ id: l.id, points: l.points })),
  )
  return out.map(l => placedLabel(l, moved.get(l.id)))
}

/** facts 为 false 时按没有代码事实的布局量（设计版本、提交版本：只按交互边与允许边，不分层） */
export async function checkProject(
  id: string | Project,
  opts: { facts?: boolean; perspective?: Perspective } & ProjectSource = {},
): Promise<{ levels: LevelResult[]; total: Counts }> {
  const loaded = typeof id === 'string' ? loadProject(id, opts) : id
  const project = opts.facts === false ? { ...loaded, report: null } : loaded
  const levels: LevelResult[] = []
  for (const level of levelIds(project.index)) {
    const r = await checkLevel(project, level, opts.perspective)
    if (r) levels.push(r)
  }
  const total = countFindings(levels.flatMap(l => l.findings.map(f => ({ ...f, ids: [l.level, ...f.ids] }))))
  return { levels, total }
}

/**
 * L53：一个项目的三组计数（治理基线 clarity 的口径）——有代码事实的交互视角、没有代码事实的布局、结构视角。
 * 没有代码事实（源码读不到）时 facts 与 structure 不量，为 null。
 */
export async function measureClarity(project: Project): Promise<ClarityCounts> {
  const bare = (await checkProject(project, { facts: false })).total
  if (!project.report) return { facts: null, bare, structure: null }
  return {
    facts: (await checkProject(project)).total,
    bare,
    structure: (await checkProject(project, { perspective: 'structure' })).total,
  }
}

export { BAND }

/**
 * ADR-0091（2-2 验收）：某一层次聚焦一个带内模块时画布上的一幅（带到带的线变淡、不写标签，加上它的收束线）——与画布同一份布局、走线、标签口径。
 * bandColumns 按产品画布宽度给（1440×900 三栏全开时画布约 758，bandColumnsFor(758) = 7）
 */
export async function focusScene(project: Project, level: string, focus: string, bandColumns?: number): Promise<Scene> {
  const { index, report } = project
  const view = projectLevel(index, level)
  const tiers = layoutTiersOf(index, view, report)
  const pv = { ...(await layoutView(view, bandColumns ? { ...PRODUCT_LAYOUT, bandColumns } : PRODUCT_LAYOUT, tiers)), view }
  const { obstacles, frames, anchors } = obstaclesOf(pv, level === index.rootId)
  const merged = mergeBandEdges(pv)
  const quiet = merged.pv.view.edges.flatMap(e => {
    const r = merged.pv.edges.get(e.id)
    return r ? [{ id: e.id, points: r.points, ...(r.curve ? { curve: r.curve } : {}), ends: [e.from, e.to] as const }] : []
  })
  const band = view.nodes.find(n => n.id === focus)?.layerId
  // 与画布同：带到框外芯片的边界边只在聚焦带时画（L4），聚焦节点所在带的带对带淡线不画（审核 S1）
  const shown = quiet.filter(l => !l.ends.some(id => id.startsWith('boundary:')) && (!band || !l.ends.includes(band)))
  return { lines: [...shown, ...bundleLines(index, pv, focus)], obstacles, frames, anchors }
}
