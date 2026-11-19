/**
 * 视角与选中（V2–V4、V7；LY-6，ADR-0064）：由视图状态推出，不另存字段（ADR-0012）。
 *   视角 = 结构 / 交互（回放与草图画布下都是交互）；回放 = 交互视角 + playback（选中一个场景）
 *   选中 = selection ≠ null ? selection
 *          回放中：frameId ≠ null ? 步骤(frameId) : 场景
 *          否则：无（主语为当前父模块，LY-7a）
 * 选中是唯一的主语；步骤与场景不存进 selection，「选中的步骤就是进度所在的一步」（V7）由表示本身保证。
 */
import { coupleEnds, lanesOf, type LevelView, type ModelIndex, type ReturnPairs, type ScenarioLevelView, type SequenceModel } from '@/model'
import { legacyModeOf } from './lens'
import { pairEnds, portOwner } from './targets'
import type { Selection, TransitionResult, ViewState } from './types'

/** 过渡用（G 合入时删除）：旧画布代码的两视角——三态经 legacyModeOf 折成结构 / 交互 */
export type Viewpoint = 'structure' | 'interaction'

/** 选中的对象：显式选中，或回放中进度所在的步骤 / 场景 */
export type Selected = Selection | { kind: 'step'; id: string } | { kind: 'scenario'; id: string }

/**
 * 过渡用（G 合入时删除）：旧画布代码的视角——回放中、草图画布（X7a）下仍按交互画（画法由 G 改），其余按 legacyModeOf（主张 = 交互，对照 / 事实 = 结构）。
 * 三态本身由 lensOf 给出，回放中切对照 / 事实不退出场景（V17、LY-6a 修订）
 */
export const viewpointOf = (state: ViewState): Viewpoint => (state.playback || state.editing ? 'interaction' : legacyModeOf(state))

/** LY-7：主语——选中的对象；系统（根层无选中） */
export type Subject = Selected | { kind: 'system' }

/**
 * LY-7、LY-7a：主语 = 选中（含回放中进度所在的步骤 / 场景，V7）；没有时为当前层次的父模块，根层即系统。
 * 视图区每个视图标签的内容都是（主语, 标签类型）的纯函数。
 */
export function subjectOf(state: ViewState, rootId: string): Subject {
  const s = selectedOf(state)
  if (s) return s
  return !state.levelId || state.levelId === rootId ? { kind: 'system' } : { kind: 'module', id: state.levelId }
}

/** V2、V7：选中的对象；null = 结构 / 交互视角无选中（面板显示当前父模块，N13） */
export function selectedOf(state: ViewState): Selected | null {
  if (state.selection) return state.selection
  const pb = state.playback
  if (!pb) return null
  return pb.frameId ? { kind: 'step', id: pb.frameId } : { kind: 'scenario', id: pb.scenarioId }
}

/** 选中突出的输入：当前层次的视图、回放路径的本层投影、时序模型、调用返回配对、选中文件的归属模块 */
export interface EmphasisContext {
  index: ModelIndex
  levelView: LevelView | null
  scenarioView: ScenarioLevelView | null
  sequence: SequenceModel | null
  pairs: ReturnPairs | null
  fileOwners: readonly string[]
}

export interface Emphasis {
  /** 选中的步骤所在的可见消息（选中样式）；选中的不是步骤、或它在本层不可见时为 null */
  selected: number | null
  /**
   * R15a（负责人 2026-11-08 走查）：进度所在的可见消息——不论主语是什么都保留当前步骤的样式（选中步骤时等于 selected）；
   * 在开头或本层不可见时为 null
   */
  current: number | null
  /** R16a：主语是模块等（突出泳道）时，它参与的可见消息（一端在突出的泳道上）；其余消息变淡 */
  involved: ReadonlySet<number>
  /** 与选中步骤配对的调用 / 返回（F7）所在的可见消息（浅色「配对」标记） */
  paired: ReadonlySet<number>
  /** 突出的泳道（视图节点 ID） */
  lanes: ReadonlySet<string>
}

