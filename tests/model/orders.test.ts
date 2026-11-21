/**
 * 次序规则（ST-11、ST-12、U20，ADR-0090）：orders 段的读入与校验、两种写法与 '*'、底座、坏规则整条丢弃、
 * 判定（违规键 order:<父>/<ID>:<from>-><to>）、例外（U5 rule: order）、基线、守住什么的状态（orderStatus / invariantStatus）。
 */
import { describe, expect, it } from 'vitest'
import {
  load as loadRaw,
  validate,
  assignFiles,
  evaluateRules,
  governanceReport,
  makeBaseline,
  invariantStatus,
  isBase,
  loadModel,
  orderByKey,
  orderJudgement,
  orderStatus,
  projectLevel,
  rulesFor,
  uncheckedInvariants,
  RULE_LABELS,
  type ModuleDep,
  type SourceOwnership,
} from '../../src/model'

const SYSTEM = 'system: { id: sys, name: S }'
const files = (text: string, extra: Record<string, string> = {}) =>
  Object.entries({ 'system.yaml': SYSTEM, 'm.yaml': text, ...extra }).map(([path, t]) => ({ path, text: t }))
const codes = (issues: { code: string; severity: string }[]) => issues.filter(i => i.severity !== 'info').map(i => `${i.severity}:${i.code}`)

const APP = `
modules:
  - id: app
    name: App
    responsibility: 应用
    invariants:
      - { text: 界面不依赖命令行, rule: 'order:app/ui-cli' }
      - 只是一句话
    children:
      - { id: app.ui, name: UI, responsibility: 界面 }
      - { id: app.cli, name: CLI, responsibility: 命令行 }
      - { id: app.core, name: Core, responsibility: 内核, children: [{ id: app.core.x, name: X, responsibility: x }] }
      - { id: app.base, name: Base, responsibility: 底座 }
`
const ORDERS = `
orders:
  app:
    - { id: ui-cli, text: 界面不依赖命令行, from: [app.ui], to: [app.cli] }
    - { id: base, text: 底座不依赖任何兄弟, from: [app.base], to: '*' }
    - { id: pipe, text: 界面 → 内核 → 底座，反向不许, chain: [[app.ui, app.cli], [app.core]] }
`
const load = (orders = ORDERS, app = APP) => loadModel(files(app, { 'intent/strata.yaml': orders }))

const dep = (from: string, to: string): ModuleDep => ({ key: `${from}->${to}`, from, to, files: [{ from: `${from}.ts`, to: `${to}.ts`, via: `${to}.ts`, line: 1, kind: 'value' }] }) as unknown as ModuleDep
const OWN = { owners: new Map(), files: new Map() } as unknown as SourceOwnership

describe('ST-11 orders 的读入与归一', () => {
  it('两种写法归一成禁止对；to: * 展开为其余兄弟；只有一个 from 且 to: * 的是底座', () => {
    const { index, issues } = load()
    expect(codes(issues)).toEqual([])
    const rules = index.orders.get('app')!
    expect(rules.map(r => [r.id, r.form, r.forbid])).toEqual([
      ['ui-cli', 'forbid', [{ lower: ['app.ui'], upper: ['app.cli'] }]],
      ['base', 'forbid', [{ lower: ['app.base'], upper: ['app.ui', 'app.cli', 'app.core'] }]],
      ['pipe', 'chain', [{ lower: ['app.core'], upper: ['app.ui', 'app.cli'] }]],
    ])
    expect(isBase(index, 'app.base')).toBe(true)
    expect(isBase(index, 'app.ui')).toBe(false)
    expect(index.baseOf.get('app.base')!.id).toBe('base')
    expect(orderByKey(index, 'app/pipe')!.text).toContain('内核')
    expect(RULE_LABELS.order).toBe('次序规则')
  })

  it('坏规则整条丢弃：重复 ID、缺 text、两种写法都写、引用非直接子模块、链不足两组或组间重复、from 与 to 相交；父模块不在描述里只提醒', () => {
    const bad = `
orders:
  app:
    - { id: a, text: 好的, from: [app.ui], to: [app.cli] }
    - { id: a, text: 重复, from: [app.ui], to: [app.cli] }
    - { id: b, text: '', from: [app.ui], to: [app.cli] }
    - { id: c, text: 两种, from: [app.ui], to: [app.cli], chain: [[app.ui], [app.cli]] }
    - { id: d, text: 孙模块, from: [app.core.x], to: [app.cli] }
    - { id: e, text: 一组, chain: [[app.ui]] }
    - { id: f, text: 组间重复, chain: [[app.ui], [app.ui, app.cli]] }
    - { id: g, text: 相交, from: [app.ui, app.cli], to: [app.cli] }
  ghost:
    - { id: h, text: 没有父, from: [x], to: [y] }
`
    const { index, issues } = load(bad)
    expect(codes(issues).filter(c => !c.includes('invariant')).sort()).toEqual([
      'error:order.duplicate',
      'error:order.form',
      'error:order.form',
      'error:order.form',
      'error:order.form',
      'error:order.text-missing',
      'error:order.unknown',
      'warning:order.parent-missing',
    ])
    expect(index.orders.get('app')!.map(r => r.id)).toEqual(['a'])
  })

  it('同一模块是两条底座规则的 from：提醒 order.base-duplicate', () => {
    const two = `
orders:
  app:
    - { id: b1, text: 底座, from: [app.base], to: '*' }
    - { id: b2, text: 又是底座, from: [app.base], to: '*' }
`
    expect(codes(load(two).issues).filter(c => !c.includes('invariant'))).toEqual(['warning:order.base-duplicate'])
  })

  it('草图写了的以草图为准（X1）', () => {
    const sk = `sketch:\n  id: s1\n  mount: app\n  orders:\n    app:\n      - { id: only, text: 草图的, from: [app.cli], to: [app.ui] }\n`
    const { index } = loadModel(files(APP, { 'intent/strata.yaml': ORDERS, 'intent/s1.yaml': sk }))
    expect(index.orders.get('app')!.map(r => r.id)).toEqual(['only'])
  })
})

