/**
 * 第二十四轮 A 线（ADR-0068）：回答读法宽进与读不了按原文显示（DL-74、DL-75，R8）、草图里「改 / 问」合一的意图路由（DL-72）、
 * 每轮带记忆（DL-69）、目标归人与交给人再收紧（DL-70、DL-71）、提议卡带记录（DL-67）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  answerFallbackText,
  buildContextPack,
  createProtocolReader,
  isTranscriptProposal,
  loadModel,
  parseBlock,
  reviveBlock,
  invalidBlock,
  type AgentEvent,
} from '../../src/model'

const { index } = loadModel([{ path: 'm.yaml', text: 'system: { id: s, name: S }\nmodules: [{ id: p, name: P }]' }])

/** C31 的真实原行：sketch-editor2 转录里第 5 轮（as51x58e-t5）写成 paragraphs 的问答卡，当时被记成 invalid、回答被吞 */
const C31 = fs.readFileSync(path.join(import.meta.dirname, '../fixtures/c31-paragraphs.jsonl'), 'utf8').trim()

const readAll = (text: string): AgentEvent[] => {
  const r = createProtocolReader()
  return [...text.split('\n').flatMap(l => r.feed(l)), ...r.end()]
}

describe('DL-74 问答卡读法宽进（R8）', () => {
  it('C31 原行：paragraphs 按 parts 读，四段照常显示（结论、要点、选项、追问）', () => {
    const blocks = readAll(C31).flatMap(e => (e.type === 'block' ? [e.block] : []))
    expect(blocks).toHaveLength(1)
    const b = blocks[0]
    expect(b.kind).toBe('answer')
    if (b.kind !== 'answer') return
    expect(b.parts).toHaveLength(4)
    expect(b.parts[0].text).toMatch(/^还不能产出任务/)
    expect(b.parts[3].text).toContain('可以接着问')
  })
  it('常见写法：text / content / body 字符串、字符串数组、对象数组的 content；parts 里的字符串段与 content 段', () => {
    const parts = (raw: Record<string, unknown>) => {
      const r = parseBlock({ kind: 'answer', ...raw })
      return r.ok && r.value.kind === 'answer' ? r.value.parts.map(p => p.text) : r
    }
    expect(parts({ text: '一段' })).toEqual(['一段'])
    expect(parts({ content: ['甲', '乙'] })).toEqual(['甲', '乙'])
    expect(parts({ body: [{ content: '甲', cites: [{ module: 'p', field: 'summary' }] }] })).toEqual(['甲'])
    expect(parts({ parts: ['字符串段', { content: '对象段' }] })).toEqual(['字符串段', '对象段'])
    expect(parseBlock({ kind: 'answer', paragraphs: [{ text: '甲', inferred: true }] })).toEqual({ ok: true, value: { kind: 'answer', parts: [{ text: '甲', inferred: true }] } })
    // 都没有时照旧不合法
    expect(parseBlock({ kind: 'answer', note: 'x' })).toMatchObject({ ok: false, error: '问答卡缺 parts' })
  })
  it('读回旧转录：按旧读法记成 invalid 的问答卡再读一次换回问答卡；别的 invalid 原样', () => {
    const old = invalidBlock('问答卡缺 parts', C31, 'answer')
    expect(reviveBlock(old)).toMatchObject({ kind: 'answer', parts: expect.any(Array) })
    const bad = invalidBlock('问答卡缺 parts', '{"type":"block","block":{"kind":"answer","x":1}}', 'answer')
    expect(reviveBlock(bad)).toBe(bad)
    const diag = invalidBlock('x', C31, 'diagram')
    expect(reviveBlock(diag)).toBe(diag)
  })
})

describe('DL-75 读不了的回答按原文显示', () => {
  it('取原文里的文字字段按出现顺序连成 Markdown，跳过 kind / type / module / field；不是 JSON 时就是原文', () => {
    const raw = '{"type":"block","block":{"kind":"answer","sections":[{"title":"结论","module":"p","field":"summary"},{"body":["- 要点一","- 要点二"]}]}}'
    expect(answerFallbackText(raw)).toBe('结论\n\n- 要点一\n\n- 要点二')
    expect(answerFallbackText('不是 JSON 的原文 ')).toBe('不是 JSON 的原文')
  })
})

describe('DL-55 篇幅约 500 字（负责人 2026-11-13 改）', () => {
  it('「问」与「改」的写法都是约 500 字以内，保留一句结论与 3 个要点', () => {
    for (const mode of ['ask', 'edit'] as const) {
      const out = buildContextPack(index, { project: 's', anchor: { kind: 'module', module: 'p' }, mode, text: 'x' }).output.join('\n')
      expect(out).toContain('约 500 字以内')
      expect(out).not.toContain('300 字')
    }
  })
})

