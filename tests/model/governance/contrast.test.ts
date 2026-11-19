/**
 * K26–K29（ADR-0082）：一层的对照结果——判定与不判定的原因（K26）、归属冲突不判定（K27，裁决 46①）、已登记违规（K28，裁决 46②）、
 * 「处」的划分与次序（K29，裁决 25、32、46③）、「内 N」（裁决 31）；架构台自己的真实判定（冻结快照，L54，裁决 39③）。
 */
import { describe, expect, it } from 'vitest'
import {
  assignFiles,
  carrierOf,
  carriersOf,
  conflictedModules,
  DEFAULT_PROJECT_OPTIONS,
  entryResolver,
  governanceReport,
  levelContrast,
  loadModel,
  moduleElementEdges,
  projectLevel,
  type Baseline,
  type FileDep,
  type LevelContrast,
} from '@/model'
import { setup } from './helpers'
import { frozenSelf } from './contrastFrozen'

/** 四处同源要用到的不变式：计数出自 claims / deps / places，本身自洽 */
function selfConsistent(c: LevelContrast) {
  const verdicts = [...c.claims.values()].map(x => x.verdict)
  expect(c.counts.none).toBe(verdicts.filter(v => v === 'none').length)
  expect(c.counts.partial).toBe(verdicts.filter(v => v === 'partial').length)
  expect(c.counts.unproven).toBe(c.counts.none + c.counts.partial)
  expect(c.counts.unjudged).toBe(verdicts.filter(v => v === 'unjudged').length)
  expect(c.counts.undescribed).toBe([...c.deps.values()].filter(d => d.undescribed).length)
  expect(c.counts.places).toBe(c.places.length)
  for (const [, x] of c.claims) {
    expect(x.weak).toBe(x.verdict === 'module-level' || x.verdict === 'external')
    expect(!!x.reason).toBe(x.verdict === 'unjudged')
  }
  // 每条无承载 / 缺段的交互、每条有差异的依赖恰好在一处
  const members = c.places.flatMap(p => p.members.map(m => `${m.kind}:${m.id}`))
  expect(new Set(members).size).toBe(members.length)
  expect(members.filter(m => m.startsWith('relation:')).length).toBe(c.counts.unproven)
  expect(members.filter(m => m.startsWith('dep:')).length).toBe([...c.deps.values()].filter(d => d.undescribed || d.violation).length)
  // 新的在前、已登记的在后；成员交互在前、依赖在后
  const firstKnown = c.places.findIndex(p => p.known)
  if (firstKnown >= 0) expect(c.places.slice(firstKnown).every(p => p.known)).toBe(true)
  for (const p of c.places) {
    const kinds = p.members.map(m => m.kind)
    expect(kinds).toEqual([...kinds].sort((a, b) => (a === b ? 0 : a === 'relation' ? -1 : 1)))
    expect(p.known).toBe(p.members.every(m => m.diff === 'violation' && m.known))
  }
}