describe('U20 次序判定', () => {
  it('最近公共祖先下两端所在的子模块命中禁止对即违规；孙模块按所在子模块算；同一子模块内不判', () => {
    const { index } = load()
    expect(orderJudgement(index, 'app.ui', 'app.cli').map(h => h.rule.id)).toEqual(['ui-cli'])
    expect(orderJudgement(index, 'app.core.x', 'app.ui').map(h => [h.rule.id, h.from, h.to])).toEqual([['pipe', 'app.core', 'app.ui']])
    expect(orderJudgement(index, 'app.base', 'app.core.x').map(h => h.rule.id)).toEqual(['base'])
    expect(orderJudgement(index, 'app.cli', 'app.ui')).toEqual([])
    expect(orderJudgement(index, 'app.core.x', 'app.core')).toEqual([])
  })

  it('违规键 order:<父>/<ID>:<from>-><to>；例外可写 rule: order；rules.layers: false 一并关掉', () => {
    const { index } = load()
    const vs = evaluateRules(index, OWN, [dep('app.ui', 'app.cli'), dep('app.core.x', 'app.cli')], () => null)
    expect(vs.map(v => [v.key, v.kind, v.at, v.status])).toEqual([
      ['order:app/pipe:app.core.x->app.cli', 'order', 'app/pipe', 'open'],
      ['order:app/ui-cli:app.ui->app.cli', 'order', 'app/ui-cli', 'open'],
    ])
    expect(vs[0].reason).toContain('界面 → 内核 → 底座')
    const allowed = loadModel(files(APP, { 'intent/strata.yaml': ORDERS, 'rules.yaml': 'rules:\n  allow:\n    - { from: app.ui, to: app.cli, rule: order, reason: 示例 }\n' })).index
    const v2 = evaluateRules(allowed, OWN, [dep('app.ui', 'app.cli')], () => null)
    expect(v2.map(v => [v.status, v.allowReason])).toEqual([['allowed', '示例']])
    const off = loadModel(files(APP, { 'intent/strata.yaml': ORDERS, 'rules.yaml': 'rules: { layers: false }\n' })).index
    expect(evaluateRules(off, OWN, [dep('app.ui', 'app.cli')], () => null)).toEqual([])
  })

  it('Q1 rulesFor：路径上约束到该级子模块的次序规则', () => {
    const { index } = load()
    expect(rulesFor(index, 'app.core.x', () => null).orders).toEqual([{ rule: 'app/pipe', text: '界面 → 内核 → 底座，反向不许', module: 'app.core', mustNotDependOn: ['app.ui', 'app.cli'] }])
  })
})

