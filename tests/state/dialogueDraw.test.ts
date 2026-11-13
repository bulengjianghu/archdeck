/**
 * 答案一键变设计稿（第二十三轮 R3，DA-14、DL-57、DL-58，ADR-0065）：问答卡的可画方案（协议宽进）、「按方案画」的输入带原问答、
 * 草图里直接以「改」发出、锁定时不画、当前版本上交给「新建设计 / 选进行中的设计」。
 */
import { shallowRef } from 'vue'
import { describe, expect, it } from 'vitest'
import { buildContextPack, DRAW_ANSWER_LIMIT, drawRequest, loadModel, MAX_ANSWER_OPTIONS, parseBlock, type AgentBlock } from '../../src/model'
import { createDialogue, type AgentPush, type AgentTransport, type DialogueSketchPort } from '../../src/state/desk/dialogue'

const OPTS = [
  { label: '方案 A：按读写拆', plan: '把 state.desk.edit 拆成会话与施用两块' },
  { label: '方案 C：按领域拆', plan: '编辑相关的全部下放到 state.desk.edit 一组' },
]
const ANSWER: AgentBlock = { kind: 'answer', parts: [{ text: '结论：两种分法混在一层。' }, { text: '可以这样拆。', inferred: true }], options: OPTS }

describe('DL-57 可画的方案', () => {
  it('协议宽进：缺 label 或 plan 的丢掉、首尾空白去掉、至多 4 个；没有时不带 options', () => {
    const raw = [
      { label: ' 甲 ', plan: ' 做甲 ' },
      { label: '乙' },
      { plan: '丙' },
      ...Array.from({ length: 6 }, (_, i) => ({ label: `L${i}`, plan: `P${i}` })),
    ]
    const r = parseBlock({ kind: 'answer', parts: [{ text: 'x' }], options: raw })
    expect(r.ok && r.value.kind === 'answer' && r.value.options).toHaveLength(MAX_ANSWER_OPTIONS)
    expect(r.ok && r.value.kind === 'answer' && r.value.options?.[0]).toEqual({ label: '甲', plan: '做甲' })
    expect(parseBlock({ kind: 'answer', parts: [{ text: 'x' }], options: 'no' })).toEqual({ ok: true, value: { kind: 'answer', parts: [{ text: 'x' }] } })
  })

  it('「问」的输出约定写明 options 与什么时候写（能画到草图上的方案）；草图里（DL-72 合一）只回答时同样写', () => {
    const { index } = loadModel([{ path: 'm.yaml', text: 'system: { id: s, name: S }\nmodules: [{ id: p, name: P }]' }])
    const ask = buildContextPack(index, { project: 's', anchor: { kind: 'module', module: 'p' }, mode: 'ask', text: 'x' }).output.join('\n')
    expect(ask).toContain('"options"')
    expect(ask).toContain('画成设计稿')
    const edit = buildContextPack(index, { project: 's', anchor: { kind: 'module', module: 'p' }, mode: 'edit', text: 'x' }).output.join('\n')
    expect(edit).toContain('"options"')
    expect(edit).toContain('只回答、没改图时')
  })

  it('「按方案画」的输入：方案短名与 plan 在前，原问答（问题、回答段落，推断标出）在后；回答超出截断', () => {
    const t = drawRequest(OPTS[1], '为什么分在一层？', [{ text: '结论。' }, { text: '推一下。', inferred: true }])
    expect(t.split('\n')[0]).toBe('按「方案 C：按领域拆」画成设计稿：编辑相关的全部下放到 state.desk.edit 一组')
    expect(t).toContain('问：为什么分在一层？')
    expect(t).toContain('答：结论。\n\n（推断）推一下。')
    const long = drawRequest(OPTS[0], 'q', [{ text: '字'.repeat(DRAW_ANSWER_LIMIT + 50) }])
    expect(long).toContain('…（截断）')
    expect(long.length).toBeLessThan(DRAW_ANSWER_LIMIT + 200)
  })
})

