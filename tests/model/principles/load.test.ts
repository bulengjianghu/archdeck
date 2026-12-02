/**
 * 第二十九轮 C1（ADR-0099；M34–M36、CL-3–CL-6）：原则目录的加载、索引与错误级校验。
 */
import { describe, expect, it } from 'vitest'
import { conclusionLabel, loadModel, normalizeConclusionId, parseConclusionRef, rootVersionIssues, versionStatus, supersededMap } from '../../../src/model'
import { sampleFiles } from '../../fixtures/sample'
import { LANDINGS, withPrinciples } from './fixture'

const errors = (issues: { severity: string; code: string }[]) => issues.filter(i => i.severity === 'error').map(i => i.code)

describe('C1 原则目录：加载与索引（M34–M36）', () => {
  it('没有 principles/ 的项目不启用原则链：索引没有 principles，也不报旧字段提示', () => {
    const { index, issues } = loadModel(sampleFiles())
    expect(index.principles).toBeUndefined()
    expect(index.model.principles).toBeUndefined()
    expect(issues.some(i => i.code.startsWith('principle.'))).toBe(false)
  })

  it('加载目标、主题、原则、结论与来源声明；结论版本按 v 升序', () => {
    const { index, issues } = loadModel(withPrinciples())
    expect(errors(issues)).toEqual([])
    const p = index.principles!
    expect([...p.goals.keys()]).toEqual(['GO1', 'GO2'])
    expect(p.themes.map(t => t.id)).toEqual(['ownership', 'view'])
    expect([...p.principles.keys()]).toEqual(['SP1', 'SP2', 'SP9'])
    expect(p.conclusions.get('0019-1')!.versions.map(v => v.v)).toEqual([1, 2])
    expect(p.readonly).toEqual(['docs/adr/**'])
    expect((p.conclusions.get('0019-1') as unknown as { src?: unknown }).src).toBeUndefined()
  })

  it('AN-6 来源登记：fate 与 replacedBy 带进索引；取代者是结论时查失效引用；重复登记报错；已取代没写取代者给提示', () => {
    const extra = `sources:
  docs:
    - { doc: docs/03-architecture.md, fate: replaced, replacedBy: ['0019-1', 'ds:dethrone'], note: 模块表退役 }
    - { doc: docs/04-description-format.md, fate: replaced }
    - { doc: docs/adr/0019.md, fate: source }
    - { doc: docs/adr/0019.md, fate: source }
    - { doc: docs/x.md, fate: replaced, replacedBy: ['9999-1'] }
`
    const { index, issues } = loadModel(withPrinciples({ 'principles/sources.yaml': extra }))
    const p = index.principles!
    expect(p.sources.map(s => [s.doc, s.fate])).toEqual([
      ['docs/03-architecture.md', 'replaced'],
      ['docs/04-description-format.md', 'replaced'],
      ['docs/adr/0019.md', 'source'],
      ['docs/x.md', 'replaced'],
    ])
    expect(p.sources[0]).toEqual({ doc: 'docs/03-architecture.md', fate: 'replaced', replacedBy: ['0019-1', 'ds:dethrone'], note: '模块表退役' })
    expect(errors(issues).sort()).toEqual(['dup-id', 'principle.ref-missing'])
    expect(issues.filter(i => i.code === 'principle.source-replaced')).toHaveLength(1)
  })

  it('CL-5 状态：现行、目标（只有目标版）、已取代（接替者现行才生效）', () => {
    const { index } = loadModel(withPrinciples())
    const p = index.principles!
    expect(p.statusOf('0019-1')).toBe('current')
    expect(p.statusOf('0019·1')).toBe('current')
    expect(p.statusOf('say-d2')).toBe('target')
    expect(p.statusOf('0094-1')).toBe('superseded')
    expect(p.statusOf('dethrone-d1')).toBe('current')
    expect(p.statusOf('nope')).toBeUndefined()
  })

  it('CL-5 目标态的取代不生效：接替者只有目标版时旧结论仍是现行', () => {
    const list = [
      { id: 'a', name: 'a', theme: 't', versions: [{ v: 1, text: 'a', basedOn: ['SP1'], state: 'current' as const, at: 'x' }] },
      { id: 'b', name: 'b', theme: 't', supersedes: ['a'], versions: [{ v: 1, text: 'b', basedOn: ['SP1'], state: 'target' as const, at: 'x' }] },
    ]
    expect(supersededMap(list).has('a')).toBe(false)
  })

  it('CL-5 版本状态：有目标新版时上一版仍是现行', () => {
    const c = {
      id: 'x',
      name: 'x',
      theme: 't',
      versions: [
        { v: 1, text: 'a', basedOn: ['SP1'], state: 'old' as const, at: 'x' },
        { v: 2, text: 'b', basedOn: ['SP1'], state: 'current' as const, at: 'x' },
        { v: 3, text: 'c', basedOn: ['SP1'], state: 'target' as const, at: 'x' },
      ],
    }
    const none = new Map<string, string>()
    expect(versionStatus(c, 1, none)).toBe('old-version')
    expect(versionStatus(c, 2, none)).toBe('current')
    expect(versionStatus(c, 3, none)).toBe('target')
    expect(versionStatus(c, 4, none)).toBeUndefined()
  })

  it('CL-6 基于它的结论：不计已取代', () => {
    const { index } = loadModel(withPrinciples())
    const p = index.principles!
    expect(p.basedOnBy('SP2').sort()).toEqual(['0019-1'])
    expect(p.basedOnBy('SP1').sort()).toEqual(['0019-1', 'dethrone-d1', 'say-d2'])
    expect(p.basedOnBy('0019-1')).toEqual(['0098-5'])
    expect(p.basedOnBy('SP9')).toEqual([])
  })

  it('CL-3 落点由落点一侧反推：模块 conclusions（含钉版本）、不变式 conclusion（m:<模块>#inv<k>）、结论 rules', () => {
    const { index, issues } = loadModel(withPrinciples({ 'modules/landing.yaml': LANDINGS }))
    expect(errors(issues)).toEqual([])
    const l = index.principles!.landings
    expect(l).toContainEqual({ kind: 'module', ref: 'm:infra.extra', conclusion: '0019-1', version: 1 })
    expect(l).toContainEqual({ kind: 'module', ref: 'm:infra.extra', conclusion: '0098-5' })
    expect(l).toContainEqual({ kind: 'invariant', ref: 'm:infra.extra#inv1', conclusion: '0098-5' })
    expect(l).toContainEqual({ kind: 'domain-rule', ref: 'sd:docs/02-domain.md#rule:PO-2', conclusion: '0019-1' })
  })

  it('M35 规则落点：rules.yaml 模块规则与次序规则的 conclusion', () => {
    const files = withPrinciples({
      'rules.yaml': "rules:\n  modules:\n    - { module: infra, mayDependOn: [], conclusion: '0098-5' }\n",
    })
    const { index, issues } = loadModel(files)
    expect(errors(issues)).toEqual([])
    expect(index.principles!.landings).toContainEqual({ kind: 'rule', ref: 'u:module:infra', conclusion: '0098-5' })
  })
})

