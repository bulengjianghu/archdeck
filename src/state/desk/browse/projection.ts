/**
 * 浏览组的视图派生·核心（state.desk.browse.projection，与 run.ts 同属一个模块）：由视图状态与模型派生画布要的核心数据——
 * 层次与路径、选中（selectedOf）、三态（V17）与过渡用的旧视角、打开的场景的回放计划、层次视图（projectLevel）。
 * 只有 computed：不建可写状态、不 watch、不调 dispatch；回放的派生在 run.ts。
 */
import { computed, type Ref } from 'vue'
import { RELATION_TYPES, planScenario, projectLevel, stageEnds, type LevelView, type ModelIndex, type ScenarioPlan } from '@/model'
import { legacyModeOf, lensOf, selectedOf, viewpointOf, type CanvasMode, type Lens, type ViewState } from '../../transition'

export interface ProjectionInputs {
  state: Readonly<Ref<ViewState>>
  index: Readonly<Ref<ModelIndex | null>>
  /** O6：分层总览中临时展开的层（协调者持有，只属于这次浏览） */
  expandedBands: Readonly<Ref<readonly string[]>>
}

export function createProjection({ state, index, expandedBands }: ProjectionInputs) {
  const levelId = computed(() => state.value.levelId)
  const selection = computed(() => state.value.selection)
  /** V19：统一悬停（Selection | null）；读的一方用 targetsOf 换成本层的节点与边 */
  const hover = computed(() => state.value.hover)
  /** K15b：影响面查询；null =「不看」 */
  const impactQuery = computed(() => state.value.impactQuery ?? null)
  const playback = computed(() => state.value.playback)
  const levelPath = computed(() => (index.value && levelId.value ? (index.value.pathOf.get(levelId.value) ?? []) : []))
  /** V17：三态（草图强制主张） */
  const lens = computed<Lens>(() => lensOf(state.value))
  /** 过渡用（G 合入时删除）：旧画布代码的视角（主张 = 交互，对照 / 事实 = 结构；回放、草图按交互画） */
  const viewpoint = computed(() => viewpointOf(state.value))
  /** 回放中（交互视角 + 一个场景） */
  const playing = computed(() => !!state.value.playback)
  /** 过渡用（G 合入时删除）：三态折成的旧画布模式 */
  const mode = computed<CanvasMode>(() => legacyModeOf(state.value))
  const selected = computed(() => selectedOf(state.value))

  /** 打开的场景的回放计划：只随场景与模型变化 */
  const scenarioId = computed(() => state.value.playback?.scenarioId ?? null)
  const plan = computed<ScenarioPlan | null>(() => (index.value && scenarioId.value ? planScenario(index.value, scenarioId.value) : null))

  /** 层次视图只依赖层次、显示开关与打开的场景：悬停、选中、播放头变化时 togglesNow 的值不变，不引起重新投影与布局（ADR-0009） */
  const togglesNow = computed(() => state.value.toggles)
  const editing = computed(() => !!state.value.editing)
  const view = computed<LevelView | null>(() => {
    const t = togglesNow.value
    // 草图画布（ADR-0025）自己布局，不走层次投影与 elk
    if (!index.value || !levelId.value || editing.value) return null
    try {
      // L9：回放中舞台不受显示开关影响，并补齐场景帧端点的边界节点与参与者（P12）
      const expanded = expandedBands.value.length ? { expandedBands: expandedBands.value } : {}
      if (plan.value) return projectLevel(index.value, levelId.value, { showBoundaries: true, scenarioEnds: stageEnds(plan.value), ...expanded })
      return projectLevel(index.value, levelId.value, {
        ...expanded,
        showBoundaries: t.showBoundaries,
        currentOnly: t.currentOnly,
        relationTypes: t.relationTypes.length === RELATION_TYPES.length ? undefined : t.relationTypes,
      })
    } catch {
      return null
    }
  })

  return { levelId, selection, hover, impactQuery, playback, levelPath, lens, viewpoint, playing, mode, selected, plan, view }
}

export type CoreProjection = ReturnType<typeof createProjection>
