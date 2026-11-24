/**
 * PC-16、PC-17（ADR-0093，裁决 35）：「守住什么」——先列次序规则（标「次序」）再列不变式；✓ / ⚠ 只来自机器能查的规则，其余「—」并给「加检查」预填句；
 * 卡头「k 守住 · m 没有检查」（有违反时插入「v 被违反」）。PC-15：怎么分的层行。GT-11（融合 W4 A8）：进了架构检查的标记。
 */
import { describe, expect, it } from 'vitest'
import { loadModel, moduleBrief, type GovernanceReport } from '../../src/model'
import { guardHead, guardRowsOf, invariantState, orderState, splitLayersOf } from '../../src/state/desk/browse/guards'

const { index } = loadModel([
  { path: 'system.yaml', text: 'system: { id: sys, name: 系统 }' },
  {
    path: 'modules.yaml',
    text: `
modules:
  - id: core
    name: 内核
    responsibility: x
    invariants: [不依赖界面, { text: 只经端口往来, adr: 52 }]
    children:
      - { id: core.a, name: A, responsibility: x }
      - { id: core.b, name: B, responsibility: x }
`,
  },
  // Codex F1（线 A）：layer: 引用要指到索引里真在约束的层，才会判（否则为 —）
  { path: 'intent/strata.yaml', text: 'strata:\n  sys:\n    - { id: top, name: 顶层, order: 1, members: [core], mayDependOn: [] }\n' },
])
// 线 A 合入前 index 没有 orders：按 I1 的形状挂一份
;(index as unknown as { orders: Map<string, unknown[]> }).orders = new Map([['core', [{ parent: 'core', id: 'a-not-b', text: 'A 不依赖 B' }]]])
const report = (violations: { kind: string; at: string; status: string }[]) => ({ violations }) as unknown as GovernanceReport

describe('PC-17 守住什么', () => {
  it('次序在前、不变式在后；没有代码事实时次序为 —；没写 rule 的不变式一律 — 并带「加检查」', () => {
    const rows = guardRowsOf(index, null, 'core')
    expect(rows.map(r => [r.kind, r.state])).toEqual([
      ['order', 'unchecked'],
      ['invariant', 'unchecked'],
      ['invariant', 'unchecked'],
    ])
    expect(rows[1].ask).toContain('不依赖界面')
    expect(rows[2].adr).toBe(52)
    expect(guardHead(rows)).toBe('0 守住 · 3 没有检查')
  })
  it('次序规则：有代码事实且没有未豁免违规 ✓，有违规 ⚠（已豁免不算）', () => {
    expect(orderState(report([]), { parent: 'core', id: 'a-not-b' })).toEqual({ state: 'ok', violations: 0 })
    const bad = report([
      { kind: 'order', at: 'core/a-not-b', status: 'new' },
      { kind: 'order', at: 'core/a-not-b', status: 'allowed' },
    ])
    expect(orderState(bad, { parent: 'core', id: 'a-not-b' })).toEqual({ state: 'violated', violations: 1 })
    const rows = guardRowsOf(index, bad, 'core')
    expect(guardHead(rows)).toBe('0 守住 · 1 被违反 · 2 没有检查')
  })
  it('不变式写了 rule：order: 按次序规则判，layer: 按层规则判；引用写错为 —', () => {
    const r = report([{ kind: 'layer', at: 'top', status: 'known' }])
    expect(invariantState(index, r, { text: 'x', rule: 'order:core/a-not-b' } as never).state).toBe('ok')
    expect(invariantState(index, r, { text: 'x', rule: 'layer:top' } as never)).toEqual({ state: 'violated', violations: 1 })
    expect(invariantState(index, r, { text: 'x', rule: 'bogus' } as never).state).toBe('unchecked')
    expect(invariantState(index, r, { text: 'x' }).state).toBe('unchecked')
  })
})

describe('GT-11 「进了架构检查」（融合 W4 A8）', () => {
  it('次序规则进了；写了能解析的 rule 的不变式进了；没写 rule、写错、引用的层不约束都没进——与这次有没有代码事实无关', async () => {
    const { inArchGate } = await import('../../src/model')
    const rows = guardRowsOf(index, null, 'core')
    expect(rows.map(r => [r.kind, r.gated])).toEqual([
      ['order', true],
      ['invariant', false],
      ['invariant', false],
    ])
    expect(inArchGate(index, { kind: 'invariant', inv: { text: 'x', rule: 'order:core/a-not-b' } as never })).toBe(true)
    expect(inArchGate(index, { kind: 'invariant', inv: { text: 'x', rule: 'layer:top' } as never })).toBe(true)
    expect(inArchGate(index, { kind: 'invariant', inv: { text: 'x', rule: 'order:core/nope' } as never })).toBe(false)
    expect(inArchGate(index, { kind: 'invariant', inv: { text: 'x', rule: 'bogus' } as never })).toBe(false)
  })
  it('项目关掉层与次序检查（rules.layers: false）时都不算', async () => {
    const { inArchGate } = await import('../../src/model')
    const off = { ...index, model: { ...index.model, rules: { layers: false } } } as typeof index
    expect(inArchGate(off, { kind: 'order' })).toBe(false)
    expect(inArchGate(off, { kind: 'invariant', inv: { text: 'x', rule: 'layer:top' } as never })).toBe(false)
  })
})

describe('PC-15 怎么分', () => {
  it('没声明分层为空；声明了的每层一行，层名、成员数（层模块的子模块数）、归属判据', () => {
    expect(splitLayersOf(index, 'core')).toEqual([])
    const s = loadModel([
      { path: 'system.yaml', text: 'system: { id: sys, name: 系统 }' },
      {
        path: 'modules.yaml',
        text: 'modules:\n  - { id: a, name: A, responsibility: x, children: [{ id: a.x, name: X, responsibility: x }] }\n  - { id: b, name: B, responsibility: x }',
      },
      {
        path: 'intent/strata.yaml',
        text: 'strata:\n  sys:\n    - { id: top, name: 上层, order: 1, admits: 入口, members: [a] }\n    - { id: low, name: 下层, order: 2, members: [b] }\n',
      },
    ]).index
    expect(splitLayersOf(s, 'sys').map(l => [l.name, l.module, l.members, l.admits])).toEqual([
      ['上层', 'a', 1, '入口'],
      ['下层', 'b', 0, undefined],
    ])
  })
})

describe('U20 进模块面板「生效的规则」（moduleBrief 透传 orders）', () => {
  it('父模块的次序规则里压在本模块上的那几条随 rules.orders 给出，模块写成「ID（名称）」', () => {
    const { index: idx } = loadModel([
      { path: 'system.yaml', text: 'system: { id: sys, name: S }' },
      {
        path: 'm.yaml',
        text: 'modules:\n  - id: app\n    name: App\n    responsibility: x\n    children:\n      - { id: app.ui, name: UI, responsibility: x }\n      - { id: app.cli, name: CLI, responsibility: x }\n',
      },
      { path: 'intent/strata.yaml', text: 'orders:\n  app:\n    - { id: ui-cli, text: 界面不依赖命令行, from: [app.ui], to: [app.cli] }\n' },
    ])
    const b = moduleBrief(idx, () => null, 'app.ui')!
    expect(b.rules.orders).toEqual([{ rule: 'app/ui-cli', text: '界面不依赖命令行', module: 'app.ui（UI）', mustNotDependOn: ['app.cli（CLI）'] }])
  })
})
