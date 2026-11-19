/**
 * 第二十五轮合并复核（A 线 1-2 的验收，原为手工）：sketch-editor2 认可快照（2f632ace，夹具 tests/fixtures/se2-approval）上的任务单——
 * 待做 28 项，改代码 16 · 改说明 8 · 人来做 4（DL-85、DL-86）。合并后 items.ts 的同键并项（A 的 DL-86 与 D 的 LY-24 合为一份）不应改变项数与分组。
 * 第二十六轮（X51，ADR-0088）：「编辑中的草图」从写入口换到会话带不再并在「修改 DeskState 的分层」里，另成一项换带（人来做）——待做 29，人来做 5。
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkSketches, designEntities, parseChangeTable, taskList } from '../../src/model'
import { se2Snapshot } from '../fixtures/se2-approval/load'

const DESIGN = 'sketch-editor2'
const table = parseChangeTable(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../fixtures/se2-approval/design', DESIGN, 'changes.json'), 'utf8')))

describe('DL-85、DL-86：se2 认可快照的任务单（合并后复核）', () => {
  it('认可时（当前版本 = 2f632ace，尚未实现）：待做 29，改代码 16 · 改说明 8 · 人来做 5（含换带 1）', () => {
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
    expect(t.counts.todo).toBe(29)
    expect(t.landings).toEqual({ code: 16, describe: 8, owner: 5 })
    // X51：换带项落人拥有的分层文件、不要求代码证据；DeskState 那一节其余的分层改动仍是一项
    const moved = t.rows.find(r => r.key === 'stratum:state.desk.edit')!
    expect(moved).toMatchObject({ kind: 'restratified', landing: 'owner', evidence: [], summary: '换带 · 编辑中的草图：写入口 → 会话' })
    expect(moved.owner).toEqual([{ file: 'intent/strata.yaml', what: '「编辑中的草图」换到「会话」带（原「写入口」）' }])
    expect(t.rows.some(r => r.key === 'changed:strata:state.desk')).toBe(true)
    expect(t.unmatched).toEqual([])
    // 同键只成一项：没有两行共用一个键
    const keys = t.rows.map(r => r.key)
    expect(new Set(keys).size).toBe(keys.length)
  })
})
