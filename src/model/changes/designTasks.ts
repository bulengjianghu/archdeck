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
import { taskList, taskMarkdown, type TaskInput, type TaskList } from './tasks'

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
