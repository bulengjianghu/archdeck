/**
 * 对话会话的转移函数（T1.3，DL-12；DA-1、DA-2、DA-11）：发送、排队、停止、换锚点、换视角各一条规则，外加 agent 事件的落法。
 */
import { describe, expect, it } from 'vitest'
import { anchorOf, dialogueTransition, EMPTY_DIALOGUE, modeFor, transcriptEntries, type DialogueInput, type DialogueState } from '../../src/state/desk/dialogue'
import type { AgentBlock, Anchor, DiagramCheck, TranscriptRecord } from '../../src/model'

const M: Anchor = { kind: 'module', module: 'state.desk' }
const N: Anchor = { kind: 'module', module: 'model' }
const ask = (text: string): DialogueInput => ({ text, mode: 'ask', images: [] })
const at = (s: Partial<DialogueState> = {}): DialogueState => ({ ...EMPTY_DIALOGUE, anchor: M, ...s })
const go = (s: DialogueState, ...actions: Parameters<typeof dialogueTransition>[1][]) => actions.reduce(dialogueTransition, s)

describe('DL-12 对话会话', () => {
  it('发送：空闲时记下用户条目（带此刻锚点）、进入运行、清草稿；空输入不发', () => {
    const s = go(at({ draft: '为什么？' }), { type: 'send', input: ask('为什么？') })
    expect(s.transcript).toEqual([{ id: 'u1', role: 'user', anchor: M, input: ask('为什么？') }])
    expect(s.run).toEqual({ status: 'running', turn: 's-t1', live: '', mode: 'ask' })
    expect(s.draft).toBe('')
    expect(go(at(), { type: 'send', input: ask('  ') })).toEqual(at())
  })

  it('排队：运行中再发的进队列；这一轮说完按序接着发，回答挂在提问那刻的锚点上', () => {
    let s = go(at(), { type: 'send', input: ask('一') }, { type: 'send', input: ask('二') })
    expect(s.queue).toEqual([ask('二')])
    expect(s.transcript).toHaveLength(1)
    s = go(s, { type: 'setAnchor', anchor: N }, { type: 'event', event: { turn: 's-t1', type: 'text', text: '片段' } })
    expect(s.run).toMatchObject({ live: '片段' })
    s = go(s, { type: 'event', event: { turn: 's-t1', type: 'done', blocks: [] } })
    expect(s.transcript.map(e => e.role)).toEqual(['user', 'agent', 'user'])
    expect(s.transcript[1]).toMatchObject({ anchor: M, text: '片段' })
    expect(s.transcript[2]).toMatchObject({ anchor: N, input: ask('二') })
    expect(s.queue).toEqual([])
    expect(s.run).toMatchObject({ status: 'running' })
  })

  it('停止：这一轮什么都不落（只记一条「已停止」），排队的输入退回草稿不自动发；迟到的事件不认', () => {
    let s = go(
      at({ draft: '' }),
      { type: 'send', input: ask('一') },
      { type: 'send', input: ask('二') },
      { type: 'event', event: { turn: 's-t1', type: 'text', text: '说到一半' } },
    )
    s = go(s, { type: 'stop' })
    expect(s.run).toEqual({ status: 'idle' })
    expect(s.transcript.map(e => e.role)).toEqual(['user', 'stopped'])
    expect(s.transcript[1]).toMatchObject({ reason: 'stopped' })
    expect(s.draft).toBe('二')
    expect(s.queue).toEqual([])
    expect(go(s, { type: 'event', event: { turn: 's-t1', type: 'done', blocks: [] } })).toBe(s)
    // 超时视同停止
    const t = go(at(), { type: 'send', input: ask('一') }, { type: 'event', event: { turn: 's-t1', type: 'stopped', reason: 'timeout' } })
    expect(t.transcript.at(-1)).toMatchObject({ role: 'stopped', reason: 'timeout' })
  })

  it('换锚点：锚点变、转录不变；同一锚点不产生新值', () => {
    const s = go(at(), { type: 'send', input: ask('一') }, { type: 'event', event: { turn: 's-t1', type: 'done', blocks: [] } })
    const moved = go(s, { type: 'setAnchor', anchor: N })
    expect(moved.anchor).toEqual(N)
    expect(moved.transcript).toBe(s.transcript)
    expect(go(moved, { type: 'setAnchor', anchor: { kind: 'module', module: 'model' } })).toBe(moved)
  })

  it('换视角：只换锚点（回放中为步骤），转录、运行中的一轮与队列不动', () => {
    const s = go(at(), { type: 'send', input: ask('一') }, { type: 'send', input: ask('二') })
    const step: Anchor = { kind: 'step', scenario: 'sc', frame: 'f1', from: 'a', to: 'b' }
    const r = go(s, { type: 'setPerspective', perspective: 'structure', anchor: step })
    expect(r).toMatchObject({ perspective: 'structure', anchor: step, run: s.run, queue: s.queue, transcript: s.transcript })
  })

  it('错误：记一条错误卡，会话不受影响、可重发；重讲只对模块，锚点不是模块时按「问」发', () => {
    const s = go(at(), { type: 'send', input: ask('一') }, { type: 'event', event: { turn: 's-t1', type: 'error', message: '崩溃' } })
    expect(s.transcript.at(-1)).toMatchObject({ role: 'error', message: '崩溃' })
    expect(s.run).toEqual({ status: 'idle' })
    expect(modeFor({ kind: 'none' }, 'renarrate')).toBe('ask')
    const r = go(at({ anchor: { kind: 'none' } }), { type: 'send', input: { text: '重讲', mode: 'renarrate', images: [] } })
    expect(r.run).toMatchObject({ mode: 'ask' })
  })

  it('主语 → 锚点（第二十七轮审核 F4）：模块、步骤（带两端）、系统、关系、束（两端与层次）、场景、其他对象；没有主语为无', () => {
    expect(anchorOf({ kind: 'module', id: 'm' }, null)).toEqual({ kind: 'module', module: 'm' })
    expect(anchorOf({ kind: 'step', id: 'f1' }, { scenario: 'sc', frame: { id: 'f1', from: 'a', to: 'b', label: 'x' } })).toEqual({
      kind: 'step',
      scenario: 'sc',
      frame: 'f1',
      from: 'a',
      to: 'b',
      label: 'x',
    })
    expect(anchorOf({ kind: 'relation', id: 'r' }, null)).toEqual({ kind: 'relation', relation: 'r' })
    expect(anchorOf({ kind: 'system' }, null)).toEqual({ kind: 'system' })
    expect(anchorOf({ kind: 'pair', id: 'a=>b' }, null, null, 'lv')).toEqual({ kind: 'pair', from: 'a', to: 'b', level: 'lv' })
    expect(anchorOf({ kind: 'scenario', id: 'sc' }, null)).toEqual({ kind: 'scenario', scenario: 'sc' })
    expect(anchorOf({ kind: 'file', id: 'src/a.ts' }, null)).toEqual({ kind: 'object', ref: 'file:src/a.ts' })
    // 下钻后无选中：主语是当前父模块，锚点就是那个模块（S4）
    expect(anchorOf({ kind: 'module', id: 'state.desk.browse' }, null)).toEqual({ kind: 'module', module: 'state.desk.browse' })
    // 草图里仍由当前张兜底
    expect(anchorOf({ kind: 'system' }, null, 'root')).toEqual({ kind: 'module', module: 'root', sheet: 'root' })
    expect(anchorOf(null, null)).toEqual({ kind: 'none' })
  })
})

