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
  diffClasses,
  diffClassOf,
  depGroupOf,
  matrixProjection,
  placeCounts,
  loadModel,
  moduleElementEdges,
  projectLevel,
  type Baseline,
  type FileDep,
  type LevelContrast,
} from '@/model'
import { setup } from './helpers'
import { frozenH5player, frozenSelf, type FrozenSelf } from './contrastFrozen'
import { pilotFrozenSourceAvailable } from '../../pilot-fixture'
import { RULES } from './helpers'

/** 四处同源要用到的不变式：计数出自 claims / deps / places，本身自洽 */
function selfConsistent(c: LevelContrast) {
  const verdicts = [...c.claims.values()].map(x => x.verdict)
  expect(c.counts.none).toBe(verdicts.filter(v => v === 'none').length)
  expect(c.counts.partial).toBe(verdicts.filter(v => v === 'partial').length)
  expect(c.counts.unproven).toBe(c.counts.none + c.counts.partial)
  expect(c.counts.unjudged).toBe(verdicts.filter(v => v === 'unjudged').length)
  expect(c.counts.undescribed).toBe([...c.deps.values()].filter(d => d.undescribed).length)
  expect(c.counts.places).toBe(c.places.length)
  // CV-7（第二十八轮批 4）：成员条数 = 各处成员相加；CV-6④：每处的不判定相加不超过全层（落在非差异束上的不进任何一处）
  expect(c.counts.members).toBe(sum(c.places, p => p.members.length))
  expect(sum(c.places, p => p.unjudged ?? 0)).toBeLessThanOrEqual(c.counts.unjudged)
  // CV-6：四类首层分类按成员计，相加 = 这一处的成员条数
  for (const p of c.places) expect(sum(diffClasses(p.members), x => x.count)).toBe(p.members.length)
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
    expect(p.known).toBe(p.members.every(m => m.diff === 'violation' && m.known && !m.undescribed))
    expect(p.counts).toEqual(placeCounts(p.members))
  }
  // K29 口径：各处的条数相加 = 页头；依赖表的违规条数相加 = 页头（一条依赖多条违规各算一条、兼有未解释两样各记）
  for (const k of ['none', 'partial', 'undescribed', 'violations', 'knownViolations'] as const) expect(sum(c.places, p => p.counts[k])).toBe(c.counts[k])
  expect(sum(c.deps.values(), d => d.violations)).toBe(c.counts.violations)
  expect(sum(c.deps.values(), d => d.knownViolations)).toBe(c.counts.knownViolations)
  for (const [, d] of c.deps) {
    expect(d.violation).toBe(d.violations === 0 ? null : d.knownViolations === d.violations ? 'known' : 'new')
  }
  for (const m of c.places.flatMap(p => p.members))
    if (m.kind === 'dep') {
      const d = c.deps.get(m.id)!
      expect([m.violations, m.knownViolations, m.undescribed]).toEqual([d.violations, d.knownViolations, d.undescribed])
      expect(m.diff).toBe(d.violation ? 'violation' : 'undescribed')
      expect(m.known).toBe(d.violation === 'known')
    } else expect([m.violations, m.knownViolations, m.undescribed]).toEqual([0, 0, false])
}

const sum = <T,>(xs: Iterable<T>, f: (x: T) => number) => [...xs].reduce((n, x) => n + f(x), 0)
const rel = (id: string, diff: 'none' | 'partial') => ({ kind: 'relation', id, diff, known: false, violations: 0, knownViolations: 0, undescribed: false })
const dep = (id: string, violations: number, knownViolations: number, undescribed: boolean) => ({
  kind: 'dep',
  id,
  diff: violations ? 'violation' : 'undescribed',
  known: violations > 0 && knownViolations === violations,
  violations,
  knownViolations,
  undescribed,
})
const counts = (none: number, partial: number, undescribed: number, violations: number, knownViolations: number) => ({ none, partial, undescribed, violations, knownViolations })

