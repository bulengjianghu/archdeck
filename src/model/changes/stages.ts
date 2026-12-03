/**
 * 任务单分阶段（C9，TS-1–TS-5，agent-interface §9）：建议的实施次序——① 先建下层（新建、改动模块）② 再搬关系（关系的增改挂）③ 最后删旧（删除、合并的源）。
 * 同阶段内按分层次序自下而上（TS-2，调用方给层次的名次；没给时保持原次序）。设计记录的 stages[] 覆盖算法给的阶段（TS-3），项带 stageOverride。
 * 交接延后项（after: merge）不是改动项：进顶层 deferred[]，不计入 counts、不分阶段、不随 --stage 过滤（TS-4）。
 * 只增字段：TaskList 现有形状不变（DL-37 同一出口）。
 */
import { TASK_LANDINGS, type TaskLanding } from './landing'
import type { TaskList, TaskRow, TaskState } from './tasks'
import { openHandoffs, type DesignNotes } from '../design/notes'

export const STAGE_TITLES: Readonly<Record<number, string>> = { 1: '先建下层', 2: '再搬关系', 3: '最后删旧' }
export const stageTitle = (n: number): string => STAGE_TITLES[n] ?? `第 ${n} 阶段`

/** TS-1：算法给的阶段 */
export function baseStage(row: Pick<TaskRow, 'kind' | 'entity'>): number {
  if (row.kind === 'removed' || row.kind === 'merged') return 3
  if (row.entity === 'relation') return 2
  return 1
}

export interface StageOverride {
  task: string
  stage: number
  why?: string
}

export type StagedRow = TaskRow & { stage: number; stageTitle: string; stageOverride: boolean }

export interface StageSummary {
  stage: number
  title: string
  done: number
  todo: number
  unchecked: number
}

export interface DeferredItem {
  id: string
  key: string
  text: string
  module?: string
  file?: string
  command?: string
  after: 'merge'
  landing: 'describe'
}

export type StagedTaskList = Omit<TaskList, 'rows'> & {
  rows: StagedRow[]
  stageFilter: number | null
  stages: StageSummary[]
  deferred: DeferredItem[]
}

/** TS-1–TS-3：每项的阶段；rank 为分层名次（小 = 下层，先做），同阶段内按它排；没给时保持原次序 */
export function taskStages(rows: readonly TaskRow[], overrides: readonly StageOverride[] = [], rank?: (id: string) => number): StagedRow[] {
  const by = new Map(overrides.map(o => [o.task, o.stage]))
  const staged = rows.map((r, k) => {
    const o = by.get(r.key)
    const stage = o ?? baseStage(r)
    return { row: { ...r, stage, stageTitle: stageTitle(stage), stageOverride: o !== undefined }, k }
  })
  if (rank) staged.sort((a, b) => a.row.stage - b.row.stage || rank(a.row.id) - rank(b.row.id) || a.k - b.k)
  return staged.map(x => x.row)
}

/** TS-4：交接延后项 */
export const deferredOf = (notes: DesignNotes | null | undefined): DeferredItem[] =>
  (notes ? openHandoffs(notes) : [])
    .filter(h => h.after === 'merge')
    .map(h => ({
      id: h.id,
      key: h.key,
      text: h.text,
      ...(h.module ? { module: h.module } : {}),
      ...(h.file ? { file: h.file } : {}),
      ...(h.command ? { command: h.command } : {}),
      after: 'merge' as const,
      landing: 'describe' as const,
    }))

/** C9：任务单加阶段；stage 给了时 rows 只含该阶段、counts 与 landings 按过滤后的行重算，stages 汇总与 deferred 不随过滤变 */
export function stagedTaskList(list: TaskList, notes: DesignNotes | null | undefined, stage?: number | null, rank?: (id: string) => number): StagedTaskList {
  const overrides = (notes?.stages ?? []).filter(o => list.rows.some(r => r.key === o.task))
  const all = taskStages(list.rows, overrides, rank)
  const numbers = [...new Set([1, 2, 3, ...all.map(r => r.stage)])].sort((a, b) => a - b)
  const count = (rows: readonly StagedRow[], s: TaskState) => rows.filter(r => r.state === s).length
  const stages = numbers.map(n => {
    const rows = all.filter(r => r.stage === n)
    return { stage: n, title: stageTitle(n), done: count(rows, 'done'), todo: count(rows, 'todo'), unchecked: count(rows, 'unchecked') }
  })
  const rows = stage ? all.filter(r => r.stage === stage) : all
  const counts = stage ? { done: count(rows, 'done'), todo: count(rows, 'todo'), unchecked: count(rows, 'unchecked'), unmatched: list.counts.unmatched, pending: list.counts.pending } : list.counts
  const landings = stage
    ? (Object.fromEntries(TASK_LANDINGS.map(l => [l, rows.filter(r => r.landing === l).length])) as Record<TaskLanding, number>)
    : list.landings
  const deferred = deferredOf(notes)
  const note = `${list.note}${stage ? `；第 ${stage} 阶段（${stageTitle(stage)}）${rows.length} 项` : ''}${deferred.length ? `；合入后另有 ${deferred.length} 件延后项` : ''}`
  return { ...list, note, rows, counts, landings, stageFilter: stage ?? null, stages, deferred }
}
