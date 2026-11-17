/**
 * 第二十五轮 R4 验收（01 的 2-1、2-2、1-4）：sketch-editor2 认可快照（2f632ace，夹具 tests/fixtures/se2-approval）上——
 * 检查单列出 rel.v4.version-crumbs（基线之后已变，DL-92）与 l3、l4（记录与草图不一致，DL-93），
 * 不再列已写进记录的血缘与流程动作类旧交接（DL-91）；按当前版本更新后这一处消失。
 */
import { describe, expect, it } from 'vitest'
import { applyDesignEdit, baselineDrift, emptyNotes, recordMismatches, type SketchSet } from '../../src/model'
import { transcriptEntries } from '../../src/state/desk/dialogue/state'
import { acceptGate, checklist, handoffEntries, triageHandoffs } from '../../src/state/desk/edit/checklist'
import type { TranscriptRecord } from '../../src/model'
import { se2Snapshot } from '../fixtures/se2-approval/load'

const s = se2Snapshot()
/** 设计里找得到的 ID：草图连同没动过的基线（页面取设计索引，这里用基线 + 各张草图近似） */
function designIds(sk: SketchSet): string[] {
  const ids = new Set([...s.baseline.modules.keys(), ...s.baseline.relations.keys(), ...s.baseline.interfaces.keys()])
  const walk = (list: { id: string; children?: unknown[] }[] = []) => list.forEach(m => (ids.add(m.id), walk(m.children as never)))
  for (const def of Object.values(sk)) {
    walk(def.modules as never)
    for (const r of def.relations ?? []) ids.add(r.id)
    for (const x of def.interfaces ?? []) ids.add(x.id)
  }
  return [...ids]
}

describe('R4 验收：sketch-editor2 认可快照', () => {
  it('2-1 基线之后已变：只列出 rel.v4.version-crumbs；按当前版本更新草图后消失', () => {
    const d = baselineDrift(s)
    expect(d.map(x => x.key)).toEqual(['relation:rel.v4.version-crumbs'])
    expect(d[0].message).toContain('当前版本是 面包屑 → 编辑操作')
    let sketches: SketchSet = s.sketches
    for (const op of d[0].refresh!) {
      const r = applyDesignEdit(sketches, op, { design: 'sketch-editor2', persistent: [], baseline: s.baseline })
      if (!r.ok) throw new Error(r.reason)
      sketches = r.design
    }
    expect(baselineDrift({ ...s, sketches })).toEqual([])
  })
  it('2-1 保留草图写法（keeps）后不再列', () => {
    expect(baselineDrift({ ...s, kept: new Set(['rel.v4.version-crumbs']) })).toEqual([])
  })
  it('2-2 记录与草图不一致：列出 l3、l4（及引用同一模块的决定 d1）；已画进草图的 l1、l2 不列', () => {
    const r = recordMismatches(s.notes, designIds(s.sketches))
    expect(r.filter(x => x.kind === 'lineage').map(x => x.id)).toEqual(['l3', 'l4'])
    expect(r.map(x => x.id)).toEqual(['l3', 'l4', 'd1'])
  })
  it('1-4 旧交接：已写进记录的、流程动作、认可之后的实现工作都不列；检查单与「认可」同一个说法', () => {
    const entries = handoffEntries(transcriptEntries(s.transcript as TranscriptRecord[]))
    expect(entries.length).toBeGreaterThan(0)
    const triaged = triageHandoffs(entries, s.notes)
    expect(triaged.filter(h => h.fate === 'open')).toEqual([])
    expect(new Set(triaged.map(h => h.fate))).toEqual(new Set(['recorded', 'process', 'later']))
    // 没有设计记录时，记录类的旧交接仍列着（说明自动处理靠的是记录）
    expect(triageHandoffs(entries, emptyNotes()).some(h => h.fate === 'open')).toBe(true)
    const c = checklist({
      unsaved: [],
      issues: [],
      unassigned: [],
      handoffs: entries,
      notes: s.notes,
      drift: baselineDrift(s),
      records: recordMismatches(s.notes, designIds(s.sketches)),
      added: [],
      explained: new Set(),
      nameOf: id => id,
    })
    expect(c.counts).toMatchObject({ drift: 1, record: 3, handoff: 0 })
    expect(acceptGate(c)).toBe(`认可前还差 4 项：基线之后已变 · ${c.items[0].text}`)
  })
})
