/**
 * 位置按依赖方向（ADR-0090 §4，L28 改写，裁决 20、21）：levelPositions 的两种来源（代码 / 交互）、机制方向、
 * channel:* 不推、环同行、孤立、折叠的「+N」取成员最上一行、分层总览不给。
 */
import { describe, expect, it } from 'vitest'
import { claimDeps, levelPositions, loadModel, projectLevel, type GovernanceReport, type ModuleDep } from '../../src/model'

const SYSTEM = 'system: { id: sys, name: S }'
const load = (text: string, extra: Record<string, string> = {}) =>
  loadModel(Object.entries({ 'system.yaml': SYSTEM, 'm.yaml': text, ...extra }).map(([path, t]) => ({ path, text: t }))).index

const kids = (n: number) =>
  Array.from({ length: n }, (_, i) => `      - { id: p.m${i}, name: M${i}, responsibility: m${i} }`).join('\n')
const MODS = (n: number, extra = '') => `
modules:
  - id: p
    name: P
    responsibility: p
    children:
${kids(n)}
${extra}`

const rel = (id: string, from: string, to: string, type: string, via?: string) =>
  `  - { id: ${id}, from: ${from}, to: ${to}, type: ${type}, description: ${id}${via ? `, via: '${via}'` : ''} }`

describe('claimDeps：从声明的交互按机制推依赖', () => {
  it('调用 A→B 即 A 依赖 B；通知、流 A→B 即 B 依赖 A；channel:* 不推', () => {
    const idx = load(
      MODS(4) +
        ['relations:', rel('r1', 'p.m0', 'p.m1', 'queries'), rel('r2', 'p.m1', 'p.m2', 'notifies'), rel('r3', 'p.m2', 'p.m3', 'streams'), rel('r4', 'p.m0', 'p.m3', 'commands', 'channel:http')].join('\n'),
    )
    const deps = [...claimDeps(idx, projectLevel(idx, 'p')).values()].map(d => `${d.from}->${d.to}`).sort()
    expect(deps).toEqual(['p.m0->p.m1', 'p.m2->p.m1', 'p.m3->p.m2'])
  })
})

describe('levelPositions', () => {
  const RELS = ['relations:', rel('r1', 'p.m0', 'p.m1', 'queries'), rel('r2', 'p.m1', 'p.m2', 'commands'), rel('r3', 'p.m2', 'p.m1', 'queries')].join('\n')

  it('没有代码事实：按交互，依赖方在上、被依赖的在下；环同行；孤立单列', () => {
    const idx = load(MODS(4) + RELS)
    const pos = levelPositions(idx, projectLevel(idx, 'p'), null)!
    expect(pos.source).toBe('claims')
    expect(Object.fromEntries(pos.row)).toEqual({ 'p.m0': 0, 'p.m1': 1, 'p.m2': 1 })
    expect(pos.rows).toBe(2)
    expect(pos.cycles).toEqual([['p.m1', 'p.m2']])
    expect(pos.isolated).toEqual(['p.m3'])
  })

  it('有代码事实：按值依赖（同 L28），不看交互', () => {
    const idx = load(MODS(4) + RELS)
    const d = (from: string, to: string) => ({ key: `${from}->${to}`, from, to, files: [{ from: 'a.ts', to: 'b.ts', via: 'b.ts', line: 1, kind: 'value' }] }) as unknown as ModuleDep
    const report = { moduleDeps: new Map([['x', d('p.m3', 'p.m0')]]) } as unknown as Pick<GovernanceReport, 'moduleDeps'>
    const pos = levelPositions(idx, projectLevel(idx, 'p'), report)!
    expect(pos.source).toBe('code')
    expect(Object.fromEntries(pos.row)).toEqual({ 'p.m3': 0, 'p.m0': 1 })
    expect(pos.isolated).toEqual(['p.m1', 'p.m2'])
  })

  it('分层总览不给（位置由带决定）', () => {
    const idx = load(MODS(2), { 'intent/strata.yaml': 'strata:\n  p:\n    - { id: a, name: A, members: [p.m0] }\n    - { id: b, name: B, members: [p.m1] }\n' })
    expect(levelPositions(idx, projectLevel(idx, 'p'), null)).toBeNull()
  })

  it('折叠（O8）：「+N」取成员中最上的一行', () => {
    const many = MODS(9).replace('      - { id: p.m0, name: M0, responsibility: m0 }', '      - { id: p.m0, name: M0, responsibility: m0, role: core }')
    const idx = load(many + ['relations:', rel('r1', 'p.m0', 'p.m5', 'queries'), rel('r2', 'p.m5', 'p.m6', 'queries'), rel('r3', 'p.m7', 'p.m6', 'queries')].join('\n'))
    const v = projectLevel(idx, 'p')
    expect(v.fold?.members.length).toBeGreaterThan(0)
    const pos = levelPositions(idx, v, null)!
    expect(pos.row.get('p.m0')).toBe(0)
    expect(pos.row.get(v.fold!.id)).toBe(0)
  })
})
