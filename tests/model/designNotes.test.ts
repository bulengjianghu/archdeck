/** 设计记录 notes.yaml（DL-66–DL-68，ADR-0068） */
import { describe, expect, it } from 'vitest'
import {
  addLineage,
  applyNoteOp,
  closeOpen,
  emptyNotes,
  notesDigest,
  parseNotes,
  removeNote,
  serializeNotes,
  updateNote,
  type DesignNotes,
} from '../../src/model/design/notes'

const ok = (r: ReturnType<typeof applyNoteOp>): DesignNotes => {
  if (!r.ok) throw new Error(r.reason)
  return r.notes
}

describe('DL-66 读法宽进', () => {
  it('03 §2.1 的样例原样读出', () => {
    const { notes, issues } = parseNotes(`notes:
  decisions:
    - { id: d1, question: 放哪层, options: [甲, 乙], choice: 乙, why: 纯, at: '2026-11-13T10:00:00Z', by: ai }
  lineage:
    - { id: l1, from: [a.b], to: [c.b], kind: move, note: 搬, at: t, by: human }
  open:
    - { id: q1, question: 还要吗, options: [要, 不要], recommend: 要, at: t, by: ai, closed: { at: t2, decision: d1 } }
`)
    expect(issues).toEqual([])
    expect(notes.decisions[0]).toMatchObject({ id: 'd1', choice: '乙', options: ['甲', '乙'], by: 'ai' })
    expect(notes.lineage[0]).toMatchObject({ from: ['a.b'], to: ['c.b'], kind: 'move', by: 'human' })
    expect(notes.open[0].closed).toEqual({ at: 't2', decision: 'd1' })
    expect(notes.seq).toEqual({ d: 2, l: 2, q: 2 })
  })
  it('坏条目只丢自己：缺字段、前缀不符、重复 ID；单个字符串按一项读', () => {
    const { notes, issues } = parseNotes(`notes:
  decisions:
    - { id: d1, question: 只有问题 }
    - { id: l9, question: q, choice: c }
    - { id: d2, question: q, choice: c }
    - { id: d2, question: q, choice: c2 }
  lineage:
    - { id: l1, from: a, to: b, kind: merge }
    - { id: l2, from: a, to: b, kind: rename }
`)
    expect(notes.decisions.map(d => d.id)).toEqual(['d2'])
    expect(notes.lineage).toHaveLength(1)
    expect(notes.lineage[0]).toMatchObject({ from: ['a'], to: ['b'] })
    expect(issues).toHaveLength(4)
  })
  it('不是 YAML、缺 notes 键：整份为空并报一条；空文件不报', () => {
    expect(parseNotes('a: [').issues).toHaveLength(1)
    expect(parseNotes('other: 1').issues).toEqual(['notes.yaml 缺顶层键 notes'])
    expect(parseNotes('').issues).toEqual([])
  })
})

describe('DL-67 记录操作', () => {
  it('四个操作：记待定、记决定并结项、记血缘、结项', () => {
    let n = emptyNotes()
    n = ok(applyNoteOp(n, { op: 'noteOpen', question: '要不要拆', options: ['拆', '不拆'], recommend: '拆' }, 't1'))
    n = ok(applyNoteOp(n, { op: 'noteDecision', question: '要不要拆', choice: '拆', closes: 'q1' }, 't2'))
    n = ok(applyNoteOp(n, { op: 'noteLineage', from: ['x.a'], to: ['y.a', 'y.b'], kind: 'split', note: '按职责拆' }, 't3'))
    n = ok(applyNoteOp(n, { op: 'noteOpen', question: '另一个' }, 't4'))
    n = ok(applyNoteOp(n, { op: 'closeOpen', id: 'q2' }, 't5'))
    expect(n.open.map(q => q.closed)).toEqual([{ at: 't2', decision: 'd1' }, { at: 't5' }])
    expect(n.decisions[0]).toMatchObject({ id: 'd1', by: 'ai', at: 't2' })
    expect(n.lineage[0].id).toBe('l1')
  })
  it('不合格的操作说清原因', () => {
    const n = emptyNotes()
    expect(applyNoteOp(n, { op: 'noteDecision', question: 'q' }, 't')).toMatchObject({ ok: false })
    expect(applyNoteOp(n, { op: 'noteLineage', from: 'a', to: 'b', kind: 'rename' }, 't')).toMatchObject({ ok: false })
    expect(closeOpen(n, 'q1', undefined, 't')).toMatchObject({ ok: false })
    const withQ = ok(applyNoteOp(n, { op: 'noteOpen', question: 'q' }, 't'))
    expect(closeOpen(withQ, 'q1', 'd9', 't')).toMatchObject({ ok: false, reason: expect.stringContaining('d9') })
  })
  it('同一组 from→to 的血缘改写原条，不重复记', () => {
    let n = ok(addLineage(emptyNotes(), { from: ['a', 'b'], to: 'c', kind: 'merge' }, 'ai', 't1'))
    n = ok(addLineage(n, { from: ['b', 'a'], to: ['c'], kind: 'merge', note: '补说明' }, 'ai', 't2'))
    expect(n.lineage).toHaveLength(1)
    expect(n.lineage[0]).toMatchObject({ id: 'l1', note: '补说明', at: 't2' })
  })
})

describe('DL-68 人改与删', () => {
  const base = () => ok(applyNoteOp(ok(applyNoteOp(emptyNotes(), { op: 'noteOpen', question: 'q' }, 't')), { op: 'noteDecision', question: 'q', choice: 'c', closes: 'q1' }, 't'))
  it('改一条：只改给出的字段，by 记成 human；改坏了拒', () => {
    const r = updateNote(base(), 'd1', { why: '人补的理由' }, 'th')
    expect(r.ok && r.notes.decisions[0]).toMatchObject({ choice: 'c', why: '人补的理由', by: 'human', at: 'th' })
    expect(updateNote(base(), 'd1', { choice: '' }, 'th').ok).toBe(false)
    expect(updateNote(base(), 'd7', {}, 'th').ok).toBe(false)
  })
  it('删一条：号不复用，指向它的结项去掉引用', () => {
    const n = ok(removeNote(base(), 'd1'))
    expect(n.open[0].closed).toEqual({ at: 't' })
    const again = ok(applyNoteOp(n, { op: 'noteDecision', question: 'x', choice: 'y' }, 't'))
    expect(again.decisions[0].id).toBe('d2')
    // 写回再读，号仍不复用
    const reread = parseNotes(serializeNotes(n)).notes
    expect(reread.seq.d).toBe(2)
  })
})

it('写回再读不变；给 AI 的一行一条', () => {
  let n = ok(applyNoteOp(emptyNotes(), { op: 'noteLineage', from: 'a', to: 'b', kind: 'move', note: '搬过去' }, 't'))
  n = ok(applyNoteOp(n, { op: 'noteOpen', question: '要不要', recommend: '要' }, 't'))
  expect(parseNotes(serializeNotes(n)).notes).toEqual(n)
  expect(notesDigest(n)).toEqual(['l1 血缘（搬移）：b ← a：搬过去', 'q1 待定：要不要；推荐 要'])
})
