/**
 * 第二十九轮 ui-principle：原则类主语的选中键、透镜跟随与 URL（IA-86–IA-88）、视图区情境（IA-89、IA-90）、
 * 来源文档汇总（⑰）与「和这时比」的基线（E1）。纯函数穷举。
 */
import { describe, expect, it } from 'vitest'
import { loadModel, RELATION_TYPES } from '../../src/model'
import { DEFAULT_TOGGLES, encodeView, lensFollowing, transition, type ViewAction, type ViewState } from '../../src/state/transition'
import { decodeSelection, encodeSelection } from '../../src/state/transition/url'
import { layoutContextOf, defaultArrangement, docKey } from '../../src/state/transition/workspace'
import { baseBefore, baseRefOf, conclusionLabel, docOfAnchor, isPrincipleTodo, sourceDocRows } from '../../src/state/desk/browse/principles'
import { docTitle } from '../../src/components/dock/docKinds'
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
