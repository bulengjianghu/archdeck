/**
 * 对话的模型层（第二十一轮波 1）：薄协议（DL-11）、上下文包三种锚点的快照（DL-14）、引用解析（DL-13）、梳理卡（DL-15）、重讲的三问判别与讲法要求（DL-8）。
 */
import { describe, expect, it } from 'vitest'
import {
  ANCHOR_KINDS,
  buildContextPack,
  digestView,
  formatNotes,
  judgeRenarrate,
  loadModel,
  mergeNotes,
  packPrompt,
  parseBlock,
  parseEventLine,
  parseNotes,
  readCitation,
  resolveCitation,
  THREE_QUESTIONS,
  type RawFile,
  type RenarrateBlock,
} from '../../src/model'
import { FROZEN_MODEL_ROOT, SELF } from '../fixtures/frozen'

const YAML = `
system: { id: s, name: 系统, description: 一个用来测试对话的系统 }
modules:
  - id: p
    name: 父模块
    summary: 给宿主一次可靠的会话
    responsibility: 父模块的职责。
    principle: 命令走单通道
    invariants: [命令单通道串行施用]
    children:
      - { id: p.a, name: 甲, summary: 按序施用全部命令, invariants: [甲只读不写会话状态] }
      - { id: p.b, name: 乙, summary: 决定会话变成什么 }
  - { id: q, name: 别处, summary: 提供别处的能力 }
interfaces:
  - { id: if1, name: 施用口, owner: p.a, signature: apply(cmd) }
relations:
  - { id: r1, from: p.a, to: p.b, type: commands, description: 交给决定 }
  - { id: r2, from: p.b, to: q, type: queries }
`
const page = (body: string) => `<!doctype html><html><head><meta charset="utf-8"><title>t</title></head><body><h1>父模块</h1>${body}</body></html>`
const P_HTML = page('<p><span data-arch="p" data-field="summary"></span>，然后 <span data-arch="p.a">甲</span>。</p>')
const files = (extra: Record<string, string> = { 'explainers/p.html': P_HTML }): RawFile[] => [
  { path: 'modules/m.yaml', text: YAML },
  ...Object.entries(extra).map(([path, text]) => ({ path, text })),
]
const { index } = loadModel(files())

describe('DL-11 薄协议', () => {
  it('三种事件；空行跳过；不是 JSON、不认识的类型、块不合法都给出原因', () => {
    expect(parseEventLine('  ')).toBeNull()
    expect(parseEventLine('{"type":"done"}')).toEqual({ ok: true, value: { type: 'done' } })
    expect(parseEventLine('{"type":"text","text":"x"}')).toEqual({ ok: true, value: { type: 'text', text: 'x' } })
    expect(parseEventLine('hello')).toMatchObject({ ok: false })
    expect(parseEventLine('{"type":"tool"}')).toMatchObject({ ok: false, error: expect.stringContaining('tool') })
    expect(parseEventLine('{"type":"block","block":{"kind":"answer","parts":[]}}')).toMatchObject({ ok: false })
  })

  it('问答卡的引用只认 {module, field}，field 取固定几种（DA-12：补齐 abstraction 等；不认识的那条丢掉、回答照常）；梳理卡只有四组', () => {
    expect(parseBlock({ kind: 'answer', parts: [{ text: 'a', cites: [{ module: 'p', field: 'summary' }], inferred: true }] })).toMatchObject({ ok: true })
    expect(parseBlock({ kind: 'answer', parts: [{ text: 'a', cites: [{ module: 'p', field: 'code' }, { module: 'p', field: 'abstraction' }] }] })).toEqual({
      ok: true,
      value: { kind: 'answer', parts: [{ text: 'a', cites: [{ module: 'p', field: 'abstraction' }] }] },
    })
    // 没有 text 的段丢掉；一段都不剩才算这块不合法
    expect(parseBlock({ kind: 'answer', parts: [{ cites: [] }, { text: 'b' }] })).toEqual({ ok: true, value: { kind: 'answer', parts: [{ text: 'b' }] } })
    expect(parseBlock({ kind: 'answer', parts: [{ text: ' ' }] })).toMatchObject({ ok: false })
    expect(parseBlock({ kind: 'digest', groups: { matched: [{ label: 'x' }] } })).toMatchObject({ ok: true })
    expect(parseBlock({ kind: 'digest', groups: { matched: [], weird: [] } })).toMatchObject({ ok: false, error: expect.stringContaining('weird') })
  })
})

