/**
 * DL-109 结构漏边、DL-110 交接条目三态与 AP-7 契约形状的检查单（checklistOf）。
 */
import { describe, expect, it } from 'vitest'
import { checklistOf, contractGate, emptyNotes, loadModel, structureLeaks, type SketchSet } from '../../src/model'
import { isChecklist } from '../../src/model/contracts/agentInterface'

const { index: base } = loadModel([
  { path: 'system.yaml', text: 'system: { id: sys, name: Sys }' },
  {
    path: 'modules/m.yaml',
    text: `modules:
  - { id: app, name: 应用, responsibility: 应用 }
  - { id: app.s, name: 子, parent: app, responsibility: 子 }
  - { id: app.s.a, name: 甲, parent: app.s, responsibility: 甲 }
  - { id: app.s.old, name: 旧, parent: app.s, responsibility: 旧 }
relations:
  - { id: r.a-old, from: app.s.a, to: app.s.old, type: commands }
`,
  },
])
const sketch = (modules: object[], relations: object[] = []): SketchSet => ({ 'app.s': { id: 'd', mount: 'app.s', modules, relations } as never })

describe('DL-109 结构漏边', () => {
  it('① 新模块没有入边：非核心拦、不可放行；核心可放行，放行了的不列', () => {
    const s = sketch([
      { id: 'app.s.a', name: '甲' },
      { id: 'app.s.old', name: '旧' },
      { id: 'app.s.n', name: '新' },
      { id: 'app.s.k', name: '核', role: 'core' },
    ])
    const items = structureLeaks('d', s, base, []).sort((a, b) => a.key.localeCompare(b.key))
    expect(items.map(x => [x.key, x.waivable])).toEqual([
      ['inbound:app.s.k', true],
      ['inbound:app.s.n', false],
    ])
    expect(items[1].anchor).toBe('m:app.s.n@design:d')
    expect(structureLeaks('d', s, base, [], undefined, [{ kind: 'inbound', module: 'app.s.k' }]).map(x => x.key)).toEqual(['inbound:app.s.n'])
  })
  it('② 删掉的模块的入边：没改挂到去向也没删来源 → 拦；按血缘改挂了 → 不列', () => {
    const removed = sketch([{ id: 'app.s.a', name: '甲' }, { id: 'app.s.new', name: '新' }], [{ id: 'r.x', from: 'app.s.new', to: 'app.s.a', type: 'queries' }])
    expect(structureLeaks('d', removed, base, []).map(x => x.key)).toContain('rehang:r.a-old')
    const rehung = sketch(
      [{ id: 'app.s.a', name: '甲' }, { id: 'app.s.new', name: '新' }],
      [{ id: 'r.a-new', from: 'app.s.a', to: 'app.s.new', type: 'commands' }],
    )
    const lineage = [{ id: 'l1', from: ['app.s.old'], to: ['app.s.new'], kind: 'move' as const, at: '', by: 'ai' as const }]
    expect(structureLeaks('d', rehung, base, lineage).map(x => x.key)).not.toContain('rehang:r.a-old')
  })
  it('DL-113 显式删除与级联删除分开：入边在决定的 keeps 里算显式删除、不列；只是随模块消失的（级联）仍要求改挂', () => {
    const removed = sketch([{ id: 'app.s.a', name: '甲' }])
    expect(structureLeaks('d', removed, base, []).map(x => x.key)).toContain('rehang:r.a-old')
    expect(structureLeaks('d', removed, base, [], undefined, [], new Set(['r.a-old'])).map(x => x.key)).not.toContain('rehang:r.a-old')
    const decided = { ...emptyNotes(), decisions: [{ id: 'd1', question: '旧的入边', choice: '不要了', keeps: ['r.a-old'], at: '', by: 'human' as const }] }
    const voided = { ...emptyNotes(), decisions: [{ ...decided.decisions[0], void: { reason: '改主意', at: '' } }] }
    const keys = (notes: typeof decided) =>
      checklistOf({ design: 'd', sketches: removed, baseline: base, current: base, persistent: [], notes, explained: new Set() }).items.map(x => x.key)
    expect(keys(decided)).not.toContain('rehang:r.a-old')
    expect(keys(voided)).toContain('rehang:r.a-old')
  })
})

describe('AP-7 checklistOf（契约形状）', () => {
  it('开着的交接拦（after: merge 不拦）；没有图解的新模块只提醒；blockedBy 是第一类拦的「<类> N 项」', () => {
    const s = sketch([{ id: 'app.s.a', name: '甲' }, { id: 'app.s.old', name: '旧' }, { id: 'app.s.n', name: '新' }], [{ id: 'r.a-n', from: 'app.s.a', to: 'app.s.n', type: 'commands' }])
    const notes = {
      ...emptyNotes(),
      handoffs: [
        { id: 'h1', key: 'a|', text: '请确认', at: '', by: 'ai' as const },
        { id: 'h2', key: 'b|', text: '合入后', after: 'merge' as const, at: '', by: 'ai' as const },
      ],
    }
    const c = checklistOf({ design: 'd', sketches: s, baseline: base, current: base, persistent: [], notes, explained: new Set() })
    expect(isChecklist(c)).toBe(true)
    expect(c.items.filter(x => x.kind === 'handoff').map(x => x.key)).toEqual(['h1'])
    expect(c.items.find(x => x.kind === 'explainer')).toMatchObject({ key: 'explainer:app.s.n', blocks: false })
    expect(c).toMatchObject({ canAccept: false, blockedBy: '需要你做的事 1 项' })
    const done = checklistOf({ design: 'd', sketches: s, baseline: base, current: base, persistent: [], notes: emptyNotes(), explained: new Set(['app.s.n']) })
    expect(done.items.filter(x => x.blocks)).toEqual([])
    expect(done).toMatchObject({ canAccept: true, blockedBy: null })
    expect(contractGate([])).toBeNull()
  })
})
