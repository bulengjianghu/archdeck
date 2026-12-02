/**
 * 第二十九轮 ui-principle：原则类主语的选中键、透镜跟随与 URL（IA-86–IA-88）、视图区情境（IA-89、IA-90）、
 * 来源文档汇总（⑰）与「和这时比」的基线（E1）。纯函数穷举。
 */
import { describe, expect, it } from 'vitest'
import { loadModel, RELATION_TYPES } from '../../src/model'
import { DEFAULT_TOGGLES, encodeView, lensFollowing, transition, type ViewAction, type ViewState } from '../../src/state/transition'
import { decodeSelection, encodeSelection } from '../../src/state/transition/url'
import { layoutContextOf, defaultArrangement, docKey } from '../../src/state/transition/workspace'
import {
  baseBefore,
  baseRefOf,
  chainSteps,
  conclusionModules,
  eventSummary,
  landingText,
  localDate,
  shortDate,
  todoModules,
  compareSummary,
  conclusionLabel,
  docOfAnchor,
  isPrincipleTodo,
  keyNamesConclusion,
  noLandingHint,
  sourceDocRows,
  UNREADABLE_DIFF,
} from '../../src/state/desk/browse/principles'
import { docTitle } from '../../src/components/dock/docTitle'
import type { TodoItem } from '../../src/state/desk/browse/todo'
import { sampleFiles } from '../fixtures/sample'

const { index } = loadModel(sampleFiles())
const base: ViewState = { levelId: 'sys', selection: null, hover: null, toggles: DEFAULT_TOGGLES(RELATION_TYPES), playback: null }
const run = (s: ViewState, a: ViewAction) => transition(s, a, { index })

describe('选中键 go: / pr: / cl: / ds:（§3.6）', () => {
  it('编解码往返', () => {
    for (const s of [
      { kind: 'goal', id: 'GO1' },
      { kind: 'principle', id: 'SP2' },
      { kind: 'conclusion', id: '0019-1' },
      { kind: 'design', id: 'dethrone' },
    ] as const) {
      const raw = encodeSelection(s)
      expect(raw).toMatch(/^(go|pr|cl|ds):/)
      expect(decodeSelection(raw)).toEqual(s)
    }
  })
  it('ID 里带冒号也不截断', () => expect(decodeSelection('cl:dethrone-d1:x')).toEqual({ kind: 'conclusion', id: 'dethrone-d1:x' }))
})

describe('透镜跟随选中（IA-87）', () => {
  it('选中目标 / 原则 / 结论：透镜 = 它', () => {
    expect(lensFollowing(base, { kind: 'principle', id: 'SP2' })).toBe('pr:SP2')
    expect(lensFollowing(base, { kind: 'goal', id: 'GO1' })).toBe('go:GO1')
    expect(lensFollowing(base, { kind: 'conclusion', id: '0019-1' })).toBe('cl:0019-1')
  })
  it('选中设计：透镜不变；选中模块：透镜清掉；清空选中：只留「只看有核对的」', () => {
    expect(lensFollowing({ ...base, plens: 'pr:SP2' }, { kind: 'design', id: 'd' })).toBe('pr:SP2')
    expect(lensFollowing({ ...base, plens: 'pr:SP2' }, { kind: 'module', id: 'infra' })).toBeNull()
    expect(lensFollowing({ ...base, plens: 'todo' }, null)).toBe('todo')
    expect(lensFollowing({ ...base, plens: 'pr:SP2' }, null)).toBeNull()
  })
  it('select 动作带上透镜；原则类选中跨层次保留', () => {
    const s = run(base, { type: 'select', selection: { kind: 'principle', id: 'SP2' } }).state
    expect(s.plens).toBe('pr:SP2')
    const d = run(s, { type: 'drill', id: 'infra' }).state
    expect(d.selection).toEqual({ kind: 'principle', id: 'SP2' })
  })
  it('setPrincipleLens / setCompare', () => {
    expect(run(base, { type: 'setPrincipleLens', anchor: 'todo' }).state.plens).toBe('todo')
    const c = run(base, { type: 'setCompare', base: '2026-11-27' })
    expect(c.state.cmp).toBe('2026-11-27')
    expect(run(c.state, { type: 'setCompare', base: null }).state.cmp).toBeNull()
  })
})

