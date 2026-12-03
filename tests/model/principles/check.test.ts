/**
 * 第二十九轮 C1（ADR-0099；CL-7、TD-29–TD-31、AP-71、M3）：原则类核对、往上 / 往下追、返工项与待办分组。
 */
import { describe, expect, it } from 'vitest'
import { basisChanges, loadModel, principleFindings, principleIssues, principleItems, reviewHash, reviewStates, reworkList, traceDown, traceUp } from '../../../src/model'
import { todoItemOf, todoKindOf } from '../../../src/state/desk/browse/todo'
import { sampleFiles } from '../../fixtures/sample'
import { LANDINGS, withPrinciples } from './fixture'

const loaded = () => loadModel(withPrinciples({ 'modules/landing.yaml': LANDINGS }))

describe('CL-7 原则类核对（待办级）', () => {
  it('引用旧版本：模块钉了第 1 版而现行是第 2 版 → principle.ref-old，挂落点所在模块，带原则标签', () => {
    const f = principleFindings(loaded().index)
    const old = f.filter(x => x.kind === 'principle.ref-old')
    expect(old).toHaveLength(1)
    expect(old[0]).toMatchObject({ owner: 'm:infra.extra', module: 'infra.extra', conclusion: '0019-1', version: 1, current: 2 })
    expect(old[0].text).toBe('模块引的是 0019·1 第 1 版，现行是第 2 版')
    expect(old[0].principles.sort()).toEqual(['SP1', 'SP2'])
    expect(old[0].key).toBe('principle.ref-old:m:infra.extra')
  })

  it('不钉版本、钉现行版、钉目标版都不算旧（CL-5）', () => {
    const f = principleFindings(loaded().index)
    // 0098-5 基于 0019-1@v2（现行）：不报
    expect(f.some(x => x.kind === 'principle.ref-old' && x.owner === 'cl:0098-5')).toBe(false)
  })

  it('引用已取代：落点与结论的基于都查', () => {
    const mod = "module:\n  id: infra.old\n  name: Old\n  parent: infra\n  conclusions: ['0094-1']\n"
    const extra = `conclusions:
  - { id: x-1, name: x, theme: view, versions: [{ v: 1, text: x, basedOn: ['0094-1'], state: current, at: x }] }
`
    const { index } = loadModel(withPrinciples({ 'modules/old.yaml': mod, 'principles/conclusions/x.yaml': extra }))
    const sup = principleFindings(index).filter(x => x.kind === 'principle.ref-superseded')
    expect(sup.map(x => x.owner).sort()).toEqual(['cl:x-1', 'm:infra.old'])
    expect(sup.find(x => x.owner === 'm:infra.old')!.text).toBe('模块引的 0094·1 已被 dethrone-d1取代')
  })

  it('无人引用的原则 → principle.orphan（挂系统）；无落点的结论 → no-landing', () => {
    const f = principleFindings(loaded().index)
    expect(f.filter(x => x.kind === 'principle.orphan').map(x => x.owner)).toEqual(['pr:SP9'])
    expect(f.find(x => x.kind === 'principle.orphan')!.module).toBeNull()
    const none = f.filter(x => x.kind === 'principle.no-landing').map(x => x.conclusion)
    // 0019-1 有模块落点与领域规则、0098-5 有模块与不变式落点；0094-1 已取代不报
    expect(none.sort()).toEqual(['dethrone-d1', 'say-d2'])
  })

  it('没有原则链：一条都没有', () => {
    expect(principleFindings(loadModel(sampleFiles()).index)).toEqual([])
    expect(principleIssues(loadModel(sampleFiles()).index)).toEqual([])
  })

  it('lint 出口：待修与待确认为 warning，无落点合成一条 info', () => {
    const is = principleIssues(loaded().index)
    expect(is.filter(i => i.severity === 'warning').map(i => i.code).sort()).toEqual(['principle.orphan', 'principle.ref-old'])
    expect(is.filter(i => i.severity === 'info')).toEqual([{ severity: 'info', code: 'principle.no-landing', message: '2 条结论无落点（提示，不计件，M3）' }])
  })
})

describe('TD-29 返工项与待办分组', () => {
  it('原则类返工项：类别 principle，无落点合成一行 info；进 reworkList 且不重复成描述问题', () => {
    const { index, issues } = loaded()
    const items = principleItems(index)
    expect(items.map(i => [i.code, i.severity])).toEqual([
      ['principle.ref-old', 'warning'],
      ['principle.orphan', 'warning'],
      ['principle.no-landing', 'info'],
    ])
    // R-18、TD-30：件带引用方 owner；没有所属模块的（孤儿原则）按 owner 跳到原则页
    expect(items.map(i => [i.code, i.owner, i.target.modules ?? null])).toEqual([
      ['principle.ref-old', 'm:infra.extra', ['infra.extra']],
      ['principle.orphan', 'pr:SP9', null],
      ['principle.no-landing', undefined, null],
    ])
    const list = reworkList({ index, issues: [...issues, ...principleIssues(index)], })
    expect(list.items.filter(i => i.category === 'principle')).toHaveLength(3)
    expect(list.items.some(i => i.category === 'description' && i.code.startsWith('principle.ref-old'))).toBe(false)
  })

  it('分组：引用旧版本待修、孤儿待确认、无落点提示；待办带原则标签、文字用件的标题', () => {
    const { index } = loaded()
    const items = principleItems(index)
    expect(items.map(i => todoKindOf(i).group)).toEqual(['fix', 'confirm', 'hint'])
    const t = todoItemOf(index, items[0])
    expect(t).toMatchObject({ kind: 'principle.ref-old', group: 'fix', module: 'infra.extra', text: '模块引的是 0019·1 第 1 版，现行是第 2 版' })
    expect(t.principles!.sort()).toEqual(['SP1', 'SP2'])
    const orphan = todoItemOf(index, items[1])
    expect(orphan).toMatchObject({ group: 'confirm', module: null, text: '原则「没人用的原则」没有任何结论基于它' })
    expect(orphan.detail).toBeUndefined()
  })
})

