/**
 * 画布场景（ADR-0013）：把带坐标的层次视图换成画布要画的节点与边——位置、类型、数据（选中、变淡、设计版本标记、回放态、
 * 选中突出的灰化）、类名、层级，以及回放中适应画布用的可见节点。纯函数，与 stageOverlay、stageDisplay 同属 Layout；
 * 画布组件只把结果写入 Vue Flow、把交互转成操作。规则见 docs/architecture/workbench.md §4。
 *   结构视角：聚焦对象（悬停优先、其次选中）不相邻的节点与边变淡；核心跨层边只在聚焦核心模块时出现（O4）；边界边只在聚焦其一端或被选中时出现（L4）。
 *   回放：舞台显示决定显隐与淡化（V5、V8、V9、V10）；回放叠加（P7、P10、P11、P15、F6）；选中步骤时其余走过的边与步骤序号变灰（R15、R16）。
 *   选中文件：归属模块在本层的投影节点加文件高亮（G14）。
 *   跳线（L11）：画出来的折线关系边之间的交叉处，水平段起一个半圆小桥；曲线与临时线不参与。
 *   代码事实（结构视角、开关开启，K9、Y4）：关系边标证实、含违规的边红色描边、未解释的交互与违规画成不参与布局的叠加线、本层环的节点标编号。
 *   演化（交互与结构视角、热度开启，J5）：节点的热度角标；时间耦合线第二十六轮撤到矩阵「共变」（ADR-0086）。
 *   结构视角（ADR-0031）：交互边换成结构边（L15、L16，canvas/structure.ts），节点不动（V12），角标换成指标、影响面与常显的环（L17、K15、Y4）。
 *   第八轮（ADR-0032）：结构边即束（L21）；选中束时反向高亮它承载的交互（L22）；交互视角选中交互时承载段叠加（L22），束内修饰不一致标「混合」（L23）。
 *   第二十六轮（ADR-0086）：画布减负——表面点阵、节点端口记号、把手角标、节点上的入出与表面 W、时间耦合线撤掉，元素级信息在输入输出与矩阵。
 * 本文件是入口，只组合各部分：共用派生 canvas/context.ts、节点 canvas/nodes.ts、边 canvas/edges.ts、对外类型 canvas/types.ts。
 */
import type { EditMarks } from './canvas/editMarks'
import type { CanvasNode as EditNode, RouteEdgeData as EditRouteData } from './canvas/types'
import { sceneContext, visibleIdsOf, type SceneContext } from './canvas/context'
import {
  assemblyEdges,
  carriedEdges,
  carrierEdges,
  editViewEdges,
  chipMarks,
  upMarks,
  futureMarks,
  contrastDepEdges,
  contrastDepShown,
  depEdges,
  factEdges,
  interactionEdges,
  overlayTags,
  overlayViewEdges,
  replayEdges,
  shownEdges,
} from './canvas/edges'
import { composeLabel } from './labels'
import { frameTitleBox } from './frame'
import { bandTextBoxes, isRootBands, labelWidth, outsideRoutes, routeOverlay, tierTextBoxes, type Box, type PositionedView } from './layout'
import { depLineSegments, segmentsText, spreadLabels, tonesWidth } from './canvas/contrast'
import { mergeBandEdges } from './canvas/bands'
import { hopRoutes } from './canvas/hops'
import { actorRoutes, bundleRoutes, sameBandRoutes } from './canvas/bundles'
import { moduleNodes, replayNodes } from './canvas/nodes'
import { tierNodes } from './canvas/tiers'
import { jumpsOf } from './routing'
import type { CanvasEdge, CanvasInput, CanvasScene } from './canvas/types'