describe('URL：lens= 只在与选中推出的不同时写；cmp= 全局', () => {
  it('选中原则：不写 lens', () => {
    const s = run(base, { type: 'select', selection: { kind: 'principle', id: 'SP2' } }).state
    const q = encodeView(s, index)
    expect(q.sel).toBe('pr:SP2')
    expect(q.lens).toBeUndefined()
  })
  it('无选中的「只看有核对的」与对比写进 URL 并能恢复', () => {
    const s = { ...base, plens: 'todo', cmp: '2026-11-27' }
    const q = encodeView(s, index)
    expect(q).toMatchObject({ lens: 'todo', cmp: '2026-11-27' })
    const r = run(base, { type: 'restore', query: q }).state
    expect(r).toMatchObject({ plens: 'todo', cmp: '2026-11-27' })
  })
  it('恢复带原则选中的 URL：透镜从选中推出', () => {
    expect(run(base, { type: 'restore', query: { sel: 'cl:0019-1' } }).state.plens).toBe('cl:0019-1')
  })
})

describe('视图区情境（IA-89、IA-90）', () => {
  it('原则类主语：支撑 · 履历 · 核对；设计事件：改了什么；场景与草图优先', () => {
    expect(layoutContextOf(false, false, 'principle')).toBe('principle')
    expect(layoutContextOf(false, false, 'event')).toBe('event')
    expect(layoutContextOf(false, false, null)).toBe('free')
    expect(defaultArrangement('principle').groups[0]).toEqual(['support', 'evolution', 'check'])
    expect(defaultArrangement('event').groups[0]).toEqual(['changed'])
  })
  it('来源原文资料：同一篇同一个键', () => {
    expect(docKey({ kind: 'sourceDoc', doc: 'docs/adr/0019-x.md' })).toBe(docKey({ kind: 'sourceDoc', doc: 'docs/adr/0019-x.md' }))
    expect(docKey({ kind: 'sourceDoc', doc: 'a.md' })).not.toBe(docKey({ kind: 'source', path: 'a.md' }))
  })
})

