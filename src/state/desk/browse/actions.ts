/**
 * 浏览组的写入口：dispatch 与操作（state.desk.browse.actions，docs/architecture/view-state.md §2）。
 * - 持有视图状态（ViewState，一个值），dispatch(action) 是它唯一的赋值处：新值由视图状态转移（state.transition）算出；
 * - 对外的操作都只是构造一个动作并 dispatch；层次变化时递增 levelVersion（画布据此适应）；
 * - 地址的投影交给注入的回调（路由同步），本组不引用同步适配器；
 * - 重新加载后先让编辑中的草图认出刚保存的版本或标为已过时（onReloaded），把它给出的索引交给协调者，再 dispatch(reloaded)。
 * 转移要的上下文（回放计划、层次视图、本层帧投影、能否编辑、结构边）由协调者接线、在 dispatch 时读取。
 */
import { shallowRef, ref, type Ref, type ShallowRef } from 'vue'
import type { ModelIndex } from '@/model'
import {
  keyIntent,
  transition,
  type ImpactQuery,
  type Selection,
  type Toggles,
  type Lens,
  type TransitionContext,
  type ViewAction,
  type ViewState,
} from '../../transition'
import type { EditGroup } from '../edit'

export interface ActionInputs {
  /** 初始视图状态 */
  initial: ViewState
  /** DeskState 当前要显示的索引（读到的或编辑态下设计的索引） */
  index: Readonly<Ref<ModelIndex | null>>
  /** 转移的上下文（索引之外），dispatch 时读取 */
  context: () => Omit<TransitionContext, 'index'>
  /** 状态变了：投影到地址（路由同步，history 由转移结果标注） */
  project: (next: ViewState, index: ModelIndex, history: 'push' | 'replace') => void
  /** F6e、F6f：当前的分支选择（选分支后数被丢弃的） */
  choices: () => ReadonlyMap<string, number>
  /** 编辑中的草图：重新加载后由它认出刚保存的或标为已过时，并给出要显示的索引 */
  edit: () => Pick<EditGroup, 'onReloaded'>
  /** 把要显示的索引交给协调者 */
  show: (index: ModelIndex | null) => void
}

export function createActions(i: ActionInputs) {
  const state: ShallowRef<ViewState> = shallowRef(i.initial)
  /** V12：最近一次三态切换映射不过去而清空的选中（面板说明原因）；下一次改变状态的动作即收回 */
  const droppedSelection = shallowRef<Selection | null>(null)
  /** CV-5：被清空的原因（same-node / off-level） */
  const droppedReason = shallowRef<'same-node' | 'off-level' | null>(null)
  /** 每次层次切换递增，界面据此决定是否适应画布 */
  const levelVersion = ref(0)

  /** 唯一写入口：返回状态是否改变 */
  function dispatch(action: ViewAction): boolean {
    const idx = i.index.value
    if (!idx) return false
    const prev = state.value
    const { state: next, history, dropped, droppedReason: why } = transition(prev, action, { index: idx, ...i.context() })
    if (next === prev) return false
    droppedSelection.value = dropped ?? null
    droppedReason.value = dropped ? (why ?? null) : null
    state.value = next
    if (next.levelId !== prev.levelId) levelVersion.value++
    i.project(next, idx, history)
    return true
  }

  /** N5：描述重新加载之后——编辑中的草图先比对（认出刚保存的或标为已过时）并给出要显示的索引；不是首次加载时保留层次与选中 */
  function reloaded(previousPath: readonly string[] | null) {
    i.show(i.edit().onReloaded())
    if (previousPath) dispatch({ type: 'reloaded', previousPath })
  }

  // ── 操作：构造动作并 dispatch ──
  const select = (s: Selection | null) => void dispatch({ type: 'select', selection: s })
  const ops = {
    drillInto: (id: string) => dispatch({ type: 'drill', id }),
    goTo: (id: string, sel?: Selection | null) => void dispatch({ type: 'goTo', id, select: sel }),
    goUp: () => void dispatch({ type: 'goUp' }),
    select,
    revealRelation: (id: string) => void dispatch({ type: 'revealRelation', id }),
    revealModule: (id: string) => void dispatch({ type: 'revealModule', id }),
    /** V19：统一悬停（画布、树、时序图、矩阵、输入输出、面板都写这一个；null = 移开） */
    setHover: (target: Selection | null) => void dispatch({ type: 'hover', target }),
    /** K15b：影响面查询（null =「不看」），一次性 */
    queryImpact: (query: ImpactQuery | null) => void dispatch({ type: 'queryImpact', query }),
    setToggles: (patch: Partial<Toggles>) => void dispatch({ type: 'toggle', patch }),
    openScenario: (id: string) => void dispatch({ type: 'openScenario', id }),
    closeScenario: () => void dispatch({ type: 'closeScenario' }),
    /** V17：切三态（不退出场景、不清影响面查询） */
    setLens: (lens: Lens, select?: Selection) => void dispatch({ type: 'setLens', lens, ...(select ? { select } : {}) }),
    /** 过渡用（G 合入时删除）：旧代码的「切到结构 / 交互视角」→ 事实 / 主张 */
    next: () => void dispatch({ type: 'next' }),
    prev: () => void dispatch({ type: 'prev' }),
    seek: (frameId: string | null) => void dispatch({ type: 'seek', frameId }),
    /** F6e、F6f：选分支；返回被丢弃的其他分支选择个数（界面据此提示） */
    chooseBranch: (pointId: string, option: number): number => {
      const before = i.choices()
      dispatch({ type: 'chooseBranch', pointId, option })
      const after = i.choices()
      return [...before.keys()].filter(k => k !== pointId && !after.has(k)).length
    },
    selectFile: (path: string) => select({ kind: 'file', id: path }),
    /** 键盘（N7、N9）：返回 'leave' 表示应回到项目列表，由呈现层导航 */
    pressKey: (key: string): 'leave' | boolean => {
      const idx = i.index.value
      if (!idx) return false
      const intent = keyIntent(state.value, idx, key)
      if (intent === 'leave') return 'leave'
      return intent ? dispatch(intent) : false
    },
  }

  return { state, droppedSelection, droppedReason, levelVersion, dispatch, reloaded, ...ops }
}

export type BrowseActions = ReturnType<typeof createActions>