describe('审核 S14：写法与链', () => {
  it('to 写成一个字符串（不是列表也不是 *）、from 写成字符串：order.form，不逐字符展开', () => {
    const bad = "orders:\n  app:\n    - { id: s1, text: 字符串, from: [app.ui], to: app.cli }\n    - { id: s2, text: 字符串, from: app.ui, to: [app.cli] }\n"
    // 文件经 JSON Schema 先拦（schema 错误）；不经 Schema 的模型（内存里的草图等）由 Validator 报 order.form
    const { index, issues } = load(bad)
    expect(codes(issues).filter(c => c.startsWith('error:schema')).length).toBeGreaterThan(0)
    expect((index.orders.get('app') ?? []).map(r => r.forbid)).toEqual([])
    const raw = loadRaw(files(APP, { 'intent/strata.yaml': ORDERS }))
    raw.model.orders = raw.model.orders!.map(r => (r.id === 'ui-cli' ? { ...r, to: 'app.cli' as unknown as string[] } : r.id === 'base' ? { ...r, from: 'app.base' as unknown as string[] } : r))
    const v = validate(raw.model)
    expect(codes(v.issues).filter(c => c.startsWith('error:order'))).toEqual(['error:order.form', 'error:order.form'])
    expect(v.model.orders!.map(r => r.id)).toEqual(['pipe'])
  })

  it('三组的链：每一组不得依赖它前面的全部组', () => {
    const three = "orders:\n  app:\n    - { id: c3, text: 三组, chain: [[app.ui], [app.cli], [app.core, app.base]] }\n"
    const { index } = load(three)
    expect(index.orders.get('app')![0].forbid).toEqual([
      { lower: ['app.cli'], upper: ['app.ui'] },
      { lower: ['app.core', 'app.base'], upper: ['app.ui', 'app.cli'] },
    ])
    expect(orderJudgement(index, 'app.base', 'app.ui').map(h => h.rule.id)).toEqual(['c3'])
    expect(orderJudgement(index, 'app.base', 'app.cli').map(h => h.rule.id)).toEqual(['c3'])
    expect(orderJudgement(index, 'app.base', 'app.core')).toEqual([])
    expect(orderJudgement(index, 'app.ui', 'app.base')).toEqual([])
  })
})

describe('U7 基线：次序规则的违规照层规则一样进基线与棘轮', () => {
  const CODE_APP = `
modules:
  - id: app
    name: App
    responsibility: 应用
    children:
      - { id: app.ui, name: UI, responsibility: 界面, codeRefs: [src/ui/**] }
      - { id: app.cli, name: CLI, responsibility: 命令行, codeRefs: [src/cli/**] }
      - { id: app.core, name: Core, responsibility: 内核, codeRefs: [src/core/**] }
      - { id: app.base, name: Base, responsibility: 底座, codeRefs: [src/base/**] }
`
  const SRC = ['src/ui/a.ts', 'src/cli/b.ts', 'src/core/c.ts', 'src/base/d.ts']
  const fd = (from: string, to: string) => ({ from, to, via: to, kind: 'value' as const, line: 1, uses: true as const, invokes: true as const })
  const run = (deps: ReturnType<typeof fd>[], baseline: Parameters<typeof governanceReport>[4]) => {
    const { index } = loadModel(files(CODE_APP, { 'intent/strata.yaml': ORDERS }))
    const own = assignFiles(index, SRC, [])
    return governanceReport(index, own, { files: SRC, packages: {} }, { deps, external: {}, parsed: deps.length }, baseline)
  }
  it('登记后为已知、不拦；再越界一次为新增', () => {
    const first = run([fd('src/ui/a.ts', 'src/cli/b.ts')], null)
    expect(first.violations.map(v => v.key)).toEqual(['order:app/ui-cli:app.ui->app.cli'])
    const baseline = makeBaseline(first, '2026-11-21')
    expect(baseline.violations).toEqual(['order:app/ui-cli:app.ui->app.cli'])
    const again = run([fd('src/ui/a.ts', 'src/cli/b.ts')], baseline)
    expect(again.violations.map(v => v.status)).toEqual(['known'])
    expect(again.gate.newViolations).toBe(0)
    const more = run([fd('src/ui/a.ts', 'src/cli/b.ts'), fd('src/base/d.ts', 'src/core/c.ts')], baseline)
    expect(more.violations.map(v => [v.key, v.status])).toEqual([
      ['order:app/base:app.base->app.core', 'new'],
      ['order:app/ui-cli:app.ui->app.cli', 'known'],
    ])
    expect(more.gate.newViolations).toBe(1)
  })
})