describe('C1 错误级校验（CL-4、CL-7）', () => {
  it('失效引用：结论、版本、原则、目标、主题、取代、模块与不变式的 conclusion', () => {
    const bad = `conclusions:
  - id: 0001-1
    name: x
    theme: nowhere
    supersedes: ['0404-1']
    versions:
      - { v: 1, text: x, basedOn: [SP77, '0019-1@v9', GO1], for: [GO9], state: current, at: '2026-12-01' }
`
    const mod = `module:
  id: infra.extra
  name: Extra
  parent: infra
  conclusions: ['0505-1']
  invariants:
    - { text: x, conclusion: '0606-1' }
`
    const { issues } = loadModel(withPrinciples({ 'principles/conclusions/bad.yaml': bad, 'modules/landing.yaml': mod }))
    const msgs = issues.filter(i => i.code === 'principle.ref-missing').map(i => i.message)
    expect(msgs.some(m => m.includes('nowhere'))).toBe(true)
    expect(msgs.some(m => m.includes('0404-1'))).toBe(true)
    expect(msgs.some(m => m.includes('SP77'))).toBe(true)
    expect(msgs.some(m => m.includes('第 9 版'))).toBe(true)
    expect(msgs.some(m => m.includes('GO1') && m.includes('for'))).toBe(true)
    expect(msgs.some(m => m.includes('GO9'))).toBe(true)
    expect(msgs.some(m => m.includes('0505-1'))).toBe(true)
    expect(msgs.some(m => m.includes('0606-1'))).toBe(true)
  })

  it('没有 principles/ 却引用结论：一样是失效引用', () => {
    const mod = "module:\n  id: infra.extra\n  name: Extra\n  parent: infra\n  conclusions: ['0019-1']\n"
    const { issues } = loadModel(sampleFiles({ 'modules/landing.yaml': mod }))
    expect(errors(issues)).toContain('principle.ref-missing')
  })

  it('CL-4 基于成环：报一次 principle.cycle', () => {
    const cyc = `conclusions:
  - { id: c-1, name: a, theme: view, versions: [{ v: 1, text: a, basedOn: [c-2], state: current, at: x }] }
  - { id: c-2, name: b, theme: view, versions: [{ v: 1, text: b, basedOn: [c-3], state: current, at: x }] }
  - { id: c-3, name: c, theme: view, versions: [{ v: 1, text: c, basedOn: [c-1], state: current, at: x }] }
`
    const { issues } = loadModel(withPrinciples({ 'principles/conclusions/cyc.yaml': cyc }))
    expect(issues.filter(i => i.code === 'principle.cycle')).toHaveLength(1)
  })

  it('编号重复与版本号：principle.dup-id、principle.version', () => {
    const dup = `conclusions:
  - { id: 0019-1, name: dup, theme: view, versions: [{ v: 1, text: a, basedOn: [SP1], state: current, at: x }] }
  - { id: v-1, name: v, theme: view, versions: [{ v: 1, text: a, basedOn: [SP1], state: current, at: x }, { v: 3, text: b, basedOn: [SP1], state: current, at: x }] }
`
    const { issues } = loadModel(withPrinciples({ 'principles/conclusions/zz.yaml': dup }))
    expect(errors(issues)).toContain('principle.dup-id')
    expect(issues.filter(i => i.code === 'principle.version')).toHaveLength(2)
  })

  it('M35 旧字段：启用原则链的项目对 adrs / 不变式 adr 给 info 提示（照读）', () => {
    const mod = 'module:\n  id: infra.extra\n  name: Extra\n  parent: infra\n  adrs: [19]\n  invariants:\n    - { text: x, adr: 19 }\n'
    const on = loadModel(withPrinciples({ 'modules/landing.yaml': mod }))
    const hint = on.issues.filter(i => i.code === 'principle.legacy-adr')
    expect(hint).toHaveLength(1)
    expect(hint[0].severity).toBe('info')
    expect(on.index.modules.get('infra.extra')!.adrs).toEqual([19])
    const off = loadModel(sampleFiles({ 'modules/landing.yaml': mod }))
    expect(off.issues.some(i => i.code === 'principle.legacy-adr')).toBe(false)
  })
})

