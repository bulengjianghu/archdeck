/**
 * 第二十九轮 C3（M37、SY-11、SY-13、CL-9–CL-11）：决定的 basis、检查单新项、目标态。
 */
import { describe, expect, it } from 'vitest'
import { basisOf, basisRefProblems, basisShapeProblems, designConclusions, emptyNotes, isRooted, loadModel, parseDesignNotes, principlesIndex, rootingItems, serializeNotes, withTargets, type DesignNotes } from '../../../src/model'
import { addDecision } from '../../../src/model/design/notes'
import { withPrinciples } from './fixture'

const p = () => loadModel(withPrinciples()).index.principles!
const notesWith = (...inputs: Record<string, unknown>[]): DesignNotes =>
  inputs.reduce<DesignNotes>((n, x) => {
    const r = addDecision(n, { question: 'q', choice: 'c', ...x }, 'ai', '2026-12-02T00:00:00Z')
    if (!r.ok) throw new Error(r.reason)
    return r.notes
  }, emptyNotes())

describe('M37 决定的 basis', () => {
  it('结论 ID 规整、空 basis 读成没有；读写往返', () => {
    expect(basisOf({ basedOn: ['SP1', '0019·1'], revises: '0019·1' })).toEqual({ ok: true, basis: { basedOn: ['SP1', '0019-1'], revises: '0019-1' } })
    expect(basisOf({})).toEqual({ ok: true, basis: null })
    const n = notesWith({ basis: { basedOn: ['SP1'] }, changes: ['added:module:x'] })
    expect(parseDesignNotes(serializeNotes(n)).notes.decisions[0]).toMatchObject({ basis: { basedOn: ['SP1'] }, changes: ['added:module:x'] })
  })
  it('SY-11 有根：基于 / 修订 / 取代任一，或立的结论连上目标', () => {
    expect(isRooted({})).toBe(false)
    expect(isRooted({ basis: { conclusion: { name: 'n', text: 't', theme: 'view' } } })).toBe(false)
    expect(isRooted({ basis: { conclusion: { name: 'n', text: 't', theme: 'view', for: ['GO1'] } } })).toBe(true)
    expect(isRooted({ basis: { supersedesConclusions: ['0094-1'] } })).toBe(true)
  })
  it('读时宽进：坏 basis 只丢 basis，决定照读', () => {
    const r = parseDesignNotes('notes:\n  decisions:\n    - { id: d1, question: q, choice: c, basis: 3 }\n')
    expect(r.notes.decisions[0].basis).toBeUndefined()
    expect(r.issues[0]).toContain('basis')
  })
})

describe('检查单新项（15 §3.3）', () => {
  const keys = ['added:module:a', 'changed:module:b']
  it('新设计：无根拦、改动无决定说明不单独拦；引旧版本 / 已取代拦（CL-9）', () => {
    const n = notesWith({}, { basis: { basedOn: ['0019-1@v1'] }, changes: ['added:module:a'] }, { basis: { basedOn: ['0094-1'] } })
    const items = rootingItems({ design: 'x', notes: n, principles: p(), createdAt: '2026-12-02', changeKeys: keys })
    expect(items.map(i => [i.key, i.blocks])).toEqual([
      ['decision.unrooted:d1', true],
      ['conclusion.ref-old:d2', true],
      ['conclusion.ref-superseded:d3', true],
      ['change.no-decision:changed:module:b', false],
    ])
    expect(items[0].anchor).toBe('ds:x')
  })
  it('CL-11 旧设计不查无根与改动说明；没启用原则目录一项都不出', () => {
    const n = notesWith({})
    expect(rootingItems({ design: 'x', notes: n, principles: p(), createdAt: '2026-12-01', changeKeys: keys })).toEqual([])
    expect(rootingItems({ design: 'x', notes: n, principles: p(), changeKeys: keys })).toEqual([])
    expect(rootingItems({ design: 'x', notes: n, changeKeys: keys, createdAt: '2026-12-02' })).toEqual([])
  })
})