describe('Codex F1：规则这次没真判时「守住什么」写「—」，不写 ✓', () => {
  const CODE_APP = `
modules:
  - id: app
    name: App
    responsibility: 应用
    invariants:
      - { text: 界面不依赖命令行, rule: 'order:app/ui-cli' }
    children:
      - { id: app.ui, name: UI, responsibility: 界面, codeRefs: [src/ui/**] }
      - { id: app.cli, name: CLI, responsibility: 命令行, codeRefs: [src/cli/**] }
      - { id: app.core, name: Core, responsibility: 内核, codeRefs: [src/core/**] }
      - { id: app.base, name: Base, responsibility: 底座, codeRefs: [src/base/**] }
`
  const SRC = ['src/ui/a.ts', 'src/cli/b.ts', 'src/core/c.ts', 'src/base/d.ts']
  const reportOf = (extra: Record<string, string>) => {
    const { index } = loadModel(files(CODE_APP, { 'intent/strata.yaml': ORDERS, ...extra }))
    const own = assignFiles(index, SRC, [])
    return { index, report: governanceReport(index, own, { files: SRC, packages: {} }, { deps: [], external: {}, parsed: 0 }, null) }
  }

  it('rules.layers: false：次序规则与引用它的不变式都是「—」；开着时是 ✓', () => {
    const on = reportOf({})
    const rule = on.index.orders.get('app')![0]
    const inv = on.index.modules.get('app')!.invariants![0] as { text: string; rule: string }
    expect(orderStatus(on.report, rule).state).toBe('ok')
    expect(invariantStatus(on.index, on.report, inv).state).toBe('ok')
    const off = reportOf({ 'rules.yaml': 'rules: { layers: false }\n' })
    expect(off.report.layersJudged).toBe(false)
    expect(orderStatus(off.report, rule)).toEqual({ state: 'unchecked', violations: 0 })
    expect(invariantStatus(off.index, off.report, inv)).toEqual({ state: 'unchecked', violations: 0 })
    expect(uncheckedInvariants(off.index, 'app', off.report)).toBe(1)
    expect(uncheckedInvariants(on.index, 'app', on.report)).toBe(0)
  })

  it('没有代码事实：「—」；引用的层不约束（迁移来的旧层没写 mayDependOn）或规则不在索引里：「—」', () => {
    const on = reportOf({})
    const inv = { text: 'x', rule: 'order:app/ui-cli' }
    expect(invariantStatus(on.index, null, inv).state).toBe('unchecked')
    expect(invariantStatus(on.index, on.report, { text: 'x', rule: 'order:app/gone' }).state).toBe('unchecked')
    const legacy = loadModel([
      { path: 'system.yaml', text: SYSTEM },
      { path: 'l.yaml', text: 'modules:\n  - { id: l1, name: L1, kind: layer, order: 1, responsibility: x }\n  - { id: l2, name: L2, kind: layer, order: 2, responsibility: x }' },
    ]).index
    expect(invariantStatus(legacy, { violations: [] }, { text: 'x', rule: 'layer:l1' }).state).toBe('unchecked')
  })
})

describe('守住什么的状态（裁决 34、35）', () => {
  it('orderStatus：没有代码事实 —；无违规 ✓；有未豁免违规 ⚠', () => {
    const { index } = load()
    const rule = index.orders.get('app')![0]
    expect(orderStatus(null, rule)).toEqual({ state: 'unchecked', violations: 0 })
    const vs = evaluateRules(index, OWN, [dep('app.ui', 'app.cli')], () => null)
    expect(orderStatus({ violations: vs }, rule)).toEqual({ state: 'violated', violations: 1 })
    expect(orderStatus({ violations: [] }, rule)).toEqual({ state: 'ok', violations: 0 })
  })

  it('invariantStatus：写了 rule 的按规则判，没写的一律 —；uncheckedInvariants 数子树里没写 rule 的条数', () => {
    const { index } = load()
    const [withRule, plain] = index.modules.get('app')!.invariants as [{ text: string; rule: string }, string]
    expect(invariantStatus(index, { violations: [] }, withRule).state).toBe('ok')
    expect(invariantStatus(index, { violations: [] }, { text: plain })).toEqual({ state: 'unchecked', violations: 0 })
    // 审核 S10：与描述页同口径——没有代码事实时写了 rule 的也是「—」，算没检查
    expect(uncheckedInvariants(index, 'app')).toBe(2)
    expect(uncheckedInvariants(index, 'app', { violations: [] })).toBe(1)
    expect(uncheckedInvariants(index, index.rootId, { violations: [] })).toBe(1)
    // rule 写法不对（不是 order: / layer:）：校验报错并去掉 rule，状态为「—」
    expect(invariantStatus(index, { violations: [] }, { text: 'x', rule: 'bogus' }).state).toBe('unchecked')
  })

  it('ST-14：rule 引用不到报错 invariant.rule-unknown', () => {
    const app = APP.replace("rule: 'order:app/ui-cli'", "rule: 'order:app/nope'")
    expect(codes(load(ORDERS, app).issues)).toEqual(['error:invariant.rule-unknown'])
  })
})

describe('O9（ADR-0090 修订）：底座上共用件架', () => {
  it('未分层时底座进 shelf；不是底座的不进', () => {
    const { index } = load()
    const v = projectLevel(index, 'app')
    expect(v.shelf).toEqual(['app.base'])
    expect(v.nodes.find(n => n.id === 'app.base')!.role).toBe('shared')
  })
})