describe('投影小函数', () => {
  it('结论编号显示：0019-1 → 0019·1，设计新生的原样', () => {
    expect(conclusionLabel('0019-1')).toBe('0019·1')
    expect(conclusionLabel('dethrone-d1')).toBe('dethrone-d1')
    expect(conclusionLabel('0019-1', '自定')).toBe('自定')
  })
  it('「和这时比」的基线 = 事件前一天（跨月）', () => {
    expect(baseBefore('2026-12-01')).toBe('2026-11-30')
    expect(baseBefore('2026-11-28')).toBe('2026-11-27')
  })
  it('对比基线引用：提交的父提交（principles diff 只认提交或 tag），其次 tag 的父，最后退回前一天', () => {
    expect(baseRefOf({ at: '2026-12-03', commit: '7ae652dfb7abe2fc' })).toBe('7ae652df^')
    expect(baseRefOf({ at: '2026-12-03', tag: 'r28' })).toBe('r28^')
    expect(baseRefOf({ at: '2026-12-03' })).toBe('2026-12-02')
  })
  it('原则类件：种类前缀或原则标签', () => {
    const t = (kind: string, principles?: string[]) =>
      ({ key: 'k', group: 'fix', kind, module: null, top: null, target: null, text: '', ...(principles ? { principles } : {}) }) as unknown as TodoItem
    expect(isPrincipleTodo(t('principle.ref-old'))).toBe(true)
    expect(isPrincipleTodo(t('anchor.drift'))).toBe(true)
    expect(isPrincipleTodo(t('violation', ['SP2']))).toBe(true)
    expect(isPrincipleTodo(t('violation'))).toBe(false)
  })
  it('来源文档汇总（⑰）：按文档数结论、数改过的段；ADR 在前、需求原文其次', () => {
    const rows = sourceDocRows([
      { owner: 'cl:0019-1', anchor: 'sd:docs/adr/0019-a.md#决策~1', status: 'ok' },
      { owner: 'cl:0019-2', anchor: 'sd:docs/adr/0019-a.md#决策~2', status: 'drift' },
      { owner: 'cl:0019-2', anchor: 'sd:docs/adr/0019-a.md#决策~3', status: 'ok' },
      { owner: 'go:GO1', anchor: 'sd:docs/01-requirements.md#目标', status: 'ok' },
      { owner: 'cl:x', anchor: 'sd:docs/other.md#a', status: 'missing' },
      { owner: 'cl:y', anchor: 'm:not-a-doc', status: 'ok' },
    ])
    expect(rows.map(r => [r.doc, r.group, r.conclusions, r.drift])).toEqual([
      ['docs/adr/0019-a.md', 'adr', 2, 1],
      ['docs/01-requirements.md', 'req', 1, 0],
      ['docs/other.md', 'other', 1, 1],
    ])
    expect(docOfAnchor('sd:docs/adr/0019-a.md#决策 › 1~2')).toBe('docs/adr/0019-a.md')
  })
  it('来源文档短名：ADR 写编号，其余写文件名', () => {
    expect(docTitle('docs/adr/0019-human-owned-writes.md')).toBe('ADR-0019')
    expect(docTitle('docs/01-requirements.md')).toBe('01-requirements')
  })
})

