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

/** 过渡用，G 合入时删除：claim→'interaction'，contrast / fact→'structure'（还没迁到三态的画布代码据此照旧画） */
export function legacyModeOf(s: ViewState): 'interaction' | 'structure' {
  return lensOf(s) === 'claim' ? 'interaction' : 'structure'
}

/** 模块投影到本层的节点（同 K9、K10 的 nodeOf）；参与者不是依赖的端点 */
function nodeFor(index: ModelIndex, view: LevelView, id: string): string | null {
  if (!index.modules.has(id)) return null
  return nodeOf(index, view, new Set(view.nodes.map(n => n.id)), id)
}

/**
 * V12（第二十六轮修订，ADR-0083）：选中跟着三态映射——
 * 模块、参与者、文件、关系、视图边、束（pair）、端口、耦合、环、层在三态都有效，原样保留；
 * 依赖（`d:`）在对照、事实态有效；切到主张态映射到同一对节点同方向的交互边（关系类型声明顺序中的第一条），找不到则清空。
 * 返回 [新选中, 被清空的选中]。
 */
export function mapSelection(s: Selection | null, lens: Lens, ctx: TransitionContext): [Selection | null, Selection | undefined] {
  if (!s) return [null, undefined]
  if (lens !== 'claim' || s.kind !== 'dep') return [s, undefined]
  const { index, levelView: view } = ctx
  if (!view) return [null, s]
  const [from, to] = s.id.split('->')
  const a = nodeFor(index, view, from)
  const b = nodeFor(index, view, to)
  const edge = a && b && a !== b ? interactionEdgeBetween(view, a, b) : undefined
  return edge ? [{ kind: 'edge', id: edge }, undefined] : [null, s]
}

/**
 * V17：切三态；同一态或不可用的态无动作。不退出场景（LY-6a 修订：场景里切对照 / 事实，当前步仍是主语）、
 * 不清影响面查询（K15b 修订，index.ts 的 dropStaleQuery 不看三态）；选中按 V12 映射。进历史
 */
export function setLens(state: ViewState, ctx: TransitionContext, lens: Lens): TransitionResult {
  if (lens === lensOf(state)) return replace(state)
  if (lensAvailability(state, ctx.hasFacts ?? true)[lens]) return replace(state)
  const [selection, dropped] = mapSelection(state.selection, lens, ctx)
  return { state: { ...withLens(state, lens), selection }, history: 'push', ...(dropped ? { dropped } : {}) }
}
