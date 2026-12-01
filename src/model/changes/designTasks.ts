/**
 * 设计的任务单（DL-37，第二十四轮 R4，LY-20）：页面「改动」标签的任务单出口与命令行 `arch tasks`、MCP 工具 tasks 走这一个函数——
 * 本设计各张草图对当前版本核验（带基线以查「删掉的仍在」、带认可的偏差），再按号归到改动项；Markdown 由 taskMarkdown 写出。
 * 两边的输入同源（同一组草图、同一份基线与当前版本、同一张编号表），输出逐字相同。
 */
import type { AcceptedDeviation } from '../intent/types'
import { checkSketches } from '../intent/check'
import type { ModelIndex } from '../types'
import { changeItems, designEntities } from './items'
import { taskLanding, type LandingFacts } from './landing'
import type { SketchEntity } from '../types'
import { liveDecisions, supersededBy, type DesignNotes } from '../design/notes'
import type { SketchSet } from '../intent/types'
import { locateAll } from '../intent/edit/locate'
import type { TaskBrief } from './tasks'
import { taskList, taskMarkdown, type TaskInput, type TaskList } from './tasks'
import { stagedTaskList, type StagedTaskList } from './stages'

export interface DesignTaskInput extends Omit<TaskInput, 'checks'> {
  /** 当前版本 */
  current: ModelIndex
  /** 认可的偏差（design.yaml 的 accepted） */
  accepted: readonly AcceptedDeviation[]
}

export function designTaskList(i: DesignTaskInput): TaskList {
  const { current, accepted, ...rest } = i
  const checks = checkSketches(current, designEntities(i.sketches, i.design), new Map([[i.design, accepted]]), new Map([[i.design, i.baseline]])).filter(
    c => c.design === i.design,
  )
  return taskList({ ...rest, current, checks })
}

/** 复制给 agent / 导出 Markdown 的那一份（与 `npm run arch -- tasks <设计>` 逐字相同） */
export const designTaskMarkdown = (i: DesignTaskInput): string => taskMarkdown(designTaskList(i))

/**
 * DL-88：归档第二关——本设计新增或改指的关系（code 组的代码证据）在代码事实里未证实或当前版本没有的，「A → B」。
 * 只拦未证实，判定不了（经总线、同文件）的不拦，也不宣称行为正确。
 */
export function designUnproven(entities: readonly SketchEntity[], current: ModelIndex, baseline: ModelIndex, design: string, facts: LandingFacts): string[] {
  const sketches = Object.fromEntries(entities.map(e => [e.def.mount, e.def]))
  return changeItems(sketches, baseline, design).flatMap(item => {
    const l = taskLanding(item, { sketches, current, facts })
    return l.landing === 'code' ? l.evidence.filter(e => e.status === 'unconfirmed' || e.status === 'absent').map(e => e.name) : []
  })
}

/** DL-89：实施约定的素材——设计记录的血缘与决定（O1：作废、被取代的不抄原文）、设计里的图解（命令行与页面同一份：同一个 notes.yaml、同一组图解目标） */
export function taskBrief(design: string, notes: DesignNotes | null | undefined, explainerTargets: Iterable<string>, sketches?: SketchSet): TaskBrief {
  // 血缘的去向不在任何一张草图里：讨论里记了、图里没画——不是本设计要做的（认可前检查「记录与草图不一致」管它）
  const by = notes ? supersededBy(notes) : new Map<string, string>()
  const superseded = (notes?.decisions ?? []).filter(d => !d.void && by.has(d.id)).map(d => ({ id: d.id, by: by.get(d.id)! }))
  const voided = (notes?.decisions ?? []).filter(d => d.void).map(d => d.id)
  const drawn = sketches ? new Set(Object.values(sketches).flatMap(d => [d.mount, ...locateAll(d).map(m => m.id)])) : null
  return {
    // O1：作废的血缘不抄
    lineage: (notes?.lineage ?? []).filter(x => !x.void).map(x => ({
      id: x.id,
      kind: x.kind,
      from: [...x.from],
      to: [...x.to],
      ...(x.note ? { note: x.note } : {}),
      ...(drawn && !x.to.some(t => drawn.has(t)) ? { undrawn: true as const } : {}),
    })),
    // DL-107（O1，第二十八轮 1a）：「照做」只抄仍然有效的决定；被取代的只留一行去向，作废的只留号
    decisions: (notes ? liveDecisions(notes) : []).map(x => ({ id: x.id, question: x.question, choice: x.choice, ...(x.why ? { why: x.why } : {}) })),
    ...(superseded.length ? { superseded } : {}),
    ...(voided.length ? { voided } : {}),
    explainers: [...explainerTargets].sort().map(t => `designs/${design}/explainers/${t}.html`),
  }
}

/** C9（TS-1–TS-5）：分阶段的设计任务单——命令行、MCP、页面同一个出口（stage 给了时只列那一阶段） */
export const designStagedTaskList = (i: DesignTaskInput, notes: DesignNotes | null | undefined, stage?: number | null, rank?: (id: string) => number): StagedTaskList =>
  stagedTaskList(designTaskList(i), notes, stage, rank)
