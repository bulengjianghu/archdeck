/** 「代码 ▾」的派生（ADR-0096，第二十八轮批 4）：事实来源（CV-2、W4-3）、静息差异提示（CV-9、W4-5）、描述为空引导（CV-10）与两者互斥（W4-4） */
import { describe, expect, it } from 'vitest'
import type { LevelContrast, LevelView } from '../../src/model'
import { codeSourceOf, codeSourceText, emptyClaimOf, quietDiffOf } from '../../src/state/desk/browse/code'
import { placeOfTodo, todosOfPlace } from '../../src/state/desk/browse/places'

const counts = { unproven: 0, none: 0, partial: 0, undescribed: 0, violations: 0, knownViolations: 0, unjudged: 0, places: 0, members: 0 }
const place = (key: string, known = false) => ({ key, members: [], known, counts: { none: 0, partial: 0, undescribed: 0, violations: 0, knownViolations: 0 } })
const contrast = (places: string[], deps = places.length, known: string[] = []): LevelContrast => ({
  claims: new Map(),
  deps: new Map(
    Array.from({ length: deps }, (_, i) => [`d${i}`, { undescribed: true, violation: null, violations: 0, knownViolations: 0, carries: [], covers: [] }]),
  ),
  counts: { ...counts, places: places.length + known.length },
  places: [...places.map(k => place(k)), ...known.map(k => place(k, true))],
  inner: new Map(),
})
const view = (edges: number): LevelView => ({ edges: Array.from({ length: edges }, (_, i) => ({ id: `e${i}` })) }) as unknown as LevelView
const on = { lens: 'claim' as const, contrastAvailable: true, playing: false }

describe('CV-9 静息差异提示', () => {
  it('代码 ▾ 关、有代码事实、本层有差异时给 N 处与第 1 处；N 同对照画布条（含已登记的处，W4-5）', () => {
    expect(quietDiffOf({ ...on, contrast: contrast(['a=>b', 'b=>c'], 2, ['c=>d']), view: view(3) })).toEqual({ places: 3, first: 'a=>b' })
  })
  it('没有差异、对照打开、只看依赖、回放中、没有代码事实（含草图）时不出', () => {
    const c = contrast(['a=>b'])
    expect(quietDiffOf({ ...on, contrast: contrast([], 0), view: view(1) })).toBeNull()
    expect(quietDiffOf({ ...on, lens: 'contrast', contrast: c, view: view(1) })).toBeNull()
    expect(quietDiffOf({ ...on, lens: 'fact', contrast: c, view: view(1) })).toBeNull()
    expect(quietDiffOf({ ...on, playing: true, contrast: c, view: view(1) })).toBeNull()
    expect(quietDiffOf({ ...on, contrastAvailable: false, contrast: c, view: view(1) })).toBeNull()
    expect(quietDiffOf({ ...on, contrast: null, view: view(1) })).toBeNull()
  })
})

describe('CV-10 描述为空引导与 W4-4 互斥', () => {
  it('本层没有主张关系的线（视图边、共用件边、核心跨层边都空）而有投影到两个节点的依赖时出；不自动切换（只是派生值）', () => {
    expect(emptyClaimOf({ ...on, contrast: contrast(['a=>b']), view: view(0) })).toBe(true)
    expect(emptyClaimOf({ ...on, contrast: contrast([], 0), view: view(0) })).toBe(false)
    expect(emptyClaimOf({ ...on, contrast: contrast(['a=>b']), view: view(1) })).toBe(false)
    const shelf = { edges: [], shelfEdges: [{ id: 's' }] } as unknown as LevelView
    expect(emptyClaimOf({ ...on, contrast: contrast(['a=>b']), view: shelf })).toBe(false)
    expect(emptyClaimOf({ ...on, lens: 'fact', contrast: contrast(['a=>b']), view: view(0) })).toBe(false)
  })
  it('引导出现时不出静息提示（没有主张线时差异全是没写进描述，同一件事只说一次）', () => {
    expect(quietDiffOf({ ...on, contrast: contrast(['a=>b']), view: view(0) })).toBeNull()
  })
})

