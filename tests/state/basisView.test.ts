/**
 * 设计记录里决定的依据视图（第二十九轮 ⑨、⑯；SY-44、SY-45）：记号、已生效 / 目标分组、无根只在要查的设计里标、落点模块。
 */
import { describe, expect, it } from 'vitest'
import { basisViews, decisionBasisView } from '../../src/state/desk/browse/basisView'
import type { NoteDecision, PrinciplesIndex } from '../../src/model'

const ver = (v: number, text: string, state: 'current' | 'target') => ({ v, text, basedOn: ['SP1'], state, at: '2026-12-01' })
const p = {
  goals: new Map([['GO1', { id: 'GO1', name: '看懂' }]]),
  themes: [],
  principles: new Map([['SP1', { id: 'SP1', name: '一个主语' }]]),
  conclusions: new Map([
    ['0019-1', { id: '0019-1', name: 'a', theme: 't', versions: [ver(1, '选中是唯一主语', 'current')] }],
    ['0020-2', { id: '0020-2', name: 'b', theme: 't', versions: [ver(1, '目标文字', 'target')] }],
  ]),
  landings: [
    { kind: 'module', ref: 'm:state.desk', conclusion: '0019-1' },
    { kind: 'invariant', ref: 'm:layout#inv1', conclusion: 'dsg-d2' },
    { kind: 'rule', ref: 'u:L30', conclusion: '0019-1' },
  ],
  readonly: [],
  statusOf: (id: string) => (id === '0020-2' ? 'target' : 'current'),
  basedOnBy: () => [],
} as unknown as PrinciplesIndex

const d = (over: Partial<NoteDecision>): NoteDecision => ({ id: 'd1', question: 'q', choice: 'c', at: '2026-12-02', by: 'ai', ...over })

describe('决定的依据视图', () => {
  it('基于原则与结论：现行的进「已生效的约束」，目标态的进「还没生效的目标」；落点取模块', () => {
    const v = decisionBasisView('dsg', d({ basis: { basedOn: ['SP1', '0019·1', '0020-2'] } }), p, true)
    expect(v.unrooted).toBe(false)
    expect(v.principles).toEqual([{ ref: 'pr:SP1', label: 'SP1', text: '一个主语' }])
    expect(v.constraints.map(x => x.label)).toEqual(['0019·1'])
    expect(v.targets.map(x => x.label)).toEqual(['0020·2'])
    expect(v.modules).toEqual(['state.desk'])
    expect(v.chips).toEqual([])
  })
  it('立新结论标「新结论」，落点含本决定立的结论；修订标「修订 X」', () => {
    const n = decisionBasisView('dsg', d({ id: 'd2', basis: { basedOn: ['SP1'], conclusion: { name: 'n', text: 't', theme: 'x' } } }), p, true)
    expect(n.chips.map(x => x.text)).toEqual(['新结论'])
    expect(n.conclusion?.id).toBe('dsg-d2')
    expect(n.modules).toEqual(['layout'])
    const r = decisionBasisView('dsg', d({ basis: { revises: '0019-1', conclusion: { name: 'n', text: 't', theme: 'x' } } }), p, true)
    expect(r.chips.map(x => x.text)).toEqual(['修订 0019·1'])
  })
  it('无根：只在要查的设计里标（CL-11）', () => {
    expect(decisionBasisView('dsg', d({}), p, true).chips.map(x => x.text)).toEqual(['⚠ 无根'])
    expect(decisionBasisView('dsg', d({}), p, false).unrooted).toBe(false)
  })
})

describe('修订的结论不重复列成依据', () => {
  it('只出「修订 X」记号，落点照算', () => {
    const v = decisionBasisView('dsg', d({ basis: { revises: '0019-1', conclusion: { name: 'n', text: 't', theme: 'x' } } }), p, true)
    expect(v.constraints).toEqual([])
    expect(v.modules).toEqual(['state.desk'])
  })
})

describe('验收修补 #5、#6', () => {
  const notes = (decisions: NoteDecision[]) => ({ decisions, open: [], lineage: [] }) as never
  it('#5：基于本设计自己立的结论——进「目标」，带名字，不进「已生效的约束」', () => {
    const v = basisViews(
      'dsg',
      notes([
        d({ id: 'd1', basis: { basedOn: ['SP1'], conclusion: { name: '新立的结论', text: '正文', theme: 'x' } } }),
        d({ id: 'd4', basis: { basedOn: ['dsg-d1'] } }),
      ]),
      p,
      true,
    ).get('d4')!
    expect(v.constraints).toEqual([])
    expect(v.targets).toEqual([{ ref: 'cl:dsg-d1', label: 'dsg-d1', text: '新立的结论' }])
  })
  it('#6：被取代的决定带「已被 dN 取代」；作废的取代者不算', () => {
    const m = basisViews(
      'dsg',
      notes([d({ id: 'd1', basis: { basedOn: ['SP1'] } }), d({ id: 'd4', supersedes: ['d1'], basis: { basedOn: ['SP1'] } })]),
      p,
      true,
    )
    expect(m.get('d1')!.chips.map(x => x.text)).toContain('已被 d4 取代')
    expect(m.get('d4')!.chips.some(x => x.kind === 'superseded')).toBe(false)
    const voided = basisViews('dsg', notes([d({ id: 'd1' }), d({ id: 'd4', supersedes: ['d1'], void: { at: 'x', by: 'human', why: 'w' } as never })]), p, false)
    expect(voided.get('d1')!.chips.some(x => x.kind === 'superseded')).toBe(false)
  })
})
