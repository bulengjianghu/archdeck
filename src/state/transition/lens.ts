/**
 * 画布三态（V17，ADR-0083；取代 LY-6 的两视角与 K9 的事实叠加开关）：主张 | 对照 | 事实。
 * 切态只换线：层次、视图节点、分级与折叠、临时展开都不在这里改（节点不动，V12）；不退出场景（LY-6a 修订）、不清影响面查询（K15b 修订）；
 * 选中按 V12 映射。草图与没有代码事实的版本只有主张（lensAvailability）。纯函数。
 */
import { interactionEdgeBetween, nodeOf, type LevelView, type ModelIndex } from '@/model'
import type { Lens, Selection, TransitionContext, TransitionResult, ViewState } from './types'

const replace = (state: ViewState): TransitionResult => ({ state, history: 'replace' })

/** V17：草图里对照、事实不可用的原因 */
export const LENS_REASON_SKETCH = '草图没有代码事实'
/** V17：没有代码事实的版本（设计版本、历史提交）里对照、事实不可用的原因 */
export const LENS_REASON_NO_FACTS = '这个版本不对应当前代码，没有代码事实'

/** 缺省为主张，只存对照 / 事实（URL 也只写 v=c / v=f） */
export function withLens(state: ViewState, lens: Lens): ViewState {
  const { lens: _old, ...rest } = state
  return lens === 'claim' ? rest : { ...rest, lens }
}

/** V17：生效的三态——草图（editing 非空）强制主张 */
export const lensOf = (s: ViewState): Lens => (s.editing ? 'claim' : (s.lens ?? 'claim'))

/** V17：三态各自是否可用（null = 可用，否则为不可用的原因）；主张总可用 */
export function lensAvailability(s: ViewState, hasFacts: boolean): Record<Lens, string | null> {
  const reason = s.editing ? LENS_REASON_SKETCH : hasFacts ? null : LENS_REASON_NO_FACTS
  return { claim: null, contrast: reason, fact: reason }
}

/** 模块投影到本层的节点（同 K9、K10 的 nodeOf）；参与者不是依赖的端点 */
function nodeFor(index: ModelIndex, view: LevelView, id: string): string | null {
  if (!index.modules.has(id)) return null
  return nodeOf(index, view, new Set(view.nodes.map(n => n.id)), id)
}

/**
 * CV-5（ADR-0096 决策 5，修正 0083 决策 3 / V12）：切到「关」（主张）时，被清空的依赖为什么没有落点——
 * same-node：两端在本层折进了同一个节点；off-level：有一端不在本层（或还没有本层的视图）。
 */
export type DropReason = 'same-node' | 'off-level'

/**
 * V12 / CV-5：选中跟着画法映射——
 * 模块、参与者、文件、关系、视图边、束（pair）、端口、耦合、环、层在三态都有效，原样保留；
 * 依赖（`d:`）在对照、只看依赖有效；切到「关」时：
 *   ① 两端投影到本层两个不同节点、有同方向的交互边 → 选中那条边（关系类型声明顺序中的第一条，照旧）；
 *   ② 有两个不同节点、没有交互边 → 选中这对模块 `b:<a>=><b>`（方向同依赖），「只有代码依赖、没有交互」也能接着查；
 *   ③ 两端折进同一节点 → 清空（same-node）；④ 一端不在本层 → 清空（off-level）。
 * 返回 [新选中, 被清空的选中, 原因]。
 */
export function mapSelection(s: Selection | null, lens: Lens, ctx: TransitionContext): [Selection | null, Selection | undefined, DropReason | undefined] {
  if (!s) return [null, undefined, undefined]
  if (lens !== 'claim' || s.kind !== 'dep') return [s, undefined, undefined]
  const { index, levelView: view } = ctx
  if (!view) return [null, s, 'off-level']
  const [from, to] = s.id.split('->')
  const a = nodeFor(index, view, from)
  const b = nodeFor(index, view, to)
  if (!a || !b) return [null, s, 'off-level']
  if (a === b) return [null, s, 'same-node']
  const edge = interactionEdgeBetween(view, a, b)
  return [edge ? { kind: 'edge', id: edge } : { kind: 'pair', id: `${a}=>${b}` }, undefined, undefined]
}

/**
 * V17 / CV-1：切画法；同一态或不可用的态无动作。不退出场景（LY-6a 修订：场景里切对照 / 事实，当前步仍是主语）、
 * 不清影响面查询（K15b 修订，index.ts 的 dropStaleQuery 不看三态）；选中按 V12 / CV-5 映射。进历史。
 * CV-9：给了 select 时切态并选中它（静息差异提示「对照 ›」停在第 1 处），同一步进历史；select 不映射。
 */
export function setLens(state: ViewState, ctx: TransitionContext, lens: Lens, select?: Selection): TransitionResult {
  if (lens === lensOf(state) && !select) return replace(state)
  if (lensAvailability(state, ctx.hasFacts ?? true)[lens]) return replace(state)
  if (select) return { state: { ...withLens(state, lens), selection: select }, history: 'push' }
  const [selection, dropped, droppedReason] = mapSelection(state.selection, lens, ctx)
  return { state: { ...withLens(state, lens), selection }, history: 'push', ...(dropped ? { dropped, droppedReason } : {}) }
}
