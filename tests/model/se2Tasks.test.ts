/**
 * 第二十五轮合并复核（A 线 1-2 的验收，原为手工）：sketch-editor2 认可快照（2f632ace，夹具 tests/fixtures/se2-approval）上的任务单——
 * 待做 28 项，改代码 16 · 改说明 8 · 人来做 4（DL-85、DL-86）。合并后 items.ts 的同键并项（A 的 DL-86 与 D 的 LY-24 合为一份）不应改变项数与分组。
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkSketches, designEntities, parseChangeTable, taskList } from '../../src/model'
import { se2Snapshot } from '../fixtures/se2-approval/load'

const DESIGN = 'sketch-editor2'
const table = parseChangeTable(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../fixtures/se2-approval/design', DESIGN, 'changes.json'), 'utf8')))

describe('DL-85、DL-86：se2 认可快照的任务单（合并后复核）', () => {
  it('认可时（当前版本 = 2f632ace，尚未实现）：待做 28，改代码 16 · 改说明 8 · 人来做 4', () => {
    const s = se2Snapshot()
    const t = taskList({
      design: DESIGN,
      status: 'accepted',
      approval: { at: '2026-11-16', sketches: {} },
      sketches: s.sketches,
      baseline: s.baseline,
      current: s.current,
      table,
      checks: checkSketches(s.current, designEntities(s.sketches, DESIGN), new Map(), new Map([[DESIGN, s.baseline]])).filter(c => c.design === DESIGN),
    })
    expect(t.counts.todo).toBe(28)
    expect(t.landings).toEqual({ code: 16, describe: 8, owner: 4 })
    // 同键只成一项：没有两行共用一个键
    const keys = t.rows.map(r => r.key)
    expect(new Set(keys).size).toBe(keys.length)
  })
})
