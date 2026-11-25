/**
 * DeskState 的任务视角派生（desk.task，TV-1–TV-9，契约 X5，ADR-0094）：从 GIX 深链进来，在 head 提交的代码事实上叠出约定与实际。
 * - 取数：base..head 的源码载荷（base 的清单与代码事实、改到的文件）与约定草图，经注入的 TaskFetcher（开发服务器端点）；
 *   head 的清单与事实走源码同步（项目视图把源码来源指向 head 的检出），所以本视图的 hasFacts 为 true；
 * - 分类：base 的治理报告在这里按同一份描述现算（I1），与 head 的报告交给模型层 diffSides（compareGate + compareDiff，与 `arch diff` 同一份，D8），
 *   结果与约定草图交给 taskOverlay（TV-3–TV-7；偏离走 checkSketchAgainstHead，与 `arch sketch-check --sketch` 同一份）；
 * - 投影：本层视图节点上的任务标记（TV-8），画布据此着色；信息条读 summary。
 * 只读：不写任何文件。
 */
import { computed, shallowRef, type ComputedRef, type ShallowRef } from 'vue'
import {
  assignFiles,
  diffSides,
  plannedCover,
  plannedNewModules,
  governanceReport,
  type FileDep,
  type PlannedNewModule,
  type EntryOf,
  parseDesignSketches,
  taskNodeMarks,
  taskOverlay,
  type GovernanceReport,
  type LevelView,
  type ModelIndex,
  type SketchEntity,
  type SourceOwnership,
  type TaskNodeMark,
  type TaskOverlay,
  type TaskSourcePayload,
} from '@/model'
import type { TaskLink, TaskSketchRef } from '../../transition'
import type { Resource } from '../ports'

/** 任务视角的取数（呈现层注入 HTTP 实现）；出错抛 Error（信息带原因） */
export interface TaskFetcher {
  source(refs: { base: string; head: string }): Promise<TaskSourcePayload>
  /** 约定草图的原文：文件路径或 GIX 引用（X7） */
  sketch(ref: Exclude<TaskSketchRef, { kind: 'inline' }>): Promise<string>
}

export interface TaskInputs {
  link: TaskLink
  fetcher: TaskFetcher
  index: ShallowRef<ModelIndex | null>
  view: ComputedRef<LevelView | null>
  /** head 的文件归属与治理报告（源码同步取的是 head 的检出） */
  headOwn: ComputedRef<SourceOwnership | null>
  headReport: ComputedRef<GovernanceReport | null>
  /** head 的源码清单与模块入口（GD-1 过滤改到的文件、GD-4 判动了入口） */
  headFiles: ComputedRef<readonly string[] | null>
  headEntryOf: ComputedRef<EntryOf | null>
  /** head 的代码事实还在取 / 出错（信息条说明） */
  headStatus: ComputedRef<'ready' | 'loading' | 'design' | 'error'>
  /** R3（L-89）：head 的文件依赖（核对约定新建模块的连线）；没取到为 null。缺省为 null */
  headDeps?: ComputedRef<readonly FileDep[] | null>
}

/** 信息条的一行 */
export interface TaskSummary {
  task: string
  fromGix: boolean
  back: string | null
  base: string
  head: string
  /** 深链没带 base，按 head 的父提交比（X5） */
  baseFromHead: boolean
  status: 'loading' | 'ready' | 'error'
  /** 取不到源码、草图时的原因（可以有多条） */
  errors: string[]
  /** 有没有约定（草图）；没有时约定 / 偏离不显示数字 */
  hasSketch: boolean
  counts: TaskOverlay['counts']
  /** R3（L-89）：约定新建、代码已落在父模块下的模块（不算偏离，合入后说明书补上） */
  plannedNewModules: PlannedNewModule[]
  /** TV-7：架构检查 ✓ / ✗；还没算出来为 null */
  verdict: 'green' | 'red' | null
}

/** TV-9：草图原文解析成草图实体（只取第一张）；格式错误为 null 并给原因 */
export function parseTaskSketch(text: string, task: string): { sketch: SketchEntity | null; error: string | null } {
  const s = parseDesignSketches([{ design: 'task', file: { path: `designs/task/sketches/${task.replace(/[^A-Za-z0-9._-]/g, '_')}.yaml`, text } }])[0]
  return s ? { sketch: s, error: null } : { sketch: null, error: '约定草图读不出：格式不对，或文件里没有 sketch' }
}