export type {
  CanvasEdge,
  CanvasInput,
  CanvasLink,
  CanvasNode,
  CanvasNodeType,
  CanvasScene,
  DepEdgeKind,
  DepEdgeLook,
  StructureDisplayInput,
  DepViolation,
  EdgeArrow,
  FactState,
  NodeData,
  RouteEdgeData,
  StructureInput,
} from './canvas/types'
export { DEP_KIND_LABELS, DEP_TIER_LABELS, depWeight, violationLook } from './canvas/structure'
export { CHIP_SIDE_TEXT, chipCounts } from './canvas/nodes'
export { NODE_MARK_SLOTS, REST_MARKS, REST_PRIORITY, markShown, presentMarks, restMarks, type RestMark } from './canvas/marks'
export { EDGE_Z, overlayShown, overlayTags, routeMidpoint, THIRD_BOX, thirdBoxes, chainNo } from './canvas/edges'
export {
  contrastLines,
  contrastSegments,
  depLineSegments,
  chipSegments,
  segmentsText,
  contrastDepId,
  type ContrastLines,
  type EdgeContrast,
  type ContrastDepLine,
  type ChipContrast,
  type ContrastLook,
  type ContrastSegment,
  type ContrastTone,
  type WeakDetail,
} from './canvas/contrast'
export { EDGE_HOVER_Z, landsOn, withEdgeHover } from './canvas/hover'
// 审核 F2：束面板与画布同一份成员（DeskState 经入口取）
export { bundleRelations } from './canvas/bundles'
export { bundleDepKeys } from './canvas/structure'
export {
  EDGE_TAGS,
  MAX_TAGS,
  PILL_GAP,
  composeLabel,
  composePill,
  hasWarnTag,
  isWarnTag,
  labelWidth,
  pillWidth,
  type EdgeTag,
  type Pill,
  type PillSegment,
  type TagPart,
} from './labels'
export { JUMP_RADIUS } from './routing'
// C8（线 H，ADR-0089）：编辑层记号，经本入口访问
export {
  EDIT_BADGE,
  EDIT_STYLE,
  NO_EDIT_MARKS,
  editMarks,
  haloOf,
  previewRestratum,
  upwardHint,
  withAlwaysDrawn,
  type EditHalo,
  type EditMarks,
} from './canvas/editMarks'