describe('AP-71 往上追 / 往下追', () => {
  it('模块往上：逐条路径 本条 → 基于 → 为了，钉版本的按那一版走', () => {
    const up = traceUp(loaded().index, 'm:infra.extra')!
    expect(up.unrooted).toBe(false)
    const vias = up.paths.map(p => p.via.join(' → '))
    expect(vias).toContain('0019-1 → SP2 → GO2') // 钉第 1 版：只基于 SP2
    expect(vias).not.toContain('0019-1 → SP1 → GO1')
    expect(vias).toContain('0098-5 → 0019-1 → SP2 → GO2')
    expect(vias).toContain('0098-5 → 0019-1 → SP1 → GO1')
    expect(up.paths.find(p => p.conclusion === '0019-1')!.version).toBe(1)
  })

  it('不变式与领域规则也能往上；没有结论的模块 unrooted', () => {
    const { index } = loaded()
    expect(traceUp(index, 'm:infra.extra#inv1')!.paths[0].via[0]).toBe('0098-5')
    expect(traceUp(index, 'sd:docs/02-domain.md#rule:PO-2')!.paths.map(p => p.via[0])).toEqual(['0019-1', '0019-1'])
    expect(traceUp(index, 'm:infra')!.unrooted).toBe(true)
    expect(traceUp(index, 'm:nope')).toBeNull()
  })

  it('原则往下：基于它的结论（传递，已取代不走）、落点、模块', () => {
    const down = traceDown(loaded().index, 'pr:SP2')!
    expect(down.conclusions).toEqual(['0019-1', '0098-5'])
    expect(down.modules).toEqual([{ id: 'infra.extra', name: 'Extra', via: ['0019-1', '0098-5'] }])
    expect(down.landings.map(l => l.ref)).toContain('sd:docs/02-domain.md#rule:PO-2')
  })

  it('目标往下：原则为了它的、结论直接为了它的；已取代的结论往下为空', () => {
    const { index } = loaded()
    expect(traceDown(index, 'go:GO1')!.conclusions.sort()).toEqual(['0019-1', '0098-5', 'dethrone-d1', 'say-d2'])
    expect(traceDown(index, 'cl:0094-1')!.conclusions).toEqual([])
    expect(traceDown(index, 'cl:0019·1')!.conclusions).toEqual(['0019-1', '0098-5'])
    expect(traceDown(index, 'm:infra')).toBeNull()
  })
})

describe('CL-8 确认随依据失效（扩展 Z3）', () => {
  const withReview = (at: string, extra: Record<string, string> = {}) => {
    const hash = reviewHash(loadModel(withPrinciples({ 'modules/landing.yaml': LANDINGS, ...extra })).index, 'infra.extra')
    return loadModel(withPrinciples({ 'modules/landing.yaml': LANDINGS, ...extra, 'reviewed.yaml': `reviewed:\n  - { module: infra.extra, at: '${at}', hash: ${hash} }\n` })).index
  }
  it('确认之后结论出了新的现行版 → 需复核，进 Z3 原有的那一件，加一行与原则标签', () => {
    const index = withReview('2026-11-30')
    expect(reviewStates(index).get('infra.extra')).toMatchObject({ status: 'stale', basis: [{ conclusion: '0019-1', from: 1, to: 2 }] })
    const it = reworkList({ index, issues: [] }).items.find(x => x.id === 'review:infra.extra')!
    expect(it.detail).toBe('依据变了：0019·1 第 1 版 → 第 2 版')
    expect(it.title).toContain('依据变了')
    expect(it.principles!.sort()).toEqual(['SP1', 'SP2'])
  })
  it('同一天或之后确认：仍是已确认；目标态不触发', () => {
    expect(reviewStates(withReview('2026-12-01')).get('infra.extra')).toEqual(expect.objectContaining({ status: 'reviewed' }))
    expect(basisChanges(withReview('2026-11-01'), 'infra.extra', '2026-11-01').map(b => b.conclusion)).toEqual(['0019-1'])
  })
  it('R-06 supersedes 写成 0098·5@v1 也认出接替者（load 时规整）', () => {
    const succ = "conclusions:\n  - { id: succ-1, name: s, theme: view, supersedes: ['0098·5@v1'], versions: [{ v: 1, text: s, basedOn: [SP1], state: current, at: '2026-12-02' }] }\n"
    const index = withReview('2026-11-30', { 'principles/conclusions/succ.yaml': succ })
    expect(index.principles!.conclusions.get('succ-1')!.supersedes).toEqual(['0098-5'])
    expect(basisChanges(index, 'infra.extra', '2026-11-30').map(b => [b.conclusion, b.supersededBy ?? null])).toEqual([
      ['0019-1', null],
      ['0098-5', 'succ-1'],
    ])
  })
  it('引用的结论确认之后被取代 → 依据变了：已被取代', () => {
    const mod = "module:\n  id: infra.extra\n  name: Extra\n  parent: infra\n  conclusions: ['0094-1']\n"
    const index = withReview('2026-11-25', { 'modules/landing.yaml': mod })
    expect(basisChanges(index, 'infra.extra', '2026-11-25')).toEqual([
      { conclusion: '0094-1', supersededBy: 'dethrone-d1', text: '依据变了：0094·1 已被 dethrone-d1 取代' },
    ])
  })
})
