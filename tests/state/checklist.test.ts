/** LY-18（第二十四轮 R4）认可前检查单：每类条目、跳转目标、全绿（提醒不拦）；未归层与「需要你做的事」的取数 */
import { describe, expect, it } from 'vitest'
import type { SketchDef } from '../../src/model'
import { checklist, handoffEntries, handoffKey, unassignedOf, type ChecklistInput } from '../../src/state/desk/edit/checklist'

const base: ChecklistInput = {
  unsaved: [],
  issues: [],
  unassigned: [],
  handoffs: [],
  handoffDone: new Set(),
  added: [],
  explained: new Set(),
  nameOf: id => ({ 'core.a': 'A', 'core.a.x': 'X', 'core.a.w': 'W' })[id] ?? id,
}
const run = (patch: Partial<ChecklistInput>) => checklist({ ...base, ...patch })

describe('LY-18 认可前检查单', () => {
  it('什么都没有：全绿', () => {
    expect(run({})).toMatchObject({ items: [], blocking: 0, green: true })
  })
  it('未保存的张：每张一条，跳到那一张，拦认可', () => {
    const c = run({ unsaved: ['core.a', 'root'] })
    expect(c.items).toEqual([
      { kind: 'unsaved', text: '「A」那张有未保存的改动', mount: 'core.a' },
      { kind: 'unsaved', text: '「根」那张有未保存的改动', mount: 'root' },
    ])
    expect(c.green).toBe(false)
  })
  it('校验：错误与语义提示各一条，带模块 / 关系定位；待重连另列一类', () => {
    const c = run({
      issues: [
        { mount: 'core.a', code: 'sketch.duplicate-id', message: 'ID 重复', target: { module: 'core.a.x' } },
        { mount: 'core.a', code: 'sketch.pending', message: '…', target: { relation: 'rel.x-y' } },
      ],
    })
    expect(c.items).toEqual([
      { kind: 'invalid', text: 'ID 重复', mount: 'core.a', module: 'core.a.x' },
      { kind: 'pending', text: '关系「rel.x-y」待重连（「A」那张）', mount: 'core.a', relation: 'rel.x-y' },
    ])
    expect(c.counts).toMatchObject({ invalid: 1, pending: 1 })
    expect(c.blocking).toBe(2)
  })
  it('未归层：每个模块一条，跳到那一张并选中它', () => {
    const c = run({ unassigned: [{ mount: 'core.a', module: 'core.a.x' }] })
    expect(c.items).toEqual([{ kind: 'unassigned', text: 'X 没有归层（「A」那张）', mount: 'core.a', module: 'core.a.x' }])
    expect(c.green).toBe(false)
  })
  it('需要你做的事：没勾的才列；同一条（同句同去处）只列一次；勾了即消失', () => {
    const h = { key: handoffKey({ text: '跑 arch own', command: 'npm run arch -- own' }), text: '跑 arch own' }
    const g = { key: handoffKey({ text: '看一下 X', module: 'core.a.x' }), text: '看一下 X', module: 'core.a.x' }
    const c = run({ handoffs: [h, g, h] })
    expect(c.items.map(x => x.text)).toEqual(['跑 arch own', '看一下 X'])
    expect(c.items[1]).toMatchObject({ kind: 'handoff', module: 'core.a.x', handoff: g.key })
    expect(run({ handoffs: [h, g], handoffDone: new Set([h.key, g.key]) }).green).toBe(true)
  })
  it('没有图解的新模块：只提醒、不拦（全绿照样成立）；有图解的不列（图解有无由参数传入）', () => {
    const c = run({
      added: [
        { id: 'core.a.w', mount: 'core.a' },
        { id: 'core.a.x', mount: 'core.a' },
      ],
      explained: new Set(['core.a.x']),
    })
    expect(c.items).toEqual([{ kind: 'explainer', text: 'W 还没有图解', mount: 'core.a', module: 'core.a.w' }])
    expect([c.blocking, c.green]).toEqual([0, true])
  })
})

describe('LY-18 取数', () => {
  it('unassignedOf：声明了分层的非根张里没有归层的本层模块；根草图、没有分层的张不算；更深的不算', () => {
    const strat: SketchDef = {
      id: 'd',
      mount: 'core.a',
      modules: [
        { id: 'core.a.x', name: 'X', stratum: 's1', children: [{ id: 'core.a.x.p', name: 'P' }] },
        { id: 'core.a.y', name: 'Y', children: [{ id: 'core.a.y.q', name: 'Q' }] },
      ],
      strata: { 'core.a': [{ id: 's1', name: '上' }] },
    } as SketchDef
    const plain: SketchDef = { id: 'd', mount: 'core.b', modules: [{ id: 'core.b.z', name: 'Z' }] } as SketchDef
    expect(unassignedOf({ 'core.a': strat, 'core.b': plain })).toEqual([{ mount: 'core.a', module: 'core.a.y' }])
  })
  it('handoffEntries：只取 AI 回答里 handoff 块的条目', () => {
    const list = handoffEntries([
      { role: 'user' },
      { role: 'agent', blocks: [{ kind: 'answer' }, { kind: 'handoff', items: [{ text: '打开那张', sheet: 'core.a' }] }] },
    ])
    expect(list).toEqual([{ key: '打开那张|core.a', text: '打开那张', sheet: 'core.a' }])
  })
})