export function createTask({ link, fetcher, index, view, headOwn, headReport, headFiles, headEntryOf, headStatus, headDeps }: TaskInputs) {
  const source = shallowRef<Resource<TaskSourcePayload>>({ status: 'loading' })
  const sketchText = shallowRef<Resource<string> | null>(link.sketch ? { status: 'loading' } : null)

  async function refresh() {
    source.value = { status: 'loading' }
    try {
      source.value = { status: 'ok', value: await fetcher.source({ base: link.base, head: link.head }) }
    } catch (e) {
      source.value = { status: 'error', message: e instanceof Error ? e.message : String(e) }
    }
  }
  async function refreshSketch() {
    const ref = link.sketch
    if (!ref) return
    if (ref.kind === 'inline') return void (sketchText.value = { status: 'ok', value: ref.yaml })
    sketchText.value = { status: 'loading' }
    try {
      sketchText.value = { status: 'ok', value: await fetcher.sketch(ref) }
    } catch (e) {
      // TV-9（F-1 裁 (a)）：GIX 引用取不到（X7 没接通）时退回深链里一并带来的 sketchYaml
      if (ref.kind === 'gix' && ref.fallback) sketchText.value = { status: 'ok', value: ref.fallback }
      else sketchText.value = { status: 'error', message: e instanceof Error ? e.message : String(e) }
    }
  }
  const init = () => Promise.all([refresh(), refreshSketch()])

  const sketch = computed(() => (sketchText.value?.status === 'ok' ? parseTaskSketch(sketchText.value.value, link.task) : null))

  /** base 的文件归属与治理报告：同一份描述（I1） */
  const baseOwn = computed(() => {
    const s = source.value
    return s.status === 'ok' && index.value ? assignFiles(index.value, s.value.base.files, index.value.model.sourceIgnore) : null
  })
  const baseReport = computed(() => {
    const s = source.value
    const own = baseOwn.value
    return s.status === 'ok' && index.value && own ? governanceReport(index.value, own, s.value.base, s.value.base.deps, null) : null
  })

  /** R3（L-89）：约定新建的模块——base→head 新加的源码文件落在草图新模块的父模块下（同 `arch gate --sketch` 的 plannedNewOf） */
  const plannedNew = computed<PlannedNewModule[] | null>(() => {
    const idx = index.value
    const s = source.value
    const hOwn = headOwn.value
    const def = sketch.value?.sketch?.def
    if (!idx || !def || s.status !== 'ok' || !hOwn || !headFiles.value) return null
    const base = new Set(s.value.base.files)
    const added = headFiles.value.filter(f => !base.has(f) && !hOwn.ignored.has(f))
    return plannedNewModules(idx, def, { owners: hOwn.owners, added })
  })

  /** D8：结构差异与架构检查——同 `arch diff`（diffSides）；base、head 的报告与归属都在时才算 */
  const branch = computed(() => {
    const idx = index.value
    const s = source.value
    const head = headReport.value
    const hOwn = headOwn.value
    const bOwn = baseOwn.value
    const bRep = baseReport.value
    if (!idx || s.status !== 'ok' || !head || !hOwn || !bOwn || !bRep || !headFiles.value || !headEntryOf.value) return null
    return diffSides({
      index: idx,
      base: { report: bRep, own: bOwn, files: s.value.base.files },
      head: { report: head, own: hOwn, files: headFiles.value },
      changes: s.value.changed,
      entryOf: headEntryOf.value,
      // 联调 64 A-1：约定草图覆盖的新连线不算「没描述」，与执行机的 `arch gate --sketch` 同口径（GIX 放行门判绿时这里也不画 ✗）
      ...(sketch.value?.sketch ? { planned: plannedCover(idx, sketch.value.sketch.def), plannedNew: plannedNew.value ?? [] } : {}),
    })
  })

  const overlay = computed<TaskOverlay | null>(() => {
    const idx = index.value
    if (!idx || source.value.status !== 'ok') return null
    const pn = plannedNew.value
    const hOwn = headOwn.value
    return taskOverlay({
      index: idx,
      branch: branch.value,
      sketch: sketch.value?.sketch ?? null,
      headReport: headReport.value,
      plannedNew: pn && hOwn ? { modules: pn, deps: headDeps?.value ?? [], owners: hOwn.owners } : null,
    })
  })

  /** TV-8：本层视图节点上的任务标记 */
  const nodeMarks = computed<ReadonlyMap<string, TaskNodeMark>>(() =>
    overlay.value && index.value && view.value ? taskNodeMarks(overlay.value, index.value, view.value) : new Map(),
  )

  const summary = computed<TaskSummary>(() => {
    const errors: string[] = []
    const s = source.value
    if (s.status === 'error') errors.push(`取不到 ${link.base}..${link.head} 的源码：${s.message}`)
    if (headStatus.value === 'error') errors.push(`取不到 head（${link.head}）的代码事实`)
    if (sketchText.value?.status === 'error') errors.push(sketchText.value.message)
    if (sketch.value?.error) errors.push(sketch.value.error)
    const o = overlay.value
    const loading = s.status === 'loading' || sketchText.value?.status === 'loading' || headStatus.value === 'loading'
    return {
      task: link.task,
      fromGix: link.fromGix,
      back: link.back,
      base: s.status === 'ok' ? s.value.base.commit : link.base,
      head: s.status === 'ok' ? s.value.head.commit : link.head,
      baseFromHead: link.baseFromHead,
      status: errors.length && !o ? 'error' : loading || !o ? 'loading' : 'ready',
      errors,
      hasSketch: !!sketch.value?.sketch,
      counts: o?.counts ?? { agreed: 0, actual: 0, deviations: 0, violations: 0 },
      plannedNewModules: o?.plannedNewModules ?? [],
      verdict: o && headReport.value ? o.verdict : null,
    }
  })

  return { link, init, refresh, source, sketch, branch, overlay, nodeMarks, summary }
}

export type TaskDerivations = ReturnType<typeof createTask>