describe('K26–K29 一层的对照结果（两层四模块的夹具）', () => {
  const base = setup()
  const firstViolation = base.report.violations.find(v => v.status !== 'allowed')!.key // deps:ui.view:ui.view->core.util
  const baseline: Baseline = { createdAt: '2026-11-19', violations: [firstViolation], cyclicity: base.report.cyclicity }
  const s = setup(undefined, baseline)
  const carriers = carriersOf(s.index, s.report, { entryOf: s.entryOf, own: s.own })
  const at = (level: string) => levelContrast(s.index, projectLevel(s.index, level, DEFAULT_PROJECT_OPTIONS), s.report, carriers, baseline)

  it('判定与不判定：模块级算弱承载；一端是目标态为不判定（actor-or-target），不进差异', () => {
    const c = at('core')
    selfConsistent(c)
    expect(Object.fromEntries(c.claims)).toEqual({
      'rel.2': { verdict: 'module-level', weak: true },
      'rel.3': { verdict: 'none', weak: false },
      'rel.4': { verdict: 'none', weak: false },
      'rel.5': { verdict: 'unjudged', reason: 'actor-or-target', weak: false },
      'rel.6': { verdict: 'module-level', weak: true },
    })
    expect(c.counts).toEqual({ unproven: 2, none: 2, partial: 0, undescribed: 3, violations: 3, knownViolations: 1, unjudged: 1, places: 6 })
  })

  it('依赖：未解释沿用 report.undescribed；违规新 / 已登记（基线 known）；已豁免的不算；承载链命中（K20）与覆盖关系（K17）分别给出', () => {
    const c = at('sys')
    expect(c.deps.get('ui.view->core.util')).toEqual({ undescribed: true, violation: 'known', carries: [], covers: [] })
    expect(c.deps.get('core.impl->ui.view')).toEqual({ undescribed: true, violation: 'new', carries: [], covers: [] })
    expect(c.deps.get('core.util->ui.view')).toEqual({ undescribed: true, violation: null, carries: [], covers: [] })
    expect(c.deps.get('ui.store->core.api')).toEqual({ undescribed: false, violation: 'new', carries: ['rel.2'], covers: ['rel.2'] })
    expect(c.counts).toMatchObject({ violations: 3, knownViolations: 1, undescribed: 3 })
  })

  it('处 = 视图节点对；同一束多种差异只算一处，依赖成员违规优先于未解释；新的在前、已登记在后（不按节点次序）', () => {
    const sys = at('sys')
    selfConsistent(sys)
    expect(sys.places).toEqual([
      {
        key: 'ui=>core',
        members: [
          { kind: 'dep', id: 'ui.store->core.api', diff: 'violation', known: false },
          { kind: 'dep', id: 'ui.view->core.util', diff: 'violation', known: true },
        ],
        known: false,
      },
      {
        key: 'core=>ui',
        members: [
          { kind: 'dep', id: 'core.impl->ui.view', diff: 'violation', known: false },
          { kind: 'dep', id: 'core.util->ui.view', diff: 'undescribed', known: false },
        ],
        known: false,
      },
    ])
    const ui = at('ui')
    selfConsistent(ui)
    // ui.view 在视图里排第一，但它出发的那处只有已登记的违规，排到最后
    expect(ui.places.map(p => [p.key, p.known])).toEqual([
      ['ui.store=>boundary:core', false],
      ['boundary:core=>ui.view', false],
      ['ui.view=>boundary:core', true],
    ])
  })

  it('「内 N」：子模块节点子树内部的无承载、缺段、未解释、新违规条数；没有的不列', () => {
    expect([...at('sys').inner]).toEqual([['core', 2]])
    expect(at('core').inner.size).toBe(0)
  })

  it('没有基线：违规全部算新的', () => {
    const c = levelContrast(base.index, projectLevel(base.index, 'sys', DEFAULT_PROJECT_OPTIONS), base.report, carriersOf(base.index, base.report, { entryOf: base.entryOf, own: base.own }), null)
    expect(c.counts).toMatchObject({ violations: 3, knownViolations: 0 })
    expect(c.places.every(p => !p.known)).toBe(true)
  })
})

describe('K27 归属冲突造成的无承载 → 不判定（裁决 46①）', () => {
  const MODEL = `
modules:
  - { id: x, name: X, responsibility: 发起方, codeRefs: [src/x/**, src/shared/s.ts] }
  - { id: y, name: Y, responsibility: 同认领共用文件, codeRefs: [src/y/**, src/shared/s.ts] }
  - { id: z, name: Z, responsibility: 接收方, codeRefs: [src/z/**] }
  - { id: w, name: W, responsibility: 不相干, codeRefs: [src/w/**] }
  - { id: bus, name: Bus, role: bus, responsibility: 总线, codeRefs: [src/bus/**] }
relations:
  - { id: r.conf, from: x, to: z, type: calls }
  - { id: r.bus, from: x, to: w, type: notifies, via: 'bus:bus' }
  - { id: r.plain, from: w, to: z, type: calls }
`
  const SRC = ['src/x/x.ts', 'src/y/y.ts', 'src/shared/s.ts', 'src/z/z.ts', 'src/w/w.ts', 'src/bus/b.ts']
  const dep = (from: string, to: string): FileDep => ({ from, to, via: to, kind: 'value', line: 1, uses: true, invokes: true })
  // 共用文件里调用了 z 与总线：两条依赖都因归属冲突被丢弃（G6）
  const DEPS = [dep('src/shared/s.ts', 'src/z/z.ts'), dep('src/shared/s.ts', 'src/bus/b.ts')]
  const { index } = loadModel([
    { path: 'system.yaml', text: 'system: { id: sys, name: S }' },
    { path: 'm.yaml', text: MODEL },
  ])
  const own = assignFiles(index, SRC, [])
  const tree = { files: SRC, packages: {} }
  const report = governanceReport(index, own, tree, { deps: DEPS, external: {}, parsed: SRC.length }, null)
  const src = { entryOf: entryResolver(index, own, tree), own }

  it('冲突文件的认领者：丢弃的依赖里多归属那一端的全部认领模块', () => {
    expect(own.conflicts).toEqual(['src/shared/s.ts'])
    expect(report.conflicted).toEqual(DEPS)
    expect([...conflictedModules(own, report.conflicted)].sort()).toEqual(['x', 'y'])
  })

  it('carrierOf：给了冲突模块时，所需段一端涉及它们的无承载改不判定；不相干的无承载照旧', () => {
    const edges = moduleElementEdges(index, report, src)
    const r = (id: string) => index.relations.get(id)!
    expect(carrierOf(index, report, edges, r('r.conf'))?.verdict).toBe('none')
    const conflicted = conflictedModules(own, report.conflicted)
    expect(carrierOf(index, report, edges, r('r.conf'), conflicted)).toBeNull()
    expect(carrierOf(index, report, edges, r('r.bus'), conflicted)).toBeNull()
    expect(carrierOf(index, report, edges, r('r.plain'), conflicted)?.verdict).toBe('none')
    const all = carriersOf(index, report, src)
    expect([...all.keys()]).toEqual(['r.plain'])
  })

  it('levelContrast：不判定（ownership-conflict）灰显不计数；命令行同口径——carrier.gap 不再报冲突造成的无承载', () => {
    const c = levelContrast(index, projectLevel(index, 'sys', DEFAULT_PROJECT_OPTIONS), report, carriersOf(index, report, src), null)
    expect(c.claims.get('r.conf')).toEqual({ verdict: 'unjudged', reason: 'ownership-conflict', weak: false })
    expect(c.claims.get('r.bus')).toEqual({ verdict: 'unjudged', reason: 'ownership-conflict', weak: false })
    expect(c.claims.get('r.plain')).toEqual({ verdict: 'none', weak: false })
    expect(c.counts).toMatchObject({ unproven: 1, none: 1, unjudged: 2, places: 1 })
    expect(c.places.map(p => p.key)).toEqual(['w=>z'])
    expect(report.issues.filter(i => i.code === 'carrier.gap').map(i => i.message)).toEqual([])
  })
})