describe('DL-51 设计里对话的读回', () => {
  const S: Anchor = { kind: 'module', module: 'state.desk.edit.dialogue', sheet: 'state.desk.edit.dialogue' }
  const records: TranscriptRecord[] = [
    {
      turn: 'x-t1',
      request: { mode: 'edit', anchor: S, text: '加四个框', images: [] },
      result: { type: 'done', blocks: [{ kind: 'edit', summary: '新增四个框', ops: [] }] },
    },
    {
      turn: 'x-t2',
      request: { mode: 'ask', anchor: S, text: '画一张图', images: [{ name: '01.png', type: 'image/png', dataUrl: 'data:image/png;base64,AA==' }] },
      result: { type: 'done', blocks: [{ kind: 'diagram', svg: '<svg/>', caption: '图' }] },
    },
    { turn: 'x-t3', request: { mode: 'ask', anchor: S, text: '再问', images: [] }, result: { type: 'error', message: '403' } },
    { turn: 'x-t4', request: { mode: 'ask', anchor: S, text: '停', images: [] }, result: { type: 'stopped', reason: 'timeout' } },
  ]
  it('落盘的各轮 → 每轮一对条目，带当时的锚点；贴图原样；机制图按给的检查判一次', () => {
    const check = (blocks: readonly AgentBlock[]): Record<number, DiagramCheck> =>
      blocks.some(b => b.kind === 'diagram') ? { 0: { ok: false, reasons: ['不合格'] } } : {}
    const entries = transcriptEntries(records, check)
    expect(entries.map(e => e.role)).toEqual(['user', 'agent', 'user', 'agent', 'user', 'error', 'user', 'stopped'])
    expect(entries[0]).toMatchObject({ role: 'user', anchor: S, input: { text: '加四个框', mode: 'edit' } })
    expect(entries[2]).toMatchObject({ input: { images: [{ name: '01.png' }] } })
    expect(entries[1]).not.toHaveProperty('diagrams')
    expect(entries[3]).toMatchObject({ diagrams: { 0: { ok: false } } })
    expect(entries[5]).toMatchObject({ role: 'error', message: '403' })
    expect(entries[7]).toMatchObject({ role: 'stopped', reason: 'timeout' })
  })
  it('收尾 S3：补记了提议卡结果的「改」一轮恢复后带着结果（号与牵动）；恢复的回答都标 restored', () => {
    const outcome = { kind: 'proposal' as const, applied: true as const, round: 1, numbers: [1, 2], impact: { modules: 3, scenarios: 0, fresh: false } }
    const entries = transcriptEntries([{ ...records[0], outcome }, records[1]])
    expect(entries[1]).toMatchObject({ role: 'agent', restored: true, outcome })
    expect(entries[3]).toMatchObject({ role: 'agent', restored: true })
    expect(entries[3]).not.toHaveProperty('outcome')
  })
  it('restore：只在转录为空、空闲时整份放进来；之后照常追加', () => {
    const entries = transcriptEntries(records)
    const s = go(at(), { type: 'restore', entries })
    expect(s.transcript).toHaveLength(8)
    expect(go(s, { type: 'restore', entries: entries.slice(0, 2) }).transcript).toHaveLength(8)
    const busy = go(at(), { type: 'send', input: ask('一') })
    expect(go(busy, { type: 'restore', entries }).transcript).toHaveLength(1)
    const next = go(s, { type: 'send', input: ask('接着问') })
    expect(next.transcript.at(-1)).toMatchObject({ role: 'user', input: { text: '接着问' } })
  })
})

