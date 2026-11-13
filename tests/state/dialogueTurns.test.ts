/**
 * 第二十四轮 R9（ADR-0071）在视图状态层：对话按轮分组与每轮一行摘要（DA-20）、问题摘要与上下文包最近几轮同源（DA-21）、
 * 旧轮折叠的边界（DA-22）、部分生效 / 没落写进摘要（DA-24）。
 */
import { describe, expect, it } from 'vitest'
import { MEMORY_LIMITS, type AgentBlock } from '../../src/model'
import { openTurns, questionOf, recentRounds, transcriptEntries, turnResult, turnsOf, type DialogueEntry, type TurnView } from '../../src/state/desk/dialogue'

const user = (id: string, text: string, images = 0): DialogueEntry => ({
  id,
  role: 'user',
  anchor: { kind: 'none' },
  input: { text, mode: 'edit', images: Array.from({ length: images }, (_, k) => ({ name: `${k}.png`, type: 'image/png', dataUrl: 'data:' })) },
})
const agent = (id: string, blocks: AgentBlock[], extra: Partial<Extract<DialogueEntry, { role: 'agent' }>> = {}): DialogueEntry => ({
  id,
  role: 'agent',
  anchor: { kind: 'none' },
  turn: id,
  text: '',
  blocks,
  ...extra,
})
const proposal = (numbers: number[], more: { failed?: { sheet: string; reason: string; ops: number }[]; skipped?: string[] } = {}) => ({
  kind: 'proposal' as const,
  applied: true as const,
  round: 1,
  numbers,
  impact: { modules: 1, scenarios: 0, fresh: false },
  ...more,
})

describe('DA-20 按轮分组与一行摘要', () => {
  it('一句用户的话起一轮，之后的回答、出错、停止都归这一轮；第一句之前的条目自成一轮、问题为空', () => {
    const t: DialogueEntry[] = [
      agent('r0', [{ kind: 'answer', parts: [{ text: '恢复的' }] }]),
      user('u1', '为什么这样分？'),
      agent('a1', [{ kind: 'answer', parts: [{ text: '因为。' }] }]),
      user('u2', '再说'),
      { id: 'e2', role: 'error', anchor: { kind: 'none' }, turn: 't2', message: '起不来' },
      user('u3', '停'),
      { id: 's3', role: 'stopped', anchor: { kind: 'none' }, turn: 't3', reason: 'stopped' },
      user('u4', '还在想'),
    ]
    expect(turnsOf(t).map(x => [x.start, x.end, x.question, x.result, x.tone])).toEqual([
      [0, 1, '', '回答', ''],
      [1, 3, '为什么这样分？', '回答', ''],
      [3, 5, '再说', '出错', 'err'],
      [5, 7, '停', '已停止', ''],
      [7, 8, '还在想', '', ''],
    ])
  })

  it('结果：改了 N 项 / 回答 · N 个方案 / 记了 N 条 / 重讲 / 图 / 图解 / 梳理卡 / 需要你做的事 / 没读懂', () => {
    const r = (blocks: AgentBlock[], extra = {}) => turnResult([user('u', 'q'), agent('a', blocks, extra)])
    expect(r([], { outcome: proposal([1, 2, 3]) })).toEqual({ result: '改了 3 项', tone: 'ok' })
    expect(
      r([
        {
          kind: 'answer',
          parts: [{ text: 'x' }],
          options: [
            { label: 'A', plan: 'a' },
            { label: 'B', plan: 'b' },
          ],
        },
      ]),
    ).toEqual({ result: '回答 · 2 个方案', tone: '' })
    expect(r([], { outcome: { kind: 'record', record: { written: ['a', 'b'], skipped: [] } } })).toEqual({ result: '记了 2 条', tone: 'ok' })
    expect(r([], { outcome: { applied: true, path: 'x', notes: [] } })).toEqual({ result: '重讲了题解', tone: 'ok' })
    expect(r([], { outcome: { applied: false, reasons: ['x'] } })).toEqual({ result: '重讲被拒', tone: 'warn' })
    expect(r([{ kind: 'diagram', svg: '<svg/>', caption: 'c' } as AgentBlock])).toEqual({ result: '图', tone: '' })
    expect(r([{ kind: 'explainer', target: 'm', html: '<p/>' } as AgentBlock]).result).toBe('图解')
    expect(r([{ kind: 'handoff', items: [{ text: 't' }] }]).result).toBe('需要你做的事')
    expect(r([{ kind: 'invalid', error: 'x', raw: 'y' } as AgentBlock])).toEqual({ result: '没读懂', tone: 'warn' })
    // 恢复的「改」一轮没有补记提议卡结果（DL-51）
    expect(r([{ kind: 'edit', ops: [] }]).result).toBe('改动（已随设计保存）')
  })
})