const NONE: Emphasis = { selected: null, current: null, paired: new Set(), lanes: new Set(), involved: new Set() }

/**
 * R15、R16：选中突出——结构 / 交互视角为 null。进度所在的消息（current）始终保留当前步骤的样式（R15a）。
 * 选中步骤：它所在的可见消息（即 current）+ 配对帧所在的可见消息（本层不可见时都没有）；
 * 选中模块 / 文件（归属模块）/ 关系（两端）/ 视图边（两端）/ 参与者：突出泳道（lanesOf）与它们参与的消息（R16a），其余消息变淡；选中场景：不突出。
 */
export function emphasisOf(state: ViewState, ctx: EmphasisContext): Emphasis | null {
  const pb = state.playback
  if (!pb) return null
  const s = selectedOf(state)
  const { index, scenarioView: view, sequence } = ctx
  const progress = pb.frameId ? (view?.messageOf.get(pb.frameId) ?? null) : null
  if (s?.kind === 'step') {
    const current = view?.messageOf.get(s.id)
    if (!view || current === undefined) return NONE
    const paired = new Set<number>()
    for (const f of view.messages[current].frameIds) {
      const pair = ctx.pairs?.get(f)
      const m = pair === undefined ? undefined : view.messageOf.get(pair)
      if (m !== undefined && m !== current) paired.add(m)
    }
    return { selected: current, current, paired, lanes: new Set(), involved: new Set() }
  }
  if (!s || s.kind === 'scenario' || !sequence) return { ...NONE, current: progress }
  const lanes = new Set<string>()
  const add = (id: string) => lanesOf(index, sequence, state.levelId, id).forEach(n => lanes.add(n))
  switch (s.kind) {
    case 'module':
    case 'actor':
      add(s.id)
      break
    case 'file':
      ctx.fileOwners.forEach(add)
      break
    case 'relation': {
      const r = index.relations.get(s.id)
      if (r) [r.from, r.to].forEach(add)
      break
    }
    case 'dep':
      s.id.split('->').forEach(add)
      break
    // J7：耦合线按选中关系的方式突出两端泳道
    case 'couple':
      coupleEnds(s.id)?.forEach(add)
      break
    // L13：端口按定义模块突出泳道（V18：伪端口取键里的模块）
    case 'port': {
      const owner = portOwner(index, s.id)
      if (owner) add(owner)
      break
    }
    // V18：束按两端视图节点的模块突出泳道
    case 'pair': {
      const lv = ctx.levelView
      for (const n of pairEnds(s.id) ?? []) add(lv?.nodes.find(x => x.id === n)?.moduleId ?? n)
      break
    }
    case 'edge': {
      // 视图边的两端是视图节点：模块节点（含边界节点、带）按其模块取泳道，参与者节点即其泳道
      const lv = ctx.levelView
      const e = [...(lv?.edges ?? []), ...(lv?.coreEdges ?? []), ...(lv?.shelfEdges ?? [])].find(x => x.id === s.id)
      if (e) for (const n of [e.from, e.to]) add(lv?.nodes.find(x => x.id === n)?.moduleId ?? n)
      break
    }
  }
  const involved = new Set<number>()
  if (lanes.size) for (const m of sequence.messages) if (m.pathIndex !== undefined && (lanes.has(m.from) || lanes.has(m.to))) involved.add(m.pathIndex)
  return { selected: null, current: progress, paired: new Set(), lanes, involved }
}

/**
 * V3：下钻作为「指向」：回放中选中被下钻的模块（结构 / 交互视角按 N2 清空选中）。
 * 其余导航（选中、跳转、定位、返回上级）本身就设定了选中，无需改写。
 */
export function asPointing(before: ViewState, result: TransitionResult, drilled: string): TransitionResult {
  if (!before.playback || result.state === before || result.state.levelId !== drilled) return result
  return { ...result, state: { ...result.state, selection: { kind: 'module', id: drilled } } }
}