describe('DL-14 上下文包（三种锚点）', () => {
  const facts = { ca: 2, ce: 1, instability: 0.33, impactIn: 3, cycles: 0 }

  it('模块锚点：骨架字段（职责、一句话、原则、不变式、子模块、关系、接口）、它的题解、代码事实摘要、可用查询', () => {
    const pack = buildContextPack(index, { project: 's', anchor: { kind: 'module', module: 'p' }, mode: 'ask', text: '为什么这样分？', facts })
    expect(pack).toMatchSnapshot()
    expect(pack.explainer?.path).toBe('explainers/p.html')
  })

  it('步骤锚点：两端模块的骨架，锚点带两端与场景名；没有题解', () => {
    const pack = buildContextPack(index, {
      project: 's',
      anchor: { kind: 'step', scenario: 'sc', frame: 'f1', from: 'p.a', to: 'p.b', label: '施用' },
      mode: 'ask',
      text: '这一步谁负责？',
    })
    expect(pack).toMatchSnapshot()
    expect(pack.skeleton.map(m => m.id)).toEqual(['p.a', 'p.b'])
  })

  it('无选中：系统根与第二级的概览', () => {
    const pack = buildContextPack(index, { project: 's', anchor: { kind: 'none' }, mode: 'ask', text: '这个系统分几块？' })
    expect(pack).toMatchSnapshot()
    expect(pack.skeleton[0].children?.map(c => c.id)).toEqual(['p', 'q'])
  })

  it('重讲带讲法要求与重讲的输出约定；问不带讲法要求；提示文本附整个包', () => {
    const r = buildContextPack(index, { project: 's', anchor: { kind: 'module', module: 'p' }, mode: 'renarrate', text: '方向反了', notes: ['先讲结论'] })
    expect(r.notes).toEqual(['先讲结论'])
    expect(r.output.join('\n')).toContain('"kind":"renarrate"')
    expect(buildContextPack(index, { project: 's', anchor: { kind: 'module', module: 'p' }, mode: 'ask', text: '?', notes: ['x'] }).notes).toEqual([])
    expect(packPrompt(r)).toContain('"protocol": "arch-agent/1"')
  })
})

describe('DL-13 引用解析', () => {
  it('成功：原文由架构台从描述填（一句话、职责、不变式、接口、关系、题解）', () => {
    expect(resolveCitation(index, { module: 'p', field: 'summary' })).toEqual({ ok: true, module: 'p', name: '父模块', field: 'summary', text: '给宿主一次可靠的会话' })
    expect(resolveCitation(index, { module: 'p.a', field: 'interfaces' })).toMatchObject({ ok: true, text: '施用口：apply(cmd)' })
    expect(resolveCitation(index, { module: 'p.b', field: 'relations' })).toMatchObject({ ok: true, text: '乙 → 别处（queries）；甲 → 乙（commands）：交给决定' })
    expect(resolveCitation(index, { module: 'p', field: 'explainer' })).toMatchObject({ ok: true })
  })

  it('失败：模块不存在、字段在描述里是空的、没有题解——不替 AI 补', () => {
    expect(resolveCitation(index, { module: 'nope', field: 'summary' })).toMatchObject({ ok: false, reason: expect.stringContaining('不存在') })
    expect(resolveCitation(index, { module: 'q', field: 'responsibility' })).toMatchObject({ ok: false, reason: expect.stringContaining('空的') })
    expect(resolveCitation(index, { module: 'q', field: 'explainer' })).toMatchObject({ ok: false })
  })
})

describe('DL-15 梳理卡', () => {
  it('四组按固定次序与标题；模块名从描述取，描述里没有的标出；不确定计数', () => {
    const v = digestView(index, {
      kind: 'digest',
      groups: {
        matched: [{ label: '父', modules: ['p'] }],
        mismatched: [{ label: '甲乙', modules: ['p.a', 'p.b'], note: '一个框两个模块' }],
        extra: [{ label: '缓存', modules: ['cache'], uncertain: true }],
        missing: [{ label: '别处', modules: ['q'] }],
      },
    })
    expect(v.groups.map(g => g.title)).toEqual(['对上', '对不上', '多', '少'])
    expect(v.groups[1].items[0].modules.map(m => m.name)).toEqual(['甲', '乙'])
    expect(v.groups[2].items[0]).toMatchObject({ uncertain: true, modules: [{ id: 'cache', known: false }] })
    expect(v).toMatchObject({ total: 4, uncertain: 1 })
  })
})