describe('终审修补（85 §1 ui-principle）', () => {
  it('R-14：结论的件按段精确匹配——0003-1 不吃 0003-10，钉版本的 @vN 也算', () => {
    expect(keyNamesConclusion('principle.no-landing:cl:0003-1', '0003-1')).toBe(true)
    expect(keyNamesConclusion('principle.no-landing:cl:0003-10', '0003-1')).toBe(false)
    expect(keyNamesConclusion('anchor.drift:cl:0003-1:0', '0003-1')).toBe(true)
    expect(keyNamesConclusion('principle.ref-old:cl:0003-1@v2', '0003-1')).toBe(true)
    expect(keyNamesConclusion('principle.ref-old:u:module:cl', '0003-1')).toBe(false)
  })
  it('R-15：支撑链每一步的种类按 ID 查，不按位置猜（中间是结论也认得出）', () => {
    const kinds: Record<string, 'goal' | 'principle' | 'conclusion'> = { '0003-1': 'conclusion', '0003-2': 'conclusion', SP1: 'principle', GO1: 'goal' }
    const steps = chainSteps(['0003-1', '0003-2', 'SP1', 'GO1'], id => kinds[id] ?? null)
    expect(steps.map(s => s.word)).toEqual(['结论', '结论', '原则', '目标'])
    expect(steps[1]).toEqual({ id: '0003-2', kind: 'conclusion', word: '结论' })
    // 查不到的退回位置
    expect(chainSteps(['x', 'y', 'z'], () => null).map(s => s.kind)).toEqual(['conclusion', 'principle', 'goal'])
  })
  it('R-16：选中设计时保留的透镜写进 URL，刷新后还在', () => {
    const s = { ...run(base, { type: 'select', selection: { kind: 'principle', id: 'SP2' } }).state }
    const d = run(s, { type: 'select', selection: { kind: 'design', id: 'dethrone' } }).state
    expect(d.plens).toBe('pr:SP2')
    const q = encodeView(d, index)
    expect(q.lens).toBe('pr:SP2')
    expect(run(base, { type: 'restore', query: q }).state.plens).toBe('pr:SP2')
  })
  it('R-16：人关掉选中推出的透镜写 lens=off，刷新 / 后退不复活', () => {
    const s = run(base, { type: 'select', selection: { kind: 'conclusion', id: '0019-1' } }).state
    const off = run(s, { type: 'setPrincipleLens', anchor: null }).state
    expect(off.plens ?? null).toBeNull()
    const q = encodeView(off, index)
    expect(q.lens).toBe('off')
    const r = run(base, { type: 'restore', query: q }).state
    expect(r.selection).toEqual({ kind: 'conclusion', id: '0019-1' })
    expect(r.plens ?? null).toBeNull()
  })
  it('R-17：goTo / revealModule / goUp 换了选中也跟着走透镜', () => {
    const s = { ...base, plens: 'pr:SP2', selection: { kind: 'principle', id: 'SP2' } as const }
    expect(run(s, { type: 'revealModule', id: 'infra' }).state.plens ?? null).toBeNull()
    expect(run(s, { type: 'goTo', id: 'sys', select: { kind: 'conclusion', id: '0019-1' } }).state.plens).toBe('cl:0019-1')
    const drilled = run({ ...s, plens: 'todo' }, { type: 'drill', id: 'infra' }).state
    expect(drilled.plens).toBe('todo')
    const up = run({ ...drilled, plens: 'pr:SP2' }, { type: 'goUp' }).state
    expect(up.selection).toEqual({ kind: 'module', id: 'infra' })
    expect(up.plens ?? null).toBeNull()
  })
  it('R-19：无落点的提示读 principle.no-landing:* 本身——条数与清单同源', () => {
    const items = [{ key: 'principle.orphan:pr:SP1' }, { key: 'principle.no-landing:*', detail: '结论 0003·1「甲」没有落点\n结论 0003·2「乙」没有落点' }]
    expect(noLandingHint(items, 9)).toEqual({ count: 2, lines: ['结论 0003·1「甲」没有落点', '结论 0003·2「乙」没有落点'] })
    expect(noLandingHint([{ key: 'x' }], 3)).toEqual({ count: 3, lines: [] })
  })
  it('R-20：基线读不出结论差异时直说，不写「没有变化」', () => {
    const none = { add: 0, mod: 0, del: 0 }
    expect(compareSummary('error', none)).toBe(UNREADABLE_DIFF)
    expect(compareSummary('ok', none)).toBe('没有变化')
    expect(compareSummary('ok', { add: 1, mod: 2, del: 0 })).toBe('新增 1 · 修订 2')
    expect(compareSummary('loading', none)).toBe('读取中…')
  })
})