export function canvasScene(input: CanvasInput): CanvasScene {
  if (!input.positioned) return { nodes: [], edges: [], visibleIds: null }
  // 原型 1 号（ADR-0087）：分层总览带到带每个方向一束（回放不合，舞台的落点按原视图边）
  const bands = input.stage ? null : mergeBandEdges(input.positioned)
  const ctx = sceneContext(input, bands?.pv ?? input.positioned, bands?.merged.size ? bands : null)
  // L11：画出来的框外边一起走线、分配轨道；边与步骤序号都用分配后的走线
  // L44：聚焦时画出的框外代码依赖叠加线与此刻的框外边一起分轨，标签按实际文字避让（静息态没有，框外边的走线不变）
  const overlays = overlayViewEdges(ctx)
  const sizes = new Map(
    (ctx.facts?.overlays ?? [])
      .filter(o => overlays.some(e => e.id === o.id))
      .map(o => [o.id, { w: labelWidth(composeLabel('', overlayTags(o))), h: 18 as number }] as const),
  )
  // 常显的（两端都在本层的）叠加线另行走线（C2 routeOverlay），框外边分轨时只占不动地避开它们
  const pv = ctx.pv
  const isOut = (o: { from: string; to: string }) => o.from.startsWith('boundary:') || o.to.startsWith('boundary:')
  // V22：对照态的依赖差异线——本层内的另行走线（routeOverlay，按实际标签估宽），框外的与此刻画出来的框外边一起分轨
  const cdeps = (ctx.contrast?.deps ?? []).filter(d => contrastDepShown(ctx, d))
  const cdepSize = (d: (typeof cdeps)[number]) => ({ w: labelWidth(segmentsText(depLineSegments(d))), h: 16 })
  for (const d of cdeps.filter(isOut)) sizes.set(d.id, cdepSize(d))
  const innerLinks = [
    ...(ctx.facts?.overlays ?? [])
      .filter(o => !isOut(o))
      .map(o => ({ id: o.id, from: o.from, to: o.to, label: sizes.get(o.id) ?? { w: labelWidth(composeLabel('', overlayTags(o))), h: 16 } })),
    ...cdeps.filter(d => !isOut(d)).map(d => ({ id: d.id, from: d.from, to: d.to, label: cdepSize(d) })),
  ]
  const inner = innerLinks.length ? routeOverlay(pv, innerLinks) : new Map()
  const outer = cdeps
    .filter(isOut)
    .map(d => ({ id: d.id, kind: 'direct' as const, from: d.from, to: d.to, type: 'calls' as const, relationIds: [], mode: 'sync' as const }))
  // ADR-0091：收束的束与散开的逐条线同一个走线器（routeOverlay：两端所在的带以外的带是障碍，束绕开中间的层，D4）
  ctx.hopRoutes = hopRoutes(pv, [...ctx.visibleCoreEdges, ...ctx.hopEdges, ...(ctx.bundles?.edges ?? [])])
  // L72：跨层的束与单根走专用走线（直达相邻层、隔行沿框内侧左沿绕行）
  if (ctx.bundles) {
    const list = ctx.bundles.edges.map(e => ({ ...e, ...ctx.bundles!.of.get(e.id)!, spread: ctx.bundles!.spread.has(e.id) }))
    for (const [id, r] of [...bundleRoutes(pv, list), ...sameBandRoutes(pv, list), ...actorRoutes(pv, list)]) ctx.hopRoutes.set(id, r)
  }
  ctx.routes = ctx.structure ? ctx.structure.routes : outsideRoutes(pv, [...shownEdges(ctx), ...overlays, ...outer], sizes, inner.size ? inner : undefined)
  for (const [id, r] of inner) if (!ctx.routes.has(id)) ctx.routes.set(id, r)
  const nodes = input.index ? [...tierNodes(ctx), ...moduleNodes(ctx, input.index), ...replayNodes(ctx)] : []
  // 回放叠加只在回放；代码事实与组装叠加只在交互视角；结构边只在结构视角；演化叠加在交互与结构视角（共享通道）
  const edges = [
    ...interactionEdges(ctx),
    ...editViewEdges(ctx),
    ...depEdges(ctx),
    ...contrastDepEdges(ctx),
    ...carriedEdges(ctx),
    ...carrierEdges(ctx),
    ...chipMarks(ctx),
    ...upMarks(ctx),
    ...futureMarks(ctx),
    ...replayEdges(ctx),
    ...factEdges(ctx),
    ...assemblyEdges(ctx),
  ].filter((e): e is CanvasEdge => e !== null)
  const sc = ctx.structure
  if (input.edit) withEditMarks(input.edit, nodes, edges)
  return {
    nodes,
    // 回放：步号跟着线不动，只让承载链的段标签避开步号与别的标签（审核 A13：场景切事实 / 对照态时「① 调用 … 」被步号盖住）
    edges: withJumps(
      ctx.st
        ? withSpreadLabels(edges, pv, false, { chainOnly: true, extra: stepBoxes(nodes) })
        : withSpreadLabels(edges, pv, !!ctx.structure, { extra: badgeBoxes(nodes) }),
    ),
    visibleIds: visibleIdsOf(ctx.display),
    ...hoverEdgesOf(ctx, edges),
    ...(sc
      ? {
          structure: {
            valueHidden: sc.valueHidden,
            coveredHidden: sc.coveredHidden,
            note: sc.note ?? emptyLayerNote(ctx, edges),
          },
        }
      : {}),
  }
}

/**
 * 审核 I4（04 的 11-⑦③）：事实态本层画布上一条子模块之间的依赖线都没有时说一句，别让空图被读成「没有依赖」——依赖在哪（到上级、带内直连、到框外芯片）
 */
function emptyLayerNote(ctx: SceneContext, edges: readonly CanvasEdge[]): string | null {
  const s = ctx.input.structure
  if (!s?.view?.facts || !s.report || !ctx.input.index) return null
  const chip = (id: string) => id.startsWith('boundary:') || ctx.pv.view.nodes.some(n => n.id === id && n.role === 'actor')
  if (s.view.bundles.some(b => !chip(b.from) && !chip(b.to))) return null
  // 选中依赖时临时画出的当前线也算（不再是空图）
  if (edges.some(e => e.type === 'dep' && !chip(e.source) && !chip(e.target))) return null
  const up = edges.find(e => e.data.mark?.kind === 'up')
  const upN = up?.data.mark?.kind === 'up' ? up.data.mark.deps.length : 0
  const where = [upN ? `到上级 ${upN} 条在框上沿` : '', '带内直连在「条未画」', '到框外的选中模块看'].filter(Boolean).join('，')
  return `子模块之间没有画出的依赖线，不是没有依赖：${where}`
}