describe('DL-72 草图里「改 / 问」合一：意图路由', () => {
  const edit = buildContextPack(index, { project: 's', anchor: { kind: 'module', module: 'p' }, mode: 'edit', text: 'x' }).output.join('\n')
  it('「改」的约定写明按意图出块：命令句出改动块、要图解路由到图解段、其余只回答不出改动块；拿不准按提问', () => {
    for (const k of ['没有「改 / 问」之分', '命令句', '出改动块（edit）', '要图解的', '图解段', '只回问答卡，不出改动块', '拿不准是不是要你改时，按提问处理']) expect(edit).toContain(k)
  })
  it('草图里的回答也带问答卡格式与可画的方案（段落写在 parts）', () => {
    expect(edit).toContain('"kind":"answer","parts"')
    expect(edit).toContain('不要写成 paragraphs')
    expect(edit).toContain('"options"')
  })
  it('当前版本上的「问 / 重讲」约定不带意图路由', () => {
    for (const mode of ['ask', 'renarrate'] as const) {
      const out = buildContextPack(index, { project: 's', anchor: { kind: 'module', module: 'p' }, mode, text: 'x' }).output.join('\n')
      expect(out).not.toContain('没有「改 / 问」之分')
    }
  })
})

describe('DL-67、DL-70、DL-71 记录操作、目标归人、交给人再收紧', () => {
  const edit = buildContextPack(index, { project: 's', anchor: { kind: 'module', module: 'p' }, mode: 'edit', text: 'x' }).output.join('\n')
  it('「改」的约定教四个记录操作、目标只交草稿、能写进记录的不交给人', () => {
    for (const k of ['"op":"noteDecision"', '"op":"noteLineage"', '"op":"noteOpen"', '"op":"closeOpen"', '"closes":"q<N>"', '"goal":"改后的目标全文草稿"', '能写进设计记录的（决定、血缘、待定）一律写进记录，不再列进交给人'])
      expect(edit).toContain(k)
    expect(edit).not.toContain('如 design.yaml 的 goal、questions，暂时没有操作可改')
  })
  it('交给人块的条目可带 goal（多行原样，只去首尾空白）；空 goal 丢掉', () => {
    const r = parseBlock({ kind: 'handoff', items: [{ text: '目标要收窄', goal: '  拆开编辑组\n不动对话会话  ' }, { text: 'b', goal: ' ' }] })
    expect(r).toEqual({ ok: true, value: { kind: 'handoff', items: [{ text: '目标要收窄', goal: '拆开编辑组\n不动对话会话' }, { text: 'b' }] } })
  })
  it('提议卡结果可带 record（随转录落盘与读回时都校验形状）', () => {
    const base = { kind: 'proposal', applied: true, round: 1, numbers: [1], impact: { modules: 0, scenarios: 0, fresh: true } }
    expect(isTranscriptProposal({ ...base, record: { written: ['记决定 d1：x'], skipped: [] } })).toBe(true)
    expect(isTranscriptProposal({ ...base, record: { written: 'x' } })).toBe(false)
    expect(isTranscriptProposal({ kind: 'proposal', applied: false, reasons: ['r'], record: { written: [], skipped: ['第 1 条：x'] } })).toBe(true)
  })
})

describe('DL-69 每轮带记忆', () => {
  it('设计里：包带设计记录全文与至多 3 轮摘要，约定要求以记录为准、不读整份转录；当前版本上与重讲不带', () => {
    const recent = [1, 2, 3, 4].map(n => ({ question: `q${n}`, conclusion: `c${n}` }))
    const pack = buildContextPack(index, { project: 's', anchor: { kind: 'module', module: 'p' }, mode: 'edit', text: 'x', memory: { record: 'notes: {}', recent } })
    expect(pack.memory).toEqual({ record: 'notes: {}', recent: recent.slice(1) })
    expect(pack.output.join('\n')).toContain('memory.record 是这份设计的设计记录全文')
    const plain = buildContextPack(index, { project: 's', anchor: { kind: 'module', module: 'p' }, mode: 'ask', text: 'x' })
    expect(plain.memory).toBeNull()
    expect(plain.output.join('\n')).not.toContain('memory.record')
    const re = buildContextPack(index, { project: 's', anchor: { kind: 'module', module: 'p' }, mode: 'renarrate', text: 'x', memory: { record: null, recent } })
    expect(re.memory).toBeNull()
  })
})
