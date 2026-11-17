/** LY-18（第二十四轮 R4）认可前检查单：每类条目、跳转目标、全绿（提醒不拦）；未归层与「需要你做的事」的取数 */
import { describe, expect, it } from 'vitest'
import { emptyNotes, type DriftItem, type SketchDef } from '../../src/model'
import {
  acceptGate,
  checklist,
  handoffEntries,
  handoffFate,
  handoffKey,
  triageHandoffs,
  unassignedOf,
  type ChecklistInput,
  type HandoffEntry,
} from '../../src/state/desk/edit/checklist'

const base: ChecklistInput = {
  unsaved: [],
  issues: [],
  unassigned: [],
  handoffs: [],
  notes: emptyNotes(),
  drift: [],
  records: [],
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
  it('需要你做的事：没结项的才列；同一条（同句同去处）只列一次、带最近一轮；结项（落盘）即消失', () => {
    const h = { key: handoffKey({ text: '定一下 X 的名字' }), text: '定一下 X 的名字', round: 1 }
    const g = { key: handoffKey({ text: '看一下 X', module: 'core.a.x' }), text: '看一下 X', module: 'core.a.x', round: 2 }
    const c = run({ handoffs: [h, g, { ...h, round: 3 }] })
    expect(c.items.map(x => x.text)).toEqual(['定一下 X 的名字', '看一下 X'])
    expect(c.items[0]).toMatchObject({ kind: 'handoff', round: 3 })
    expect(c.items[1]).toMatchObject({ kind: 'handoff', module: 'core.a.x', handoff: g.key, round: 2 })
    const notes = {
      ...emptyNotes(),
      handoffs: [
        { id: 'h1', key: h.key, text: h.text, outcome: 'done' as const, at: 'x', by: 'human' as const },
        { id: 'h2', key: g.key, text: g.text, outcome: 'dropped' as const, at: 'x', by: 'human' as const },
      ],
    }
    const closed = run({ handoffs: [h, g], notes })
    expect(closed.green).toBe(true)
    expect(closed.handoffHidden).toBe(2)
    expect(closed.handoffHiddenWhy).toBe('已结项 2')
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
  it('handoffEntries：只取 AI 回答里 handoff 块的条目，带轮次（AI 回答的序号）与落盘时间、文件与命令', () => {
    const list = handoffEntries([
      { role: 'user' },
      { role: 'agent', blocks: [{ kind: 'answer' }] },
      { role: 'user' },
      {
        role: 'agent',
        at: 't2',
        blocks: [
          {
            kind: 'handoff',
            items: [
              { text: '打开那张', sheet: 'core.a' },
              { text: '跑', command: 'npm run x', file: 'docs/a.md' },
            ],
          },
        ],
      },
    ])
    expect(list).toEqual([
      { key: '打开那张|core.a', text: '打开那张', round: 2, at: 't2', sheet: 'core.a' },
      { key: '跑|docs/a.md', text: '跑', round: 2, at: 't2', file: 'docs/a.md', command: 'npm run x' },
    ])
  })
})

const drift: DriftItem = {
  key: 'relation:rel.v4.version-crumbs',
  entity: 'relation',
  id: 'rel.v4.version-crumbs',
  mount: 'state.desk.edit',
  fields: ['from'],
  message: '关系 rel.v4.version-crumbs 基线之后已改',
  refresh: null,
}

describe('DL-92、DL-93 检查单的两类新条目', () => {
  it('基线之后已变：每处一条，跳到那一张并选中关系，拦认可', () => {
    const c = run({ drift: [drift] })
    expect(c.items).toEqual([{ kind: 'drift', text: drift.message, mount: 'state.desk.edit', relation: 'rel.v4.version-crumbs', drift }])
    expect([c.counts.drift, c.blocking, c.green]).toEqual([1, 1, false])
  })
  it('记录与草图不一致：每条一项，拦认可', () => {
    const r = { id: 'l3', kind: 'lineage' as const, missing: ['state.transition.dialogue'], message: '血缘 l3：草图里没有 state.transition.dialogue' }
    const c = run({ records: [r] })
    expect(c.items).toEqual([{ kind: 'record', text: r.message, record: r }])
    expect(c.green).toBe(false)
  })
  it('次序：未保存 → 校验 → 待重连 → 未归层 → 基线之后已变 → 记录 → 需要你做的事 → 图解', () => {
    const c = run({
      unsaved: ['core.a'],
      drift: [drift],
      records: [{ id: 'd1', kind: 'decision', missing: ['x.y'], message: 'd1' }],
      handoffs: [{ key: 'k', text: '定名字', round: 1 }],
      added: [{ id: 'core.a.w', mount: 'core.a' }],
    })
    expect(c.items.map(x => x.kind)).toEqual(['unsaved', 'drift', 'record', 'handoff', 'explainer'])
  })
})

describe('DL-94 认可门槛唯一（acceptGate）', () => {
  it('全绿为 null；提醒不拦', () => {
    expect(acceptGate(run({}))).toBeNull()
    expect(acceptGate(run({ added: [{ id: 'core.a.w', mount: 'core.a' }] }))).toBeNull()
  })
  it('不全绿：一句「还差 N 项」+ 第一项（与检查单同一份）', () => {
    const c = run({ unassigned: [{ mount: 'core.a', module: 'core.a.x' }], drift: [drift] })
    expect(acceptGate(c)).toBe(`认可前还差 2 项：未归层 · X 没有归层（「A」那张）`)
  })
  it('没有检查单（不在设计的草图里）：拒', () => {
    expect(acceptGate(null)).toBe('只有设计的草图能认可')
  })
})

describe('DL-91 交接条目的去向', () => {
  const at = '2026-11-13T09:14:52.196Z'
  const later = { ...emptyNotes(), decisions: [{ id: 'd1', question: 'q', choice: 'c', at: '2026-11-16T07:50:49.434Z', by: 'ai' as const }] }
  const entry = (patch: Partial<HandoffEntry>): HandoffEntry => ({ key: 'k', text: '定一下', round: 1, at, ...patch })
  it('流程动作（带命令、保存 / sketch_check / 出 r1）不列', () => {
    expect(handoffFate(entry({ command: 'npm run arch -- sketch-check' }), emptyNotes()).fate).toBe('process')
    expect(handoffFate(entry({ text: '保存整个设计，然后跑 sketch_check，再出 r1 交评审' }), emptyNotes()).fate).toBe('process')
  })
  it('改仓库里的文档或代码：认可之后的实现工作，不列', () => {
    expect(handoffFate(entry({ file: 'docs/02-domain.md' }), emptyNotes()).fate).toBe('later')
  })
  it('记录类（交到设计的 design.yaml / 说的是血缘、决定）：之后的轮次写进了记录即算已处理；之前写的不算', () => {
    const e = entry({ file: 'model/p/designs/d/design.yaml', text: '在 questions 里写明血缘' })
    expect(handoffFate(e, later).fate).toBe('recorded')
    expect(handoffFate(e, emptyNotes()).fate).toBe('open')
    const earlier = { ...emptyNotes(), decisions: [{ ...later.decisions[0], at: '2026-11-12T00:00:00Z' }] }
    expect(handoffFate(e, earlier).fate).toBe('open')
    // 作废的记录不算
    expect(handoffFate(e, { ...later, decisions: [{ ...later.decisions[0], void: { at: 'x' } }] }).fate).toBe('open')
    // 本次说的（没有落盘时间）不自动算
    expect(handoffFate({ ...e, at: undefined }, later).fate).toBe('open')
  })
  it('目标草稿照常列；结项优先于一切', () => {
    expect(handoffFate(entry({ goal: '新目标', file: 'model/p/designs/d/design.yaml' }), later).fate).toBe('open')
    const closed = { ...emptyNotes(), handoffs: [{ id: 'h1', key: 'k', text: '定一下', outcome: 'dropped' as const, at: 'x', by: 'human' as const }] }
    expect(handoffFate(entry({ command: 'x' }), closed)).toEqual({ fate: 'closed', outcome: 'dropped' })
  })
  it('triageHandoffs：同键留最近一轮', () => {
    expect(triageHandoffs([entry({ round: 1 }), entry({ round: 4 })], emptyNotes()).map(h => h.round)).toEqual([4])
  })
})