describe('DA-21 折叠行的问题与上下文包的最近几轮同源', () => {
  it('同一个 questionOf：空白压成一个、截到 120 字，只贴图写「贴了 N 张图」；recentRounds 的问题与折叠行逐字相同', () => {
    const long = user('u1', `第一行\n\n  ${'问'.repeat(200)}`)
    const pics = user('u2', '  ', 2)
    const t = [long, agent('a1', [{ kind: 'answer', parts: [{ text: '答。' }] }]), pics, agent('a2', [{ kind: 'answer', parts: [{ text: '看了。' }] }])]
    expect(questionOf(pics as Extract<DialogueEntry, { role: 'user' }>)).toBe('（贴了 2 张图）')
    const q = questionOf(long as Extract<DialogueEntry, { role: 'user' }>)
    expect(q.startsWith('第一行 问')).toBe(true)
    expect(q.length).toBe(MEMORY_LIMITS.chars + 1)
    expect(turnsOf(t).map(x => x.question)).toEqual(recentRounds(t).map(x => x.question))
  })
})

describe('DA-22 旧轮折叠', () => {
  const view = (n: number, restored: boolean): TurnView[] =>
    Array.from({ length: n }, (_, k) => ({ start: k, end: k + 1, question: `q${k}`, result: '', tone: '', restored }))
  it('最近 MEMORY_LIMITS.rounds（3）轮展开、其余折叠——与上下文包带的最近几轮同一个数', () => {
    expect(MEMORY_LIMITS.rounds).toBe(3)
    expect(openTurns(view(6, true))).toEqual([false, false, false, true, true, true])
    expect(openTurns(view(2, true))).toEqual([true, true])
  })
  it('本次打开页面后说的轮（不是从设计目录恢复的）都展开', () => {
    const turns = [...view(4, true), ...view(3, false).map((t, k) => ({ ...t, start: 4 + k }))]
    expect(openTurns(turns)).toEqual([false, false, false, false, true, true, true])
    // 转录里有恢复的一轮 → 那一轮 restored
    const t = turnsOf([user('u', 'q'), agent('a', [], { restored: true }), user('u2', 'q2'), agent('a2', [])])
    expect(t.map(x => x.restored)).toEqual([true, false])
    // 恢复的出错一轮（没有回答条目）：提问条目带 restored
    const back = transcriptEntries([
      { turn: 't1', request: { mode: 'edit', anchor: { kind: 'none' }, text: 'q', images: [] }, result: { type: 'error', message: 'x' } },
    ])
    expect(turnsOf(back).map(x => [x.result, x.restored])).toEqual([['出错', true]])
  })
})

describe('DA-24 部分生效与没落写进摘要', () => {
  it('有张没落或有条没收下 = 部分生效（警示）；整轮没落 = 没落（警示）', () => {
    const r = (o: unknown) => turnResult([user('u', 'q'), agent('a', [], { outcome: o as never })])
    expect(r(proposal([1], { failed: [{ sheet: 'root', reason: 'x', ops: 2 }] }))).toEqual({ result: '部分生效', tone: 'warn' })
    expect(r(proposal([1], { skipped: ['第 2 条：x'] }))).toEqual({ result: '部分生效', tone: 'warn' })
    expect(r({ kind: 'proposal', applied: false, reasons: ['x'] })).toEqual({ result: '没落', tone: 'warn' })
  })
})