describe('K26–K29 架构台自己的真实判定（冻结快照，裁决 39③）', () => {
  const f = frozenSelf()
  const at = (level: string) => levelContrast(f.index, projectLevel(f.index, level, DEFAULT_PROJECT_OPTIONS), f.report, f.carriers, f.baseline)

  it('DeskState：未证实 5（无承载 4 · 缺段 1）· 未解释 2 · 违规 0，3 处；新在前，按视图节点次序', () => {
    const c = at('state.desk')
    selfConsistent(c)
    expect(c.counts).toEqual({ unproven: 5, none: 4, partial: 1, undescribed: 2, violations: 0, knownViolations: 0, unjudged: 0, places: 3 })
    expect(c.places).toEqual([
      {
        key: 's:state.desk/sync=>s:state.desk/session',
        members: [
          { kind: 'relation', id: 'rel.ad.loading-baselines', diff: 'none', known: false },
          { kind: 'relation', id: 'rel.ad.loading-keep', diff: 'none', known: false },
          { kind: 'relation', id: 'rel.ad.url-actions', diff: 'partial', known: false },
        ],
        known: false,
      },
      {
        key: 's:state.desk/session=>s:state.desk/sync',
        members: [
          { kind: 'relation', id: 'rel.ad.actions-url', diff: 'none', known: false },
          { kind: 'relation', id: 'rel.p2.layoutsync-read', diff: 'none', known: false },
        ],
        known: false,
      },
      {
        key: 'boundary:state.layout=>boundary:model',
        members: [
          { kind: 'dep', id: 'state.layout.runner.boundaries->model.governance.structure', diff: 'undescribed', known: false },
          { kind: 'dep', id: 'state.layout.runner.boundaries->model.types', diff: 'undescribed', known: false },
        ],
        known: false,
      },
    ])
    // 未解释的依赖：承载链命中 0 条（裁决 30 的反查）
    for (const m of c.places[2].members) expect(c.deps.get(m.id)!.carries).toEqual([])
  })

  it('根层：参与者一端的交互不判定、不计数；「内 N」挂在有内部差异的子模块上', () => {
    const c = at(f.index.rootId)
    selfConsistent(c)
    expect(c.counts).toEqual({ unproven: 0, none: 0, partial: 0, undescribed: 2, violations: 0, knownViolations: 0, unjudged: 13, places: 1 })
    expect(new Set([...c.claims.values()].filter(x => x.verdict === 'unjudged').map(x => x.reason))).toEqual(new Set(['actor-or-target']))
    expect([...c.inner]).toEqual([
      ['state', 6],
      ['model', 1],
      ['state.desk', 6],
    ])
  })

  it('同一份结果：同样的输入两次计算逐项相等', () => {
    expect(at('state.desk')).toEqual(at('state.desk'))
  })
})