describe('R-02 算不出的写法：写入、检查单、归档同一套判定；R-03 主题 ID', () => {
  const C = { name: 'n', text: 't', theme: 'view' }
  const shapes = (basis: Record<string, unknown>) => basisShapeProblems(p(), { id: 'd1', basis: basis as never }).map(x => x.ref)
  it('只取代不立接替者、只修订不写新文字、新立撞已有 ID、修订又取代自己、主题带路径 → shape', () => {
    expect(shapes({ supersedesConclusions: ['dethrone-d1'] })).toEqual(['cl:dethrone-d1'])
    expect(shapes({ revises: '0019-1' })).toEqual(['cl:0019-1'])
    expect(shapes({ basedOn: ['SP1'], conclusion: { ...C, id: '0019-1' } })).toEqual(['cl:0019-1'])
    expect(shapes({ revises: '0019-1', supersedesConclusions: ['0019·1'], conclusion: C })).toEqual(['cl:0019-1'])
    expect(shapes({ basedOn: ['SP1'], conclusion: { ...C, theme: '../../rules' } })).toEqual(['theme:../../rules'])
    // 支持的：修订同时取代别的、带版本的修订引用
    expect(shapes({ revises: '0019-1', supersedesConclusions: ['dethrone-d1'], conclusion: C })).toEqual([])
    expect(shapes({ revises: '0019-1@v2', conclusion: C })).toEqual([])
  })
  it('检查单：shape 拦认可（decision.shape）；主题没登记也拦（conclusion.ref-missing）', () => {
    const n = notesWith({ basis: { basedOn: ['SP1'], conclusion: { ...C, theme: 'nope' } } })
    const bad: DesignNotes = { ...n, decisions: [...n.decisions, { ...n.decisions[0], id: 'd2', basis: { supersedesConclusions: ['dethrone-d1'] } }] }
    const items = rootingItems({ design: 'x', notes: bad, principles: p(), createdAt: '2026-12-02', changeKeys: [] })
    expect(items.map(i => [i.key, i.blocks])).toEqual([
      ['conclusion.ref-missing:d1', true],
      ['decision.shape:d2', true],
    ])
  })
  it('④ 带版本的修订引用进目标态；① 修订同时取代：接替者是修订后的它', () => {
    const n = notesWith({ basis: { revises: '0019-1@v2', supersedesConclusions: ['dethrone-d1'], conclusion: { ...C, name: '界面只看问说认可' } } })
    const { principles, ops } = withTargets(loadModel(withPrinciples()).index.model.principles!, [{ design: 'x', notes: n, at: '2026-12-03' }])
    expect(ops.map(o => [o.kind, o.conclusion, o.by ?? null])).toEqual([
      ['revise', '0019-1', null],
      ['supersede', 'dethrone-d1', '0019-1'],
    ])
    // N-01：目标态只记 op——认可未归档时被取代者仍现行；归档（promote）后才已取代
    const m = loadModel(withPrinciples()).index.model
    expect(principles.conclusions.find(c => c.id === '0019-1')!.supersedes).toBeUndefined()
    expect(principlesIndex(m, principles)!.statusOf('dethrone-d1')).toBe('current')
    const promoted = withTargets(m.principles!, [{ design: 'x', notes: n, at: '2026-12-03' }], 'promote').principles
    expect(promoted.conclusions.find(c => c.id === '0019-1')!.supersedes).toEqual(['dethrone-d1'])
    expect(principlesIndex(m, promoted)!.statusOf('dethrone-d1')).toBe('superseded')
  })
  it('R-02 复核：推导的默认 ID 撞已有结论 → shape；revises 不存在的结论 → missing（不当作本设计自立的）', () => {
    const dflt = { id: 'd1', basis: { basedOn: ['SP1'], conclusion: C } }
    expect(basisShapeProblems(p(), dflt, 'dethrone').map(x => x.ref)).toEqual(['cl:dethrone-d1'])
    expect(basisShapeProblems(p(), dflt, 'other')).toEqual([])
    const n = notesWith({ basis: { revises: '9999-1', conclusion: C } })
    const own = designConclusions('x', n)
    expect(basisRefProblems(p(), n.decisions[0], own, 'x').map(x => [x.kind, x.ref])).toEqual([['missing', 'cl:9999-1']])
  })
  it('N-04 同一设计里两条决定立同一个结论 ID（都写 id，或 d1 写 x-d2、d2 不写）→ 后一条 shape；两条修订同一条也算', () => {
    const both = notesWith({ basis: { basedOn: ['SP1'], conclusion: { ...C, id: 'dup-1' } } }, { basis: { basedOn: ['SP1'], conclusion: { ...C, id: 'dup-1' } } })
    expect(both.decisions.map(d => basisRefProblems(p(), d, designConclusions('x', both), 'x', both).map(x => [x.kind, x.ref]))).toEqual([[], [['shape', 'cl:dup-1']]])
    const dflt = notesWith({ basis: { basedOn: ['SP1'], conclusion: { ...C, id: 'x-d2' } } }, { basis: { basedOn: ['SP1'], conclusion: C } })
    expect(basisShapeProblems(p(), dflt.decisions[1], 'x', dflt).map(x => x.ref)).toEqual(['cl:x-d2'])
    const rev = notesWith({ basis: { revises: '0019-1', conclusion: C } }, { basis: { revises: '0019-1', conclusion: C } })
    expect(basisShapeProblems(p(), rev.decisions[1], 'x', rev).map(x => x.ref)).toEqual(['cl:0019-1'])
    // 检查单拦认可
    const items = rootingItems({ design: 'x', notes: both, principles: p(), createdAt: '2026-12-02', changeKeys: [] })
    expect(items.map(i => i.key)).toEqual(['decision.shape:d2'])
    // 目标态叠上后（say-context）：豁免只对立出它的那一条决定，另一条仍报
    const m = loadModel(withPrinciples()).index.model
    const ti = principlesIndex(m, withTargets(m.principles!, [{ design: 'x', notes: dflt, at: '2026-12-03' }]).principles)!
    expect(basisShapeProblems(ti, dflt.decisions[0], 'x', dflt)).toEqual([])
    expect(basisShapeProblems(ti, dflt.decisions[1], 'x', dflt).map(x => x.ref)).toEqual(['cl:x-d2', 'cl:x-d2'])
  })
  it('N-02 say-context 的索引叠了本设计的目标态：本设计自立的结论（显式 id 或默认 id）不算撞', () => {
    const n = notesWith({ basis: { basedOn: ['SP1'], conclusion: { ...C, id: 'mine-1' } } }, { basis: { basedOn: ['SP1'], conclusion: C } })
    const m = loadModel(withPrinciples()).index.model
    const ti = principlesIndex(m, withTargets(m.principles!, [{ design: 'x', notes: n, at: '2026-12-03' }]).principles)
    expect(n.decisions.flatMap(d => basisShapeProblems(ti, d, 'x'))).toEqual([])
    // 别的设计在目标态里立的同一 ID 仍算撞
    expect(basisShapeProblems(ti, n.decisions[0], 'y').map(x => x.ref)).toEqual(['cl:mine-1'])
  })
})

describe('CL-10、CL-5 目标态', () => {
  it('已认可未归档的设计：修订出 target 版、上一版仍现行；新立的结论是 target', () => {
    const { index } = loadModel(withPrinciples())
    const n = notesWith(
      { basis: { basedOn: ['SP1'], revises: '0098-5', conclusion: { name: '写入只经写入层', text: '新说法', theme: 'ownership' } } },
      { basis: { basedOn: ['SP1'], conclusion: { name: '新的', text: '新的', theme: 'view', for: ['GO1'] } } },
    )
    const { principles, ops } = withTargets(index.model.principles!, [{ design: 'x', notes: n, at: '2026-12-02' }])
    expect(ops.map(o => [o.kind, o.conclusion])).toEqual([
      ['revise', '0098-5'],
      ['add', 'x-d2'],
    ])
    const pi = principlesIndex(index.model, principles)!
    expect(pi.statusOf('0098-5')).toBe('current')
    expect(pi.conclusions.get('0098-5')!.versions.map(v => v.state)).toEqual(['current', 'target'])
    expect(pi.statusOf('x-d2')).toBe('target')
  })
})