/**
 * 标签避让的障碍（V21；审核 I3）：节点（带除外——线从带里穿过）、带的文字区（标签列、「可依赖」列、根层上沿一行）、环带的字样与框标题；
 * 画布与 L30 量具同一份
 */
export function labelObstacles(pv: PositionedView): Box[] {
  const bands = new Map((pv.view.bands ?? []).map(b => [b.layerId, b] as const))
  const root = isRootBands(pv.view)
  return [
    ...[...pv.nodes].flatMap(([id, box]) => {
      const band = bands.get(id)
      return band ? bandTextBoxes(box, !!(band.shelf?.length || band.hiddenCount), root) : [box]
    }),
    ...tierTextBoxes(pv.tiers),
    // 审核 G11：框标题（与走线、L30 量具同一个 frameTitleBox）
    ...(frameTitleBox(pv) ? [frameTitleBox(pv)!] : []),
  ]
}

/**
 * V21⑱：二级图悬停落到的画布边——联动目标的 ID（视图边、合成的束、一跳），另按两端认出同一对节点之间画着的其他线
 * （事实态的依赖束、对照态的依赖差异线）；记号、承载链段、变淡的不算
 */
function hoverEdgesOf(ctx: SceneContext, edges: readonly CanvasEdge[]): Pick<CanvasScene, 'hoverEdges'> {
  const pairs = new Set(ctx.input.link?.hover?.pairs ?? [])
  if (ctx.st || (!pairs.size && !ctx.hoverEdgeIds.size)) return {}
  const hit = edges.filter(
    e => e.type !== 'mark' && !e.data.mark && e.data.temp !== 'chain' && (ctx.hoverEdgeIds.has(e.id) || pairs.has(`${e.source}=>${e.target}`)),
  )
  return hit.length ? { hoverEdges: hit.map(e => e.id) } : {}
}

/**
 * V21：标签压到别的标签、节点或线头的箭头时沿自己的线滑开（spreadLabels，与 L30 对照场景同一份）——对照态的标签比布局留的槽长；
 * 主张态聚焦时的一跳线与事实态的依赖束（标签由另行走线给出）同样适用（验收 b03、b12b，2026-11-20）。回放不动（步号跟着线）
 */
/** 回放的步号徽标（画在线上的节点）占的位置——承载链标签避开它们 */
/** 审核 S17（ADR-0091 L69）：收束时节点右上角的 ×n 徽标（BundleCount：右上外凸约 9 px、宽随数字）——束与散开的标签避开它们 */
function badgeBoxes(nodes: readonly { data: { bundleCount?: number }; position: { x: number; y: number }; width?: unknown }[]): Box[] {
  return nodes.flatMap(n => {
    const c = n.data.bundleCount
    const w = typeof n.width === 'number' ? n.width : 0
    if (!c || !w) return []
    const bw = 14 + String(c).length * 7
    return [{ x: n.position.x + w + 6 - bw, y: n.position.y - 9, w: bw, h: 16 }]
  })
}

function stepBoxes(nodes: readonly { type?: string; position: { x: number; y: number } }[]): Box[] {
  return nodes.filter(n => n.type === 'step').map(n => ({ x: n.position.x - 12, y: n.position.y - 12, w: 24, h: 24 }))
}