describe('DL-8 重讲', () => {
  const block = (extra: Record<string, unknown> = {}, html = P_HTML.replace('</h1>', '</h1><p>新讲法</p>')): RenarrateBlock =>
    ({ kind: 'renarrate', module: 'p', notes: ['箭头从调用方指向被调方'], html, ...extra }) as RenarrateBlock

  it('三问判别表：题解与讲法要求三否；职责、一句话、不变式、关系、接口至少一问为是', () => {
    for (const k of ['html', 'notes']) expect(Object.values(THREE_QUESTIONS[k]).some(Boolean)).toBe(false)
    for (const k of ['summary', 'responsibility', 'invariants', 'relations', 'interfaces']) expect(Object.values(THREE_QUESTIONS[k]).some(Boolean)).toBe(true)
  })

  it('只动讲法：放行，路径为模块的题解', () => {
    const candidate = loadModel(files({ 'explainers/p.html': block().html })).index
    expect(judgeRenarrate(index, block(), candidate)).toEqual({ ok: true, path: 'explainers/p.html' })
  })

  it('含事实字段改动整轮拒绝：说出进了哪一问；表外的键按事实对待', () => {
    const v = judgeRenarrate(index, block({ summary: '改短的职责' }))
    expect(v).toMatchObject({ ok: false, reasons: [expect.stringContaining('进确认层指纹')] })
    expect(judgeRenarrate(index, block({ foo: 1 }))).toMatchObject({ ok: false, reasons: [expect.stringContaining('按事实对待')] })
  })

  it('新题解过同一套检查：抄写一句话原文、引用不存在的模块被拒', () => {
    const copied = block({}, P_HTML.replace('</h1>', '</h1><p>给宿主一次可靠的会话</p>'))
    expect(judgeRenarrate(index, copied, loadModel(files({ 'explainers/p.html': copied.html })).index)).toMatchObject({ ok: false })
    const bad = block({}, P_HTML.replace('</h1>', '</h1><span data-arch="ghost">鬼</span>'))
    expect(judgeRenarrate(index, bad, loadModel(files({ 'explainers/p.html': bad.html })).index)).toMatchObject({ ok: false })
  })

  it('讲法要求累积：已有的在前、新的追加、重复不记；文件一条一行，读回相同', () => {
    const first = mergeNotes([], ['先讲结论'])
    const second = mergeNotes(first, ['箭头从调用方指向被调方', '先讲结论'])
    expect(second).toEqual(['先讲结论', '箭头从调用方指向被调方'])
    expect(parseNotes(formatNotes('p', second))).toEqual(second)
  })
})

describe('DL-55 回答简短（第二十三轮 R2）', () => {
  it('「问」与「改」的输出约定都带回答的写法：一句结论、最多 3 个要点或 2–3 个选项、约 500 字（第二十四轮由 300 改）、术语白话、细节留给追问、Markdown 子集；「重讲」不带', () => {
    for (const mode of ['ask', 'edit'] as const) {
      const out = buildContextPack(index, { project: 's', anchor: { kind: 'module', module: 'p' }, mode, text: 'x' }).output.join('\n')
      for (const rule of ['一句结论', '最多 3 个要点', '2–3 个选项', '500 字', '白话', '追问', 'Markdown']) expect(out).toContain(rule)
      expect(out.indexOf('一句结论')).toBe(out.lastIndexOf('一句结论'))
    }
    expect(buildContextPack(index, { project: 's', anchor: { kind: 'module', module: 'p' }, mode: 'renarrate', text: 'x' }).output.join('\n')).not.toContain('300 字')
  })

  it('回归样例（走查里的真实问题，scripts/agent/regression/walkthrough-r23.json）：每一问的锚点在当前描述里、提示文本带问题原文与回答的写法', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const root = path.resolve(import.meta.dirname, '../..')
    const reg = JSON.parse(fs.readFileSync(path.join(root, 'scripts/agent/regression/walkthrough-r23.json'), 'utf8')) as {
      budget: { chars: number }
      questions: { mode: 'ask'; anchor: { kind: 'module'; module: string }; text: string }[]
    }
    // L54：回归样例的锚点对冻结的自描述（描述换了架构，样例不跟着改）
    const dir = path.join(FROZEN_MODEL_ROOT, SELF)
    const read = (d: string): RawFile[] =>
      fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
        const p = path.join(d, e.name)
        if (e.isDirectory()) return ['designs', 'governance'].includes(e.name) ? [] : read(p)
        return /\.(ya?ml|html)$/.test(e.name) ? [{ path: path.relative(dir, p), text: fs.readFileSync(p, 'utf8') }] : []
      })
    const desk = loadModel(read(dir)).index
    expect(reg.questions.length).toBeGreaterThanOrEqual(6)
    expect(reg.budget.chars).toBe(500)
    for (const q of reg.questions) {
      expect(desk.modules.has(q.anchor.module), q.anchor.module).toBe(true)
      const text = packPrompt(buildContextPack(desk, { project: 'h5p-arch-desk', anchor: q.anchor, mode: q.mode, text: q.text }))
      expect(text).toContain(q.text.split('\n')[0].slice(0, 15))
      expect(text).toContain('约 500 字以内')
    }
  })
})

