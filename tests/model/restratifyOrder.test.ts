/**
 * X58（ADR-0089；I 报告议 1，协调者裁定）：撤回换带、拖回原带时，模块按基线里的次序插回原位，不排到带尾；
 * 基线里这条带没有它（真的换到新带、草图新加的模块）照旧排带尾（L56）。
 */
import { describe, expect, it } from 'vitest'
import { applyDesignEdit, changeItems, loadModel, revertOps, seedFromBaseline, type DesignEditContext, type DesignEditOp, type ModelIndex, type RawFile, type SketchSet } from '../../src/model'
import { insertByBase } from '../../src/model/intent/edit/strata'

const SKELETON = `
sketch:
  id: skeleton
  mount: root
  lifetime: persistent
  closed: [fe]
  modules:
    - id: fe
      name: Front
      kind: layer
      children:
        - { id: fe.ui, name: UI, kind: subsystem }
`
const MODULES = `
modules:
  - { id: fe.ui.a, name: A, parent: fe.ui, kind: component }
  - { id: fe.ui.b, name: B, parent: fe.ui, kind: component }
  - { id: fe.ui.c, name: C, parent: fe.ui, kind: component }
  - { id: fe.ui.d, name: D, parent: fe.ui, kind: component }
`
const STRATA = `
strata:
  fe.ui:
    - { id: top, name: 顶, order: 1, asks: 问, admits: 判, members: [fe.ui.a, fe.ui.b, fe.ui.c] }
    - { id: low, name: 底, order: 2, asks: 问, admits: 判, members: [fe.ui.d] }
`
const files: RawFile[] = Object.entries({ 'system.yaml': 'system: { id: sys, name: S }', 'intent/skeleton.yaml': SKELETON, 'modules/all.yaml': MODULES, 'intent/strata.yaml': STRATA }).map(
  ([path, text]) => ({ path, text }),
)
const baseline: ModelIndex = loadModel(files).index
const ctx: DesignEditContext = { design: 'd1', persistent: baseline.model.sketches, baseline }
const seed = (): SketchSet => ({ 'fe.ui': seedFromBaseline('fe.ui', baseline, { id: 'd1' }) })
const apply = (set: SketchSet, ...ops: DesignEditOp[]): SketchSet =>
  ops.reduce((s, op) => {
    const r = applyDesignEdit(s, op, ctx)
    if (!r.ok) throw new Error(r.reason)
    return r.design
  }, set)
const restratify = (id: string, stratum: string): DesignEditOp => ({ op: 'edit', sketch: 'fe.ui', edit: { op: 'setStratum', id, stratum } })
const members = (set: SketchSet, stratum: string) => set['fe.ui'].strata?.['fe.ui']?.find(s => s.id === stratum)?.members

describe('X58 insertByBase：按基线次序插回', () => {
  it('基线里排它前面的最后一个成员之后；没有就放带首', () => {
    expect(insertByBase(['b', 'c'], 'a', ['a', 'b', 'c'])).toEqual(['a', 'b', 'c'])
    expect(insertByBase(['a', 'c'], 'b', ['a', 'b', 'c'])).toEqual(['a', 'b', 'c'])
    expect(insertByBase(['a', 'b'], 'c', ['a', 'b', 'c'])).toEqual(['a', 'b', 'c'])
  })
  it('基线外的成员（草图新加的）留在原处', () => {
    expect(insertByBase(['b', 'n'], 'a', ['a', 'b'])).toEqual(['a', 'b', 'n'])
    expect(insertByBase(['a', 'n'], 'b', ['a', 'b'])).toEqual(['a', 'b', 'n'])
  })
  it('基线这条带没有它 / 没给基线：排带尾', () => {
    expect(insertByBase(['a', 'b'], 'x', ['a', 'b'])).toEqual(['a', 'b', 'x'])
    expect(insertByBase(['a', 'b'], 'x')).toEqual(['a', 'b', 'x'])
  })
})

describe('X58 setStratum 经设计编辑：拖回原带、撤回', () => {
  it('换到新带排带尾', () => {
    const s = apply(seed(), restratify('fe.ui.a', 'low'))
    expect(members(s, 'low')).toEqual(['fe.ui.d', 'fe.ui.a'])
    expect(members(s, 'top')).toEqual(['fe.ui.b', 'fe.ui.c'])
  })
  it('拖回原带：回到基线次序，草图与基线一致、换带项消失', () => {
    const s = apply(seed(), restratify('fe.ui.a', 'low'), restratify('fe.ui.a', 'top'))
    expect(members(s, 'top')).toEqual(['fe.ui.a', 'fe.ui.b', 'fe.ui.c'])
    expect(members(s, 'top')).toEqual(members(seed(), 'top'))
    expect(changeItems(s, baseline, 'd1').filter(i => i.kind === 'restratified')).toEqual([])
  })
  it('撤回换带项：中间的模块回到中间', () => {
    const s = apply(seed(), restratify('fe.ui.b', 'low'))
    const item = changeItems(s, baseline, 'd1').find(i => i.kind === 'restratified')!
    expect(item).toBeTruthy()
    const r = revertOps(item, s, baseline)
    if (!r.ok) throw new Error(r.reason)
    const back = apply(s, ...r.ops)
    expect(members(back, 'top')).toEqual(['fe.ui.a', 'fe.ui.b', 'fe.ui.c'])
  })
})
