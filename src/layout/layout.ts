/**
 * Layout：给 LevelView 算坐标与边的走线——入口与缓存；外部只经本文件引用（state.layout 的访问面）。
 * - rowLayout：普通层次按行（依赖深度 / 未归层）排布，自写的分层引擎（rowLayout.ts，L55、L56）；
 * - layered：分层总览按声明的层分带（layered.ts，O2、O3）；
 * - 手工走线与边界（routes.ts）、几何类型（geometry.ts）。
 * 第二十六轮（ADR-0081）：节点位置只由视图、行（rows.ts，C1）与每行个数决定；依赖线不进布局（L15 并集布局作废），
 * 事实态、对照态的依赖线在固定的节点上另行走线（overlay.ts，C2）；表面展开不再进布局（L20a② 作废）。
 * 结果按视图内容、行与列数缓存，同样的输入得到同样的输出。
 */
import type { LevelView } from '@/model'
import { DEFAULT_BAND_COLUMNS, layoutLayered } from './layered'
import { layoutRows } from './rowLayout'
import type { LayoutOptions, PositionedView } from './geometry'
import type { LayoutTiers } from './tiers'

export * from './geometry'
export {
  BAND,
  DEFAULT_BAND_COLUMNS,
  bandColumnsFor,
  bandShelfTop,
  bandTextBoxes,
  coreHandleBadges,
  gapHeight,
  gapTracks,
  layoutLayered,
  moreChipId,
} from './layered'
export {
  ACTOR_GAP,
  LABEL_SLOT,
  PARALLEL_GAP,
  edgeLabel,
  edgeWeight,
  handleBadge,
  handleLabel,
  type HandleBadge,
  isBoundaryEdge,
  compassOf,
  edgeRoute,
  labelWidth,
  outsideRoutes,
  isOutsideEdge,
  placeOutside,
  placeRims,
  type Compass,
  linkRoute,
  mechTags,
  nearPoints,
  parallelOffsets,
  placeActors,
  portFor,
  spreadEnds,
} from './routes'
export {
  EDGE_TAGS,
  MAX_TAGS,
  PILL_GAP,
  composeLabel,
  composePill,
  hasWarnTag,
  isWarnTag,
  pillWidth,
  tagText,
  type EdgeTag,
  type Pill,
  type PillSegment,
  type TagPart,
} from './labels'
export { FRAME_EDGE_PAD, FRAME_PAD, placeShelf } from './frame'
export { ROW, layoutRows } from './rowLayout'
export { LINE_BUDGET, budgetLine, type BudgetLine } from './budget'
export {
  placeTierLabels,
  tierBandLabel,
  tierGeometry,
  tierTextBoxes,
  LAYER_STATUS,
  layerStatusOf,
  type LayerStatus,
  type LayoutTiers,
  type TierGeometry,
} from './tiers'

const cache = new Map<string, PositionedView>()
const CACHE_LIMIT = 64

/** 布局算法的版本：行、端口、走线等规则改了就升，旧结果不再命中 */
export const LAYOUT_VERSION = 'L55-rows-1'

/**
 * L55、L57：缓存键只含决定节点位置与交互线走线的输入——视图（节点与交互边）、行（tiers）、每行个数（bandColumns）；
 * 依赖线、表面展开、端口记号都不进键（它们不进布局，C1）。
 */
export function cacheKey(view: LevelView, opts: LayoutOptions = {}, tiers?: LayoutTiers | null): string {
  return JSON.stringify([
    LAYOUT_VERSION,
    opts.bandColumns ?? DEFAULT_BAND_COLUMNS,
    view.mode,
    view.parentId,
    view.nodes.map(n => (n.actorKind ? `${n.id}:${n.actorKind}` : n.rim ? `${n.id}:${n.rim}` : n.id)),
    view.edges.map(e => [e.id, e.relationIds.length]),
    view.mode === 'layered' ? null : (tiers ?? null),
  ])
}

/**
 * C1：给层次视图布局。节点位置只由 view、行（rowsFor(view, tiers)）与 opts.bandColumns 决定；输入里没有依赖线（依赖线另由 routeOverlay 走线，C2）。
 * 三态切换时 view 与 tiers 不变，所以节点不动（V12 由构造保证）。结果的 view 是传入的视图。
 */
export async function layoutView(view: LevelView, opts: LayoutOptions = {}, tiers?: LayoutTiers | null): Promise<PositionedView> {
  const key = cacheKey(view, opts, tiers)
  const hit = cache.get(key)
  if (hit) return { ...hit, view }
  let result: PositionedView
  if (view.mode === 'layered') result = layoutLayered(view, opts)
  else if (view.nodes.length === 0) result = { view, nodes: new Map(), edges: new Map(), coreEdges: new Map() }
  else result = layoutRows(view, tiers ?? null, opts)
  result = { ...result, view }
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!)
  cache.set(key, result)
  return result
}

// C1：画布的行；C2：依赖线另行走线
export { ISOLATED_ROW, UNSTRATIFIED_ROW, depthRowId, isRowNode, rowsFor, type LayoutRow } from './rows'
export { routeOverlay, withOverlay, type OverlayLink, type OverlayLinks } from './overlay'

// 第二十一轮波 2：AI 新框的安放（DL-6）与折线取点（草图走线的标签位，DL-29），经本入口访问
export { placeNewBoxes, type Placement, type PlacementTier } from './placement'
export { pointAlong } from './routing'

// 草图布局（state.layout.sketch，ADR-0025）：草图画布的节点、直线边、引用列与框线（X22）与显示位置，经本入口访问
export {
  sketchScene,
  sketchPositions,
  projectSeed,
  bandRelative,
  straightEdge,
  bandAt,
  stratumAt,
  sketchStrata,
  stratumBandOf,
  UNSTRATIFIED,
  SKETCH_STRATUM,
  outsideCenter,
  referenceColumns,
  rootLayers,
  aggregateEdgeId,
  SKETCH_NODE,
  SKETCH_LAYER,
  SKETCH_BAND,
  SKETCH_PARALLEL_GAP,
  SKETCH_CANVAS_FALLBACK,
  canvasArea,
  SKETCH_CENTER_MIN_W,
  SKETCH_REF,
  SKETCH_COLUMN,
} from './sketch'
export type {
  SketchScene,
  SketchNode,
  SketchEdge,
  SketchNodeData,
  SketchEdgeData,
  SketchNodeKind,
  SketchSceneInput,
  SketchBand,
  SketchStratumBand,
  SketchColumn,
  SketchRect,
  SketchFrameKind,
} from './sketch'