function harness(sketch?: Partial<DialogueSketchPort>, lock?: string) {
  let push: (e: AgentPush) => void = () => {}
  const sent: { mode: string; text: string; design?: string }[] = []
  const transport: AgentTransport = {
    turn: async (_p, req) => (sent.push(req), { ok: true }),
    stop: async () => {},
    subscribe: (_p, cb) => ((push = cb), () => {}),
  }
  let opened = 0
  const port: DialogueSketchPort | undefined = sketch
    ? {
        active: () => true,
        design: () => 'd1',
        mount: () => 'p',
        context: () => ({
          design: 'd1',
          mount: 'p',
          current: { id: 'd1', mount: 'p' },
          others: [],
          baseline: { modules: [], relations: [] },
          changes: [],
          principle: null,
        }),
        apply: () => undefined,
        nameOf: () => undefined,
        ...(lock ? { lock: () => lock } : {}),
        ...sketch,
      }
    : undefined
  const { index } = loadModel([{ path: 'm.yaml', text: 'system: { id: s, name: S }\nmodules: [{ id: p, name: P, children: [{ id: p.a, name: A }] }]' }])
  const d = createDialogue({
    project: 'proj',
    index: shallowRef(index),
    selection: shallowRef({ kind: 'module', id: 'p.a' }),
    step: shallowRef(null),
    perspective: shallowRef(port ? 'sketch' : 'structure'),
    transport,
    openTab: () => void opened++,
    sketch: port,
  })
  /** 先问一轮、回一张带方案的问答卡；返回那条回答的编号 */
  const answered = async () => {
    d.dispatch({ type: 'setMode', mode: 'ask' })
    d.send({ text: '为什么分在一层？', mode: 'ask', images: [] })
    await Promise.resolve()
    const run = d.state.value.run
    push({ turn: run.status === 'running' ? run.turn : '', type: 'done', blocks: [ANSWER] })
    return d.state.value.transcript.at(-1)!.id
  }
  return { d, sent, answered, opened: () => opened }
}

describe('DL-58 画成设计稿', () => {
  it('草图里（DL-73）：直接以「按方案画」加原问答作为一轮改动发出，打开对话标签；没有切模式这一步', async () => {
    const { d, sent, answered, opened } = harness({})
    const id = await answered()
    expect(d.state.value.mode).toBe('edit')
    expect(d.draw(id, 0, 1)).toEqual({ kind: 'sent' })
    await Promise.resolve()
    expect(d.state.value.mode).toBe('edit')
    expect(sent.at(-1)).toMatchObject({ mode: 'edit', design: 'd1', text: expect.stringMatching(/^按「方案 C：按领域拆」画成设计稿/) })
    expect(sent.at(-1)!.text).toContain('问：为什么分在一层？')
    expect(opened()).toBe(1)
  })

  it('设计锁定（已认可等）时不画，给出原因', async () => {
    const { d, sent, answered } = harness({}, '设计已认可，回到起草才能改')
    const id = await answered()
    const n = sent.length
    expect(d.draw(id, 0, 0)).toEqual({ kind: 'refused', reason: '设计已认可，回到起草才能改' })
    expect(sent).toHaveLength(n)
  })

  it('当前版本上：不发，给出这一轮输入与建议的挂载点（回答的锚点模块），交给「新建设计 / 选进行中的设计」；没有这个方案时拒绝', async () => {
    const { d, sent, answered } = harness()
    const id = await answered()
    const n = sent.length
    const r = d.draw(id, 0, 0)
    expect(r).toMatchObject({ kind: 'design', mount: 'p.a', text: expect.stringMatching(/^按「方案 A：按读写拆」画成设计稿/) })
    expect(sent).toHaveLength(n)
    expect(d.draw(id, 0, 9)).toEqual({ kind: 'refused', reason: '没有这个方案' })
    // 不在草图里时 drawPlan 什么都不做
    d.drawPlan('x')
    expect(sent).toHaveLength(n)
  })
})