describe('CV-2、W4-3 事实来源', () => {
  it('当前版本取源码树 HEAD，描述与源码一致时取描述的 source.commit；读不到写「当前源码」；任务视角取 head；没有代码事实为空', () => {
    expect(codeSourceText(codeSourceOf({ hasFacts: true, head: '94db1ac7aaaa', described: '11112222' }))).toBe('94db1ac7')
    expect(codeSourceText(codeSourceOf({ hasFacts: true, described: '863c3702bbbb' }))).toBe('863c3702')
    expect(codeSourceText(codeSourceOf({ hasFacts: true }))).toBe('当前源码')
    expect(codeSourceText(codeSourceOf({ hasFacts: true, taskHead: '5e4ea74c0000', head: 'x' }))).toBe('任务 head 5e4ea74c')
    expect(codeSourceOf({ hasFacts: false, head: 'x' })).toBeNull()
    expect(codeSourceText(null)).toBe('')
  })
})

describe('CV-7、TD-13 处 ↔ 件互查', () => {
  const m = (kind: 'relation' | 'dep', id: string, diff: 'none' | 'undescribed' | 'violation') => ({
    kind,
    id,
    diff,
    known: false,
    violations: 0,
    knownViolations: 0,
    undescribed: false,
  })
  // H4 对账例：模块对 X→Y 上两条交互缺证据、一条依赖违规 → 1 处、成员 3 条；核对里 3 件
  const p = {
    key: 'X=>Y',
    known: false,
    counts: { none: 2, partial: 0, undescribed: 0, violations: 1, knownViolations: 0 },
    members: [m('relation', 'r1', 'none'), m('relation', 'r2', 'none'), m('dep', 'x.a->y.b', 'violation')],
  } as LevelContrast['places'][number]
  const items = [
    { key: 'k1', reworkId: 'unconfirmed:r1', kind: 'unproven' },
    { key: 'k2', reworkId: 'unconfirmed:r2', kind: 'unproven' },
    { key: 'k3', reworkId: 'violation:v', kind: 'violation', pair: { from: 'x.a', to: 'y.b' } },
    { key: 'k4', reworkId: 'violation:w', kind: 'violation', pair: { from: '*', to: 'y.b' } },
    { key: 'k5', reworkId: 'unconfirmed:r9', kind: 'unproven' },
    { key: 'k6', reworkId: 'undescribed:x.a->y.b', kind: 'undescribed' },
    { key: 'k7', reworkId: 'violation:z', kind: 'violation', pair: { from: 'x.a', to: 'q' } },
  ]
  it('交互成员 ↔ unconfirmed:<关系>；依赖成员 ↔ undescribed:<依赖> 与同一对上的违规（多依赖方合成的 * 也算）；不相干的不算', () => {
    expect(todosOfPlace(p, items).map(x => x.key)).toEqual(['k1', 'k2', 'k3', 'k4', 'k6'])
  })
  it('件回到它那一处；不在任何一处为 null', () => {
    expect(placeOfTodo({ places: [p] }, items[2])).toBe(0)
    expect(placeOfTodo({ places: [p] }, items[4])).toBeNull()
    expect(placeOfTodo(null, items[0])).toBeNull()
  })
})

describe('W4-11 描述为空引导只算只看依赖静息时画得出来的依赖', () => {
  it('依赖全是只引类型（缺省收起）时不出引导——点了会看到空图', () => {
    const base = { lens: 'claim' as const, contrastAvailable: true, playing: false, view: { edges: [] } as unknown as LevelView }
    const c = { claims: new Map(), deps: new Map([['a->b', {}]]), counts: {}, places: [], inner: new Map() } as unknown as LevelContrast
    expect(emptyClaimOf({ ...base, contrast: c, drawableDeps: 0 })).toBe(false)
    expect(emptyClaimOf({ ...base, contrast: c, drawableDeps: 3 })).toBe(true)
  })
})
