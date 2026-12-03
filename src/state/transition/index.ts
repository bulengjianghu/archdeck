/**
 * 视图状态转移：会话规则的唯一入口（docs/architecture/view-state.md §3）。
 * 纯函数，不依赖 Vue、路由；非法动作返回原状态。
 */
import * as nav from './navigation'
import * as pb from './playback'
import { asPointing } from './selected'
import { restore } from './url'
import * as edit from './edit'
import { setLens } from './lens'
import type { TransitionContext, TransitionResult, ViewAction, ViewState } from './types'

export * from './types'
export { selectionExists, keyIntent, lensFollowing, defaultLensOf } from './navigation'
export { encodeSelection, decodeSelection, encodeView, sameQuery, decodeLens } from './url'
export { subjectOf, selectedOf, emphasisOf } from './selected'
export { leaveGuard, isEditing } from './edit'
export { mapSelection, withLens, lensOf, lensAvailability, LENS_REASON_SKETCH, LENS_REASON_NO_FACTS } from './lens'
export {
  targetsOf,
  linkTargets,
  type LinkTargets,
  pairKey,
  pairEnds,
  pairInView,
  bodyNodeKey,
  bodyPortKey,
  sourcePortKey,
  parsePort,
  portOwner,
  stepHover,
  type PortRef,
} from './targets'
export * from './workspace'
export { parseTaskLink, taskQuery, isRef, TASK_QUERY_KEYS, type TaskLink, type TaskSketchRef } from './taskLink'
// 编辑会话规则（sketch-editor2 血缘 l1：EditSession 的类型与纯转移、AI 回合与三种撤回）
export * from './session'
export * from './rounds'
export type { Subject, Selected, Emphasis, EmphasisContext } from './selected'

export function transition(state: ViewState, action: ViewAction, ctx: TransitionContext): TransitionResult {
  const r = step(state, action, ctx)
  return { ...r, state: dropStaleQuery(state, r.state) }
}

const sameSelection = (a: ViewState['selection'], b: ViewState['selection']) => a?.kind === b?.kind && a?.id === b?.id

/**
 * K15b、S2-1（ADR-0037；第二十六轮修订，ADR-0083）：影响面查询是一次性的——选中（种类或 ID）变了、进出场景即回到「不看」；
 * 切三态不清（影响面看交互还是依赖跟随当前态）。任何动作之后统一判定，不靠各处记得清
 */
function dropStaleQuery(prev: ViewState, next: ViewState): ViewState {
  if (!next.impactQuery) return next
  if (sameSelection(prev.selection, next.selection) && !prev.playback === !next.playback) return next
  return { ...next, impactQuery: null }
}

/** K15b（第二十六轮修订）：三态都可设，选中模块时生效；草图里不可设；与当前相同时不变 */
function queryImpact(state: ViewState, query: ViewState['impactQuery']): TransitionResult {
  const cur = state.impactQuery ?? null
  if (query && (state.editing || state.selection?.kind !== 'module')) return { state, history: 'replace' }
  if (cur?.mode === query?.mode && !!cur?.types === !!query?.types) return { state, history: 'replace' }
  return { state: { ...state, impactQuery: query }, history: 'replace' }
}

function step(state: ViewState, action: ViewAction, ctx: TransitionContext): TransitionResult {
  const { index } = ctx
  // X7a：草图画布下打开场景、选中文件、代码事实与演化叠加、模型画布的层次导航为无效动作
  if (edit.blocked(state, action)) return { state, history: 'replace' }
  switch (action.type) {
    case 'enterEdit':
      return edit.enterEdit(state, ctx, action.target, action.level)
    case 'exitEdit':
      return edit.exitEdit(state)
    case 'edited':
      return edit.edited(state, index, action.effects, action.previousPath, action.level)
    case 'openSketch':
      return edit.openSketch(state, index, action.level)
    case 'restore':
      return restore(state, ctx, action.query)
    case 'reloaded': {
      const r = nav.reloaded(state, index, action.previousPath)
      return { ...r, state: pb.reloadedPlayback(r.state, ctx) }
    }
    // 导航即「指向」：回放中同样设定选中；下钻选中被下钻的模块（V3）
    case 'drill':
      return asPointing(state, nav.drill(state, index, action.id), action.id)
    case 'goTo':
      return nav.goTo(state, index, action.id, action.select)
    case 'goUp':
      return nav.goUp(state, index)
    case 'select':
      return nav.select(state, action.selection)
    case 'revealRelation':
      return nav.revealRelation(state, index, action.id)
    case 'revealModule':
      return nav.revealModule(state, index, action.id)
    case 'setLens':
      return setLens(state, ctx, action.lens, action.select)
    case 'openScenario':
      return pb.openScenario(state, ctx, action.id)
    case 'closeScenario':
      return pb.closeScenario(state)
    case 'next':
      return pb.next(state, ctx)
    case 'prev':
      return pb.prev(state, ctx)
    case 'seek':
      return pb.seek(state, ctx, action.frameId)
    case 'chooseBranch':
      return pb.chooseBranch(state, ctx, action.pointId, action.option)
    // V19：统一悬停——同一对象不变；只是预览，不进历史
    case 'hover':
      return { state: sameSelection(state.hover, action.target) ? state : { ...state, hover: action.target }, history: 'replace' }
    case 'queryImpact':
      return queryImpact(state, action.query)
    // IA-87、IA-88：透镜只换地址（不进历史）；对比基线进历史（E1：是一次「去看」）
    case 'setPrincipleLens':
      return (state.plens ?? null) === action.anchor ? { state, history: 'replace' } : { state: { ...state, plens: action.anchor }, history: 'replace' }
    case 'setCompare':
      return (state.cmp ?? null) === action.base ? { state, history: 'replace' } : { state: { ...state, cmp: action.base }, history: 'push' }
    case 'toggle':
      return nav.toggle(state, index, action.patch)
  }
}