function withSpreadLabels(
  edges: CanvasEdge[],
  pv: PositionedView,
  arrowTips: boolean,
  opts: { chainOnly?: boolean; extra?: readonly Box[] } = {},
): CanvasEdge[] {
  const slots = edges.flatMap(e => {
    const d = e.data
    if (e.type === 'mark' || d.mark || !d.label || !d.route.label || d.dim || (opts.chainOnly && d.temp !== 'chain')) return []
    const w = tonesWidth(d.tones ?? [{ text: d.label }])
    // 审核 I3：承载链的段标签是主语，先放，别的标签让它；L79 例外（终审 R-21）：选中的线的标签同样先放、硬放不收、占位，后放的让开
    return [{ id: e.id, points: d.route.points, at: d.route.label, w, rank: d.temp === 'chain' || d.selected ? 0 : 1 }]
  })
  // 审核 I3：标签尽量不落在别的线上（被盖住第一个字）
  const lines = edges.flatMap(e =>
    e.type === 'mark' || e.data.mark || e.data.dim || !e.data.route.points.length ? [] : [{ id: e.id, points: e.data.route.points }],
  )
  // 事实态：线头的箭头也避开（依赖束的标签由另行走线给出，常落在线头；验收 b12b）——每条画出来的线两端各一个 14 px 的小方块
  const tips = (arrowTips ? edges : []).flatMap(e => {
    const pts = e.type === 'mark' || e.data.dim ? [] : e.data.route.points
    // 线头（箭头）与线尾（组装的实心菱形等起点记号）
    return pts.length ? [pts[pts.length - 1], pts[0]].map(p => ({ x: p.x - 7, y: p.y - 7, w: 14, h: 14 })) : []
  })
  const obstacles = [...labelObstacles(pv), ...tips, ...(opts.extra ?? [])]
  const moved = spreadLabels(slots, obstacles, opts.chainOnly ? [] : lines)
  // 原型 12 号⑤：芯片聚合的标签压到线的标签时，挪到芯片背离本框的一侧
  const boxes = slots
    .filter(s => !moved.get(s.id)?.folded)
    .map(s => {
      const at = moved.get(s.id) ?? s.at
      return { x: at.x - s.w / 2, y: at.y - 8, w: s.w, h: 16 }
    })
  const hits = (r: { x: number; y: number; w: number; h: number }) =>
    boxes.some(b => r.x < b.x + b.w + 2 && b.x < r.x + r.w + 2 && r.y < b.y + b.h + 2 && b.y < r.y + r.h + 2)
  const chipAt = new Map<string, { x: number; y: number }>()
  for (const e of edges) {
    const mk = e.data.mark
    if (mk?.kind !== 'chip') continue
    const w = tonesWidth(e.data.tones ?? [])
    if (!hits({ x: mk.at.x - w / 2, y: mk.at.y - 8, w, h: 16 })) continue
    const box = pv.nodes.get(e.source)
    if (!box) continue
    const flip =
      mk.at.y < box.y
        ? { x: mk.at.x, y: box.y + box.h + 14 }
        : mk.at.y > box.y + box.h
          ? { x: mk.at.x, y: box.y - 14 }
          : { x: box.x + box.w + 10 + w / 2, y: mk.at.y }
    chipAt.set(e.id, flip)
  }
  if (!moved.size && !chipAt.size) return edges
  return edges.map(e => {
    const m = moved.get(e.id)
    if (m) {
      const { folded, ...at } = m
      return { ...e, data: { ...e.data, route: { ...e.data.route, label: at }, ...(folded ? { labelFolded: folded } : {}) } }
    }
    const c = chipAt.get(e.id)
    const mk = e.data.mark
    return c && mk?.kind === 'chip' ? { ...e, data: { ...e.data, mark: { ...mk, at: c } } } : e
  })
}

/** L11：只在画出来的折线关系边之间算交叉（隐藏的边界边、舞台隐藏的边本就不在这里） */
function withJumps(edges: CanvasEdge[]): CanvasEdge[] {
  const lines = edges
    .filter(e => !e.data.route.curve && !e.data.temp)
    .map(e => ({ id: e.id, points: e.data.route.points, pair: [e.source, e.target].sort().join('|') }))
  const jumps = jumpsOf(lines)
  return jumps.size ? edges.map(e => (jumps.has(e.id) ? { ...e, data: { ...e.data, jumps: jumps.get(e.id) } } : e)) : edges
}

/** C8、X56、X59（线 H，ADR-0089）：草图的编辑层记号写进节点与边的数据——晕与徽标（新 / 改 / 移）、边的晕与「含换带 N」；不改线色 */
function withEditMarks(marks: EditMarks, nodes: EditNode[], edges: CanvasEdge[]): void {
  for (const n of nodes) {
    const h = marks.halo.get(n.id)
    if (h) n.data = { ...n.data, edit: { halo: h, badge: marks.badges.get(n.id) ?? '' } } as typeof n.data
  }
  for (const e of edges) {
    const d = e.data as EditRouteData | undefined
    const id = d?.edge?.id
    if (!d || !id) continue
    const h = marks.halo.get(id) ?? d.edge.relationIds.map(r => marks.relations.get(r)).find(Boolean)
    const note = marks.notes.get(id)
    if (h || note) e.data = { ...d, ...(h ? { editHalo: h } : {}), ...(note ? { editNote: note } : {}) }
  }
}