describe('DL-102、DL-103 主语芯片与多条对话（第二十七轮，ADR-0092）', () => {
  const done = (s: DialogueState) => {
    const r = s.run
    return r.status === 'running' ? dialogueTransition(s, { type: 'event', event: { turn: r.turn, type: 'done', blocks: [] } }) : s
  }
  it('芯片 ✕：下一句不带主语（锚点按「无」发，重讲退回问）；发出即复原；主语换了也复原', () => {
    const off = go(at(), { type: 'setUnanchored', on: true })
    expect(off.unanchored).toBe(true)
    const sent = go(off, { type: 'send', input: ask('整体呢？') })
    expect(sent.transcript[0].anchor).toEqual({ kind: 'none' })
    expect(sent.unanchored).toBeUndefined()
    expect(go(off, { type: 'setAnchor', anchor: N }).unanchored).toBeUndefined()
    expect(go(off, { type: 'setUnanchored', on: false })).toEqual(at())
    const re = go(at({ mode: 'renarrate' }), { type: 'setUnanchored', on: true }, { type: 'send', input: { text: '重讲', mode: 'renarrate', images: [] } })
    expect(re.run).toMatchObject({ mode: 'ask' })
  })
  it('草图里锚点由当前张兜底，✕ 不起作用', () => {
    const s = go(
      at({ perspective: 'sketch', mode: 'edit' }),
      { type: 'setUnanchored', on: true },
      { type: 'send', input: { text: '改', mode: 'edit', images: [] } },
    )
    expect(s.transcript[0].anchor).toEqual(M)
  })
  it('换主语不清空：对话是一条连续的线，转录各条记着当时的锚点', () => {
    const s = go(done(go(at(), { type: 'send', input: ask('一') })), { type: 'setAnchor', anchor: N })
    expect(s.transcript).toHaveLength(2)
    expect(s.anchor).toEqual(N)
  })
  it('新对话：当前的收进 threads（标题取第一问），转录清空；空对话、AI 回合中不收', () => {
    const one = done(go(at(), { type: 'send', input: ask('DeskState 和状态规则是什么关系？\n第二行') }))
    const fresh = go(one, { type: 'newThread' })
    expect(fresh.transcript).toEqual([])
    expect(fresh.threads).toEqual([{ id: expect.any(String), title: 'DeskState 和状态规则是什么关系？', transcript: one.transcript }])
    expect(go(fresh, { type: 'newThread' })).toBe(fresh)
    const busy = go(at(), { type: 'send', input: ask('一') })
    expect(go(busy, { type: 'newThread' })).toBe(busy)
  })
  it('找回：与当前对换（当前非空时收进去）；轮次编号不回退（seq 单调）', () => {
    const one = done(go(at(), { type: 'send', input: ask('一') }))
    const two = done(go(go(one, { type: 'newThread' }), { type: 'send', input: ask('二') }))
    const back = go(two, { type: 'switchThread', id: two.threads![0].id })
    expect(back.transcript).toEqual(one.transcript)
    expect(back.threads!.map(t => t.title)).toEqual(['二'])
    expect(back.seq).toBeGreaterThan(two.seq)
    expect(go(back, { type: 'switchThread', id: 'nope' })).toBe(back)
  })
})
