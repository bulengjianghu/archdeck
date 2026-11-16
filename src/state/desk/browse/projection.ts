/**
 * 浏览组的视图派生·核心（state.desk.browse.projection，与 run.ts 同属一个模块）：由视图状态与模型派生画布要的核心数据——
 * 层次与路径、选中（selectedOf）、视角与画布模式、打开的场景的回放计划、层次视图（projectLevel）。
 * 只有 computed：不建可写状态、不 watch、不调 dispatch；回放的派生在 run.ts。
 */
import { computed, type Ref } from 'vue'
import { RELATION_TYPES, planScenario, projectLevel, stageEnds, type LevelView, type ModelIndex, type ScenarioPlan } from '@/model'
import { selectedOf, viewpointOf, type CanvasMode, type ViewState } from '../../transition'

export interface ProjectionInputs {
  state: Readonly<Ref<ViewState>>
  index: Readonly<Ref<ModelIndex | null>>
  /** O6：分层总览中临时展开的层（协调者持有，只属于这次浏览） */
  expandedBands: Readonly<Ref<readonly string[]>>
}

export function createProjection({ state, index, expandedBands }: ProjectionInputs) {
  const levelId = computed(() => state.value.levelId)
  const selection = computed(() => state.value.selection)
  const hoverId = computed(() => state.value.hover)
  /** K15b：影响面查询；null =「不看」 */
  const impactQuery = computed(() => state.value.impactQuery ?? null)
  const playback = computed(() => state.value.playback)
  const levelPath = computed(() => (index.value && levelId.value ? (index.value.pathOf.get(levelId.value) ?? []) : []))
  /** LY-6：视角只有结构 / 交互；回放 = 交互 + playback（选中一个场景） */
  const viewpoint = computed(() => viewpointOf(state.value))
  /** 回放中（交互视角 + 一个场景） */
  const playing = computed(() => !!state.value.playback)
  /** V11：画布模式（回放中为进入前的模式，退出场景即回到它） */
  const mode = computed<CanvasMode>(() => state.value.mode ?? 'interaction')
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

  return { levelId, selection, hoverId, impactQuery, playback, levelPath, viewpoint, playing, mode, selected, plan, view }
}

export type CoreProjection = ReturnType<typeof createProjection>
