/** 据此起草分层（ST-13，ADR-0090 §6，01 1-5）：入口条件与按行给出的草案、预填句 */
import { describe, expect, it } from 'vitest'
import { draftPrompt, draftStrata, levelPositions, loadModel, needsDraft, tierView } from '../../src/model'

const SYSTEM = 'system: { id: sys, name: S }'
const load = (text: string, extra: Record<string, string> = {}) =>
  loadModel(Object.entries({ 'system.yaml': SYSTEM, 'm.yaml': text, ...extra }).map(([path, t]) => ({ path, text: t }))).index
const MODS = (n: number) =>
  `modules:\n  - id: p\n    name: P\n    responsibility: p\n    children:\n${Array.from({ length: n }, (_, i) => `      - { id: p.m${i}, name: M${i}, responsibility: m${i} }`).join('\n')}\n`

describe('ST-13 据此起草', () => {
  it('没分层且子模块多于 7 个才出入口；分层了或不超过 7 个不出', () => {
    expect(needsDraft(load(MODS(8)), 'p')).toBe(true)
    expect(needsDraft(load(MODS(7)), 'p')).toBe(false)
  })

  it('按行给草案（每行一层），孤立的收进「未定」；预填句写明位置来源', () => {
    const idx = load(MODS(8) + 'relations:\n  - { id: r1, from: p.m0, to: p.m1, type: queries, description: x }\n  - { id: r2, from: p.m1, to: p.m2, type: queries, description: x }\n')
    const pos = levelPositions(idx, tierView(idx, 'p'), null)!
    const d = draftStrata(idx, 'p', pos)
    expect(d.source).toBe('claims')
    expect(d.strata.map(s => [s.id, s.order, s.members])).toEqual([
      ['tier-1', 1, ['p.m0']],
      ['tier-2', 2, ['p.m1']],
      ['tier-3', 3, ['p.m2']],
      ['tier-undecided', 4, ['p.m3', 'p.m4', 'p.m5', 'p.m6', 'p.m7']],
    ])
    expect(d.mismatches).toEqual([])
    const text = draftPrompt(idx, 'p', d)
    expect(text).toContain('「P」这一级还没分层')
    expect(text).toContain('无代码事实')
    expect(text).toContain('asks')
  })
})