describe('K26–K29 一层的对照结果（两层四模块的夹具）', () => {
  const base = setup()
  const firstViolation = 'exposes:core.api:ui.store->core.api' // 已登记：违规、且被 rel.2 覆盖（不是未解释）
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
    expect(c.counts).toEqual({ unproven: 2, none: 2, partial: 0, undescribed: 3, violations: 3, knownViolations: 1, unjudged: 1, places: 6, members: 6 })
  })

  it('依赖：未解释沿用 report.undescribed；违规新 / 已登记（基线 known）；已豁免的不算；承载链命中（K20）与覆盖关系（K17）分别给出', () => {
    const c = at('sys')
    const none = { violation: null, violations: 0, knownViolations: 0 }
    expect(c.deps.get('ui.view->core.util')).toEqual({ undescribed: true, violation: 'new', violations: 1, knownViolations: 0, carries: [], covers: [] })
    expect(c.deps.get('core.impl->ui.view')).toEqual({ undescribed: true, violation: 'new', violations: 1, knownViolations: 0, carries: [], covers: [] })
    expect(c.deps.get('core.util->ui.view')).toEqual({ undescribed: true, ...none, carries: [], covers: [] })
    expect(c.deps.get('ui.store->core.api')).toEqual({ undescribed: false, violation: 'known', violations: 1, knownViolations: 1, carries: ['rel.2'], covers: ['rel.2'] })
    expect(c.counts).toMatchObject({ violations: 3, knownViolations: 1, undescribed: 3 })
  })

  it('处 = 视图节点对；同一束多种差异只算一处，依赖成员违规优先于未解释；新的在前、已登记在后（不按节点次序）', () => {
    const sys = at('sys')
    selfConsistent(sys)
    expect(sys.places).toEqual([
      {
        key: 'ui=>core',
        members: [dep('ui.store->core.api', 1, 1, false), dep('ui.view->core.util', 1, 0, true)],
        known: false,
        counts: counts(0, 0, 1, 2, 1),
      },
      {
        key: 'core=>ui',
        members: [dep('core.impl->ui.view', 1, 0, true), dep('core.util->ui.view', 0, 0, true)],
        known: false,
        counts: counts(0, 0, 2, 1, 0),
      },
    ])
    const ui = at('ui')
    selfConsistent(ui)
    // ui.store 在视图里排在 boundary:core 之前，但它出发的那处只有已登记的违规，排到最后
    expect(ui.places.map(p => [p.key, p.known])).toEqual([
      ['ui.view=>boundary:core', false],
      ['boundary:core=>ui.view', false],
      ['ui.store=>boundary:core', true],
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

  // 第二十七轮快照（2026-11-20）：DeskState 不再分层，处的两端是子模块（同步件并进同步适配器 state.desk.sync）而不是带；
  // 快照的源码提交里 state.layout → model 的两条依赖已有描述，这一层（也是全项目）不再有未解释，原「未解释承载链命中 0 条」的反查无对象可验
  it('DeskState：未证实 5（无承载 4 · 缺段 1）· 未解释 0 · 违规 0，2 处；新在前，按视图节点次序', () => {
    const c = at('state.desk')
    selfConsistent(c)
    expect(c.counts).toEqual({ unproven: 5, none: 4, partial: 1, undescribed: 0, violations: 0, knownViolations: 0, unjudged: 0, places: 2, members: 5 })
    expect(c.places).toEqual([
      {
        key: 'state.desk.sync=>state.desk.browse',
        members: [
          rel('rel.ad.loading-baselines', 'none'),
          rel('rel.ad.loading-keep', 'none'),
          rel('rel.ad.url-actions', 'partial'),
        ],
        known: false,
        counts: counts(2, 1, 0, 0, 0),
      },
      {
        key: 'state.desk.browse=>state.desk.sync',
        members: [
          rel('rel.ad.actions-url', 'none'),
          rel('rel.p2.layoutsync-read', 'none'),
        ],
        known: false,
        counts: counts(2, 0, 0, 0, 0),
      },
    ])
  })

  it('根层：参与者一端的交互不判定、不计数；「内 N」挂在有内部差异的子模块上', () => {
    const c = at(f.index.rootId)
    selfConsistent(c)
    expect(c.counts).toEqual({ unproven: 0, none: 0, partial: 0, undescribed: 0, violations: 0, knownViolations: 0, unjudged: 13, places: 0, members: 0 })
    expect(new Set([...c.claims.values()].filter(x => x.verdict === 'unjudged').map(x => x.reason))).toEqual(new Set(['actor-or-target']))
    expect([...c.inner]).toEqual([
      ['present', 2],
      ['state', 6],
      ['model', 1],
      ['state.desk', 6],
    ])
  })

  it('同一份结果：同样的输入两次计算逐项相等', () => {
    expect(at('state.desk')).toEqual(at('state.desk'))
  })
})

describe('K29 违规与未解释的口径：一条依赖多条违规、新旧混合、兼有未解释（Codex 实现审核第 3 条）', () => {
  // core.impl 再加一条白名单规则：core.impl → ui.view 同时违背层规则与白名单（两条违规），其中层规则那条已登记；ui.view → core.util 已登记且未解释
  const rules = RULES.replace('    - { module: ui.view, mayDependOn: [ui.store], reason: 视图只认状态 }', '    - { module: ui.view, mayDependOn: [ui.store], reason: 视图只认状态 }\n    - { module: core.impl, mayDependOn: [], reason: 实现不外依赖 }')
  const baseline: Baseline = { createdAt: '2026-11-19', violations: ['deps:ui.view:ui.view->core.util', 'layer:core:core.impl->ui.view'], cyclicity: setup(rules).report.cyclicity }
  const s = setup(rules, baseline)
  const view = projectLevel(s.index, 'sys', DEFAULT_PROJECT_OPTIONS)
  const c = levelContrast(s.index, view, s.report, carriersOf(s.index, s.report, { entryOf: s.entryOf, own: s.own }), baseline)

  it('违规按条（U6）：同一依赖两条违规各算一条，新旧分开计；未解释按依赖、与违规兼有时两样各记；处与页头逐项相等', () => {
    selfConsistent(c)
    expect(s.report.violations.filter(v => v.status !== 'allowed').map(v => `${v.key} ${v.status}`)).toEqual([
      'deps:core.impl:core.impl->ui.view new',
      'deps:ui.view:ui.view->core.util known',
      'exposes:core.api:ui.store->core.api new',
      'layer:core:core.impl->ui.view known',
    ])
    expect(c.counts).toMatchObject({ undescribed: 3, violations: 4, knownViolations: 2 })
    expect(c.deps.get('core.impl->ui.view')).toMatchObject({ undescribed: true, violation: 'new', violations: 2, knownViolations: 1 })
    expect(c.places).toEqual([
      { key: 'ui=>core', members: [dep('ui.store->core.api', 1, 0, false), dep('ui.view->core.util', 1, 1, true)], known: false, counts: counts(0, 0, 1, 2, 1) },
      { key: 'core=>ui', members: [dep('core.impl->ui.view', 2, 1, true), dep('core.util->ui.view', 0, 0, true)], known: false, counts: counts(0, 0, 2, 2, 1) },
    ])
  })

  it('已登记违规兼有未解释的依赖不算「已登记的一处」：未解释是新的差异，导航不往后排', () => {
    const ui = levelContrast(s.index, projectLevel(s.index, 'ui', DEFAULT_PROJECT_OPTIONS), s.report, carriersOf(s.index, s.report, { entryOf: s.entryOf, own: s.own }), baseline)
    selfConsistent(ui)
    const p = ui.places.find(x => x.key === 'ui.view=>boundary:core')!
    expect(p.members).toEqual([dep('ui.view->core.util', 1, 1, true)])
    expect(p.members[0].known).toBe(true)
    expect(p.known).toBe(false)
  })
})

// 冻结的试点项目源码不在本机（缺 ARCH_WORKSPACE_ROOT 指向上游检出）时跳过这组（用例保留，环境配好即全量）；收集期不加载
const H5PLAYER_FROZEN = pilotFrozenSourceAvailable('h5player')
describe.skipIf(!H5PLAYER_FROZEN)('K29 h5player 两层的对账（冻结快照 d7f40860 + 当时的治理基线：违规 164 条，已登记 141）', () => {
  const s: FrozenSelf | undefined = H5PLAYER_FROZEN ? frozenH5player() : undefined
  const at = (level: string) => {
    const view = projectLevel(s!.index, level, DEFAULT_PROJECT_OPTIONS)
    return { view, c: levelContrast(s!.index, view, s!.report, s!.carriers, s!.report.baseline) }
  }
  const matrixSums = (level: string) => {
    const { view, c } = at(level)
    const cells = [...matrixProjection(s!.index, view, 'contrast', 'module', c, s!.report).cells.values()]
    const d = (k: string) => sum(cells, x => (x.diff as Record<string, number> | undefined)?.[k] ?? 0)
    return { none: d('none'), partial: d('partial'), undescribed: d('undescribed'), violations: d('violation') + d('known'), knownViolations: d('known'), unjudged: d('unjudged') }
  }

  it('Infrastructure：页头 = 各处相加 = 依赖表相加 = 矩阵格相加（未证实 9 · 未解释 0 · 违规 164 条（已登记 141）· 9 处）', () => {
    const { c } = at('infra')
    selfConsistent(c)
    expect(c.counts).toEqual({ unproven: 9, none: 9, partial: 0, undescribed: 0, violations: 164, knownViolations: 141, unjudged: 15, places: 9, members: 173 })
    expect(matrixSums('infra')).toEqual({ none: 9, partial: 0, undescribed: 0, violations: 164, knownViolations: 141, unjudged: 15 })
    // 这个快照里没有一条依赖多条违规、新旧混合或兼有未解释——这几种情形由上面的夹具覆盖
    expect([...c.deps.values()].filter(d => d.violations > 1 || (d.violations && d.undescribed) || (d.knownViolations && d.knownViolations < d.violations))).toEqual([])
  })

  it('Application：页头 = 各处相加 = 依赖表相加 = 矩阵格相加（未证实 23（无承载 22 · 缺段 1）· 未解释 0 · 违规 164 条（已登记 141）· 12 处）', () => {
    const { c } = at('app')
    selfConsistent(c)
    expect(c.counts).toEqual({ unproven: 23, none: 22, partial: 1, undescribed: 0, violations: 164, knownViolations: 141, unjudged: 14, places: 12, members: 187 })
    expect(matrixSums('app')).toEqual({ none: 22, partial: 1, undescribed: 0, violations: 164, knownViolations: 141, unjudged: 14 })
    expect([...c.deps.values()].filter(d => d.violations > 1 || (d.violations && d.undescribed) || (d.knownViolations && d.knownViolations < d.violations))).toEqual([])
  })
})

describe('CV-6、CV-7（ADR-0096，第二十八轮批 4）：差异的四类首层人话与处、条的对账', () => {
  it('一个成员只归一类：交互 = 缺代码依据；有违规（含已登记、兼有未解释）的依赖 = 违反规则；其余依赖 = 没写进描述', () => {
    expect(diffClassOf({ kind: 'relation', diff: 'none' })).toBe('unproven')
    expect(diffClassOf({ kind: 'relation', diff: 'partial' })).toBe('unproven')
    expect(diffClassOf({ kind: 'dep', diff: 'violation' })).toBe('violation')
    expect(diffClassOf({ kind: 'dep', diff: 'undescribed' })).toBe('undescribed')
  })
  it('H4 对账例：缺代码依据 2、没写进描述 1 = 成员 3 条；暂时核不了另列、不算成员；为 0 的类不列', () => {
    const members = [rel('r.a', 'none'), rel('r.b', 'partial'), dep('x->y', 0, 0, true)] as Parameters<typeof diffClasses>[0]
    expect(diffClasses(members, 1)).toEqual([
      { cls: 'unproven', label: '缺代码依据', count: 2 },
      { cls: 'undescribed', label: '没写进描述', count: 1 },
      { cls: 'unjudged', label: '暂时核不了', count: 1 },
    ])
    expect(diffClasses([dep('x->y', 2, 1, true)] as Parameters<typeof diffClasses>[0])).toEqual([{ cls: 'violation', label: '违反规则', count: 1 }])
  })
})

describe('W4-7（ADR-0096 能力去向）：全部代码联系的分组——一条依赖只进一组，按最强的文件依赖判', () => {
  const f = (x: Partial<FileDep>): FileDep => ({ from: 'a.ts', to: 'b.ts', via: 'b.ts', kind: 'value', line: 1, ...x })
  it('交互使用 > 组装 > 继承 > 值 > 只引类型', () => {
    expect(depGroupOf({ files: [f({ kind: 'type' }), f({ uses: true, invokes: true })] })).toBe('interaction')
    expect(depGroupOf({ files: [f({ uses: true, invokes: true, invokeKinds: ['new'] }), f({ uses: true })] })).toBe('assembly')
    expect(depGroupOf({ files: [f({ uses: true, invokes: true, invokeKinds: ['extends'] })] })).toBe('extends')
    expect(depGroupOf({ files: [f({ uses: true })] })).toBe('value')
    expect(depGroupOf({ files: [f({ kind: 'type' })] })).toBe('type')
  })
  it('调用与组装同在时算交互使用（要由关系解释的部分优先）', () => {
    expect(depGroupOf({ files: [f({ uses: true, invokes: true, invokeKinds: ['call', 'new'] })] })).toBe('interaction')
  })
})