describe('编号小工具（AP-70）', () => {
  it('0019·1 与 0019-1 都认，输出连字符；钉版本拆开', () => {
    expect(normalizeConclusionId('0019·1')).toBe('0019-1')
    expect(conclusionLabel('0019-1')).toBe('0019·1')
    expect(conclusionLabel('say-d2')).toBe('say-d2')
    expect(parseConclusionRef('0019·1@v2')).toEqual({ id: '0019-1', version: 2 })
    expect(parseConclusionRef('SP2')).toEqual({ id: 'SP2' })
  })
})

describe('R-05 版本状态的形状（CL-5、CL-10）', () => {
  const one = (versions: string) =>
    loadModel(withPrinciples({ 'principles/conclusions/z.yaml': `conclusions:\n  - id: z-1\n    name: z\n    theme: view\n    versions:\n${versions}` })).issues.filter(
      i => i.code === 'principle.version',
    )
  const v = (n: number, state: string) => `      - { v: ${n}, text: t${n}, basedOn: [SP1], state: ${state}, at: '2026-12-01' }\n`
  it('全部 old、current 之后还有 old、target 不在最后或不止一个 → principle.version 错误', () => {
    expect(one(v(1, 'old') + v(2, 'old'))).toHaveLength(1)
    expect(one(v(1, 'current') + v(2, 'old'))).toHaveLength(1)
    expect(one(v(1, 'target') + v(2, 'current'))).toHaveLength(1)
    expect(one(v(1, 'old') + v(2, 'target'))).toHaveLength(1)
  })
  it('合法：old… current；old… current target；只有 target（设计副本里新立的）', () => {
    expect(one(v(1, 'old') + v(2, 'current'))).toEqual([])
    expect(one(v(1, 'old') + v(2, 'current') + v(3, 'target'))).toEqual([])
    expect(one(v(1, 'target'))).toEqual([])
  })
  it('根目录（当前版本）写 target → rootVersionIssues 错误；设计算出的目标态不经它', () => {
    const { index } = loadModel(withPrinciples())
    expect(rootVersionIssues(index).map(i => [i.severity, i.message.slice(0, 12)])).toEqual([['error', '结论「say-d2」在根']])
  })
})
