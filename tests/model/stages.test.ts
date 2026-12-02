/**
 * 任务单分阶段（TS-1–TS-4）。
 */
import { describe, expect, it } from 'vitest'
import { baseStage, deferredOf, emptyNotes, stagedTaskList, taskStages, type TaskList, type TaskRow } from '../../src/model'

const row = (n: number, kind: TaskRow['kind'], entity: TaskRow['entity'], state: TaskRow['state'], landing: TaskRow['landing'] = 'code'): TaskRow => ({
  n,
  key: `${kind}:${entity}:x${n}`,
  kind,
  entity,
  id: `x${n}`,
  mount: 'root',
  summary: '',
  state,
  criteria: [],
  remaining: [],
  landing,
  landingReason: '',
  owner: [],
  evidence: [],
  manual: [],
})
const list = (rows: TaskRow[]): TaskList => ({
  design: 'd',
  name: 'D',
  status: 'accepted',
  state: 'active',
  note: '有效：认可于 2026-12-01',
  rows,
  pending: [],
  unmatched: [],
  counts: { done: rows.filter(r => r.state === 'done').length, todo: rows.filter(r => r.state === 'todo').length, unchecked: 0, unmatched: 0, pending: 0 },
  landings: { code: rows.length, describe: 0, owner: 0 },
})

describe('TS-1 建议阶段', () => {
  it('新建与模块改动先、关系其次、删除与合并的源最后', () => {
    expect(baseStage({ kind: 'added', entity: 'module' })).toBe(1)
    expect(baseStage({ kind: 'changed', entity: 'module' })).toBe(1)
    expect(baseStage({ kind: 'added', entity: 'relation' })).toBe(2)
    expect(baseStage({ kind: 'changed', entity: 'relation' })).toBe(2)
    expect(baseStage({ kind: 'removed', entity: 'module' })).toBe(3)
    expect(baseStage({ kind: 'merged', entity: 'module' })).toBe(3)
  })
  it('TS-2：给了分层名次时同阶段内自下而上；不给时保持原次序', () => {
    const rows = [row(1, 'added', 'module', 'todo'), row(2, 'added', 'module', 'todo'), row(3, 'removed', 'module', 'todo')]
    expect(taskStages(rows).map(r => r.n)).toEqual([1, 2, 3])
    expect(taskStages(rows, [], id => (id === 'x2' ? 0 : 1)).map(r => r.n)).toEqual([2, 1, 3])
  })
})

describe('TS-3、TS-4 调整与延后项', () => {
  const notes = {
    ...emptyNotes(),
    stages: [
      { task: 'changed:relation:x2', stage: 1, at: '', by: 'ai' as const },
      { task: 'nope', stage: 2, at: '', by: 'ai' as const },
    ],
    handoffs: [
      { id: 'h1', key: 'k|m', text: '合入后改说明', module: 'm', after: 'merge' as const, at: '', by: 'ai' as const },
      { id: 'h2', key: 'k2|', text: '开着的', at: '', by: 'ai' as const },
      { id: 'h3', key: 'k3|', text: '结了的', outcome: 'done' as const, after: 'merge' as const, at: '', by: 'ai' as const },
    ],
  }
  const l = list([row(1, 'added', 'module', 'done'), row(2, 'changed', 'relation', 'todo'), row(3, 'removed', 'module', 'todo')])
  it('stages[] 覆盖算法给的阶段（stageOverride），指向不存在的项丢掉；汇总三个阶段都列', () => {
    const s = stagedTaskList(l, notes)
    expect(s.rows.map(r => [r.n, r.stage, r.stageOverride])).toEqual([
      [1, 1, false],
      [2, 1, true],
      [3, 3, false],
    ])
    expect(s.stages).toEqual([
      { stage: 1, title: '先建下层', done: 1, todo: 1, unchecked: 0 },
      { stage: 2, title: '再搬关系', done: 0, todo: 0, unchecked: 0 },
      { stage: 3, title: '最后删旧', done: 0, todo: 1, unchecked: 0 },
    ])
    expect(s.stageFilter).toBeNull()
  })
  it('--stage n：rows 只含那一阶段，counts、landings 重算；stages 与 deferred 不随过滤变', () => {
    const s = stagedTaskList(l, notes, 3)
    expect(s.rows.map(r => r.n)).toEqual([3])
    expect(s.counts).toEqual({ done: 0, todo: 1, unchecked: 0, unmatched: 0, pending: 0 })
    expect(s.landings).toEqual({ code: 1, describe: 0, owner: 0 })
    expect(s.stages).toHaveLength(3)
    expect(s.deferred).toEqual([{ id: 'h1', key: 'k|m', text: '合入后改说明', module: 'm', after: 'merge', landing: 'describe' }])
    expect(s.note).toMatch(/第 3 阶段.*合入后另有 1 件延后项/)
  })
  it('延后项只取开着且 after: merge 的', () => {
    expect(deferredOf(notes).map(d => d.id)).toEqual(['h1'])
  })
})