describe('验收修补（80 §2.3）', () => {
  it('#16：落到写人话；规则落点映射到模块，领域规则不跳', () => {
    const name = (id: string) => ({ 'state.desk': '浏览状态', present: '呈现' })[id]
    expect(landingText({ kind: 'module', ref: 'm:state.desk' }, name)).toEqual({ text: '浏览状态', module: 'state.desk' })
    expect(landingText({ kind: 'invariant', ref: 'm:state.desk#inv1' }, name)).toEqual({ text: '浏览状态 的不变式', module: 'state.desk' })
    expect(landingText({ kind: 'rule', ref: 'u:module:state.desk' }, name)).toEqual({ text: '浏览状态 的依赖规则', module: 'state.desk' })
    expect(landingText({ kind: 'rule', ref: 'u:order:present/R2' }, name)).toEqual({ text: '呈现 的次序规则 R2', module: 'present' })
    expect(landingText({ kind: 'domain-rule', ref: 'sd:docs/02-domain.md#rule:X56', name: 'X56' }, name)).toEqual({ text: '领域规则 X56', module: null })
  })
  it('#16 / #18：结论落在哪些模块（含规则落点）；没有所属模块的件取键里结论的落点模块', () => {
    const idx = {
      modules: new Map([
        ['infra', {}],
        ['present', {}],
      ]),
      principles: {
        landings: [
          { kind: 'module', ref: 'm:infra', conclusion: 'c1' },
          { kind: 'rule', ref: 'u:order:present/R1', conclusion: 'c1' },
          { kind: 'domain-rule', ref: 'sd:docs/02-domain.md#rule:X1', conclusion: 'c1' },
          { kind: 'module', ref: 'm:gone', conclusion: 'c1' },
        ],
      },
    } as never
    expect(conclusionModules(idx, 'c1')).toEqual(['infra', 'present'])
    const of = (cl: string) => conclusionModules(idx, cl)
    expect(todoModules({ key: 'anchor.drift:cl:c1:0', module: null }, of)).toEqual(['infra', 'present'])
    expect(todoModules({ key: 'principle.ref-old:cl:c1@v2', module: null }, of)).toEqual(['infra', 'present'])
    expect(todoModules({ key: 'principle.orphan:pr:SP1', module: null }, of)).toEqual([])
    expect(todoModules({ key: 'review:x', module: 'infra' }, of)).toEqual(['infra'])
  })
  it('#17：履历事件行一句人话 + 计数，编号与全文进悬停', () => {
    const e = {
      title: 'model(h5p-arch-desk): 第二十九轮 C2——回填原则支撑链\n\n取代 a\n取代 b',
      commit: 'abcdef0123456789',
      changes: [
        { conclusion: 'a', op: 'supersede' as const },
        { conclusion: 'b', op: 'supersede' as const },
        { conclusion: 'c', op: 'add' as const },
      ],
    }
    const s = eventSummary(e)
    expect(s.text).toBe('第二十九轮 C2——回填原则支撑链')
    expect(s.counts).toBe('新增 1 · 取代 2')
    expect(s.hover.startsWith('提交 abcdef01\n')).toBe(true)
    expect(eventSummary({ title: '去掉画布工具栏', design: 'dethrone', changes: [] })).toMatchObject({ text: '去掉画布工具栏', counts: '' })
  })
  it('#7：带时刻的 ISO 换算成本地日期；只有日期的原样', () => {
    const iso = '2026-12-02T23:30:00Z'
    const d = new Date(iso)
    const want = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    expect(localDate(iso)).toBe(want)
    expect(shortDate(iso)).toBe(want.slice(5))
    expect(localDate('2026-12-02')).toBe('2026-12-02')
    expect(shortDate('2026-12-02')).toBe('12-02')
    expect(localDate('昨天')).toBe('昨天')
  })
})

describe('验收修补 N1、#19', () => {
  it('N1：待确认一句写出「依据」变了，展开带「依据变了：…」', async () => {
    const { confirmText, confirmDetail } = await import('../../src/state/desk/browse/todo')
    const basis = [{ conclusion: '0019-1', to: 2, text: '依据变了：0019·1 第 1 版 → 第 2 版' }]
    const st = { status: 'stale' as const, basis }
    expect(confirmText(st)).toBe('确认后依据变了')
    expect(confirmDetail(st)).toBe('依据变了：0019·1 第 1 版 → 第 2 版')
    expect(confirmText({ status: 'stale' })).toBe('确认后内容变了（记录里没有确认时的摘要）')
    expect(confirmDetail({ status: 'stale' })).toBe('记录里没有确认时的摘要，列不出差异')
  })
  it('#19：原则没读到 / 读不出 / 没有链时「核对」计数为 null（标签写「—」）', async () => {
    const { principleCheckCount } = await import('../../src/components/principle/count')
    for (const st of ['loading', 'error', 'empty'])
      expect(principleCheckCount({ principles: { status: { value: st } }, subject: { value: null } } as never)).toBeNull()
    expect(principleCheckCount({ principles: { status: { value: 'ready' }, counted: { value: [{}, {}] } }, subject: { value: null } } as never)).toBe(2)
  })
})