describe('第二十七轮审核 F4：锚点跟着主语，把主语与上下文交给 AI', () => {
  it('系统：名字与系统根的概览', () => {
    const pack = buildContextPack(index, { project: 't', anchor: { kind: 'system' }, mode: 'ask', text: '?' })
    expect(pack.anchor).toMatchObject({ kind: 'system', name: '系统' })
    expect(pack.skeleton[0]?.id).toBe(index.rootId)
  })
  it('关系：两端名字与这条关系的类型、说明；两端模块的骨架', () => {
    const pack = buildContextPack(index, { project: 't', anchor: { kind: 'relation', relation: 'r1' }, mode: 'ask', text: '?' })
    expect(pack.anchor).toMatchObject({ name: '甲 → 乙', fromName: '甲', toName: '乙', relationCount: 1 })
    expect(pack.anchor.relations).toEqual([{ id: 'r1', from: 'p.a', to: 'p.b', type: 'commands', description: '交给决定' }])
    expect(pack.skeleton.map(m => m.id)).toEqual(['p.a', 'p.b'])
  })
  it('束：两端（视图节点，带前缀也认）、成员关系与条数（同一方向，子树里的都算）', () => {
    const pack = buildContextPack(index, { project: 't', anchor: { kind: 'pair', from: 'p', to: 'more:q', level: 's' }, mode: 'ask', text: '?' })
    expect(pack.anchor).toMatchObject({ name: '父模块 ⇒ 别处', relationCount: 1 })
    expect(pack.anchor.relations?.map(r => r.id)).toEqual(['r2'])
  })
  it('场景、其他对象：带名字；锚点种类在 ANCHOR_KINDS 里（接入层按它校验）', () => {
    expect(buildContextPack(index, { project: 't', anchor: { kind: 'object', ref: 'file:src/a.ts' }, mode: 'ask', text: '?' }).anchor).toMatchObject({ name: 'file:src/a.ts' })
    expect(ANCHOR_KINDS).toEqual(['module', 'step', 'system', 'relation', 'pair', 'scenario', 'object', 'none'])
  })
})

describe('第二十七轮审核 F5：引用一条关系', () => {
  it('协议：{relation} 收下（可不写 module 与 field）；关系 ID 不是字符串的丢掉', () => {
    expect(readCitation({ relation: 'r1' })).toEqual({ module: '', field: 'relation', relation: 'r1' })
    expect(readCitation({ relation: 'r1', field: 'relation', module: 'p.a' })).toEqual({ module: 'p.a', field: 'relation', relation: 'r1' })
    expect(readCitation({ relation: 3 })).toBeNull()
    expect(readCitation({ module: 'p', field: 'relation' })).toBeNull()
    expect(parseBlock({ kind: 'answer', parts: [{ text: 'a', cites: [{ relation: 'r1' }, { module: 'p', field: 'summary' }] }] })).toEqual({
      ok: true,
      value: { kind: 'answer', parts: [{ text: 'a', cites: [{ module: '', field: 'relation', relation: 'r1' }, { module: 'p', field: 'summary' }] }] },
    })
  })
  it('解析：原文是「起点 → 终点（类型）：说明」，模块取起点；关系不存在时不显示', () => {
    expect(resolveCitation(index, { module: '', field: 'relation', relation: 'r1' })).toEqual({
      ok: true,
      module: 'p.a',
      name: '甲 → 乙',
      field: 'relation',
      relation: 'r1',
      text: '甲 → 乙（commands）：交给决定',
    })
    expect(resolveCitation(index, { module: '', field: 'relation', relation: 'nope' })).toMatchObject({ ok: false })
  })
  it('提示里写了关系引用的写法', () => {
    const out = buildContextPack(index, { project: 't', anchor: { kind: 'none' }, mode: 'ask', text: '?' }).output.join('\n')
    expect(out).toContain('{"relation":"<关系 ID>"}')
  })
})
