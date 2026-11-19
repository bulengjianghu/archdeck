/**
 * C8（X56、X59，ADR-0089；裁决 15、22、37、40）：编辑层的记号与换带预览。
 * 夹具同 tests/model/restratify.test.ts：fe.ui 声明三层（顶 view / 中 list / 底 form），view → list、list → form 两条跨带。
 */
import { describe, expect, it } from 'vitest'
import {
  applyDesignEdit,
  changeItems,
  loadModel,
  projectLevel,
  reclassified,
  seedFromBaseline,
  type DesignEditContext,
  type DesignEditOp,
  type ModelIndex,
  type RawFile,
  type SketchSet,
} from '../../src/model'
import { EDIT_BADGE, editMarks, haloOf, NO_EDIT_MARKS, previewRestratum, upwardHint } from '../../src/layout/canvas/editMarks'

const SKELETON = `
sketch:
  id: skeleton
  mount: root
  lifetime: persistent
  closed: [fe, core]
  modules:
    - id: fe
      name: Front
      kind: layer
      children:
        - { id: fe.ui, name: UI, kind: subsystem }
    - id: core
      name: Core
      kind: layer
      children:
        - { id: core.api, name: Api, kind: subsystem }
`
const MODULES = `
modules:
  - { id: fe.ui.view, name: View, parent: fe.ui, kind: component }
  - { id: fe.ui.list, name: List, parent: fe.ui, kind: component }
  - { id: fe.ui.form, name: Form, parent: fe.ui, kind: component }
relations:
  - { id: rel.view-list, from: fe.ui.view, to: fe.ui.list, type: queries }
  - { id: rel.list-form, from: fe.ui.list, to: fe.ui.form, type: queries }
  - { id: rel.view-api, from: fe.ui.view, to: core.api, type: queries }
`
const STRATA = `
strata:
  fe.ui:
    - { id: top, name: 顶, order: 1, asks: 问, admits: 判, mayDependOn: [mid, low], members: [fe.ui.view] }
    - { id: mid, name: 中, order: 2, asks: 问, admits: 判, mayDependOn: [low], members: [fe.ui.list] }
    - { id: low, name: 底, order: 3, asks: 问, admits: 判, members: [fe.ui.form] }
`
const BASE: RawFile[] = Object.entries({
  'system.yaml': 'system: { id: sys, name: S }',
  'intent/skeleton.yaml': SKELETON,
  'modules/all.yaml': MODULES,
  'intent/strata.yaml': STRATA,
}).map(([path, text]) => ({ path, text }))
const baseline: ModelIndex = loadModel(BASE).index
const ctx: DesignEditContext = { design: 'd1', persistent: baseline.model.sketches, baseline }
const seed = (): SketchSet => ({ 'fe.ui': seedFromBaseline('fe.ui', baseline, { id: 'd1' }) })
const run = (set: SketchSet, ...ops: DesignEditOp[]): SketchSet =>
  ops.reduce((s, op) => {
    const r = applyDesignEdit(s, op, ctx)
    if (!r.ok) throw new Error(r.reason)
    return r.design
  }, set)
const edit = (e: Extract<DesignEditOp, { op: 'edit' }>['edit']): DesignEditOp => ({ op: 'edit', sketch: 'fe.ui', edit: e })
const designIndex = (set: SketchSet): ModelIndex =>
  loadModel([...BASE, ...Object.entries(set).map(([mount, def]) => ({ path: `sketches/${mount}.yaml`, text: JSON.stringify({ sketch: def }) }))]).index
const marksOf = (set: SketchSet) => {
  const idx = designIndex(set)
  const items = changeItems(set, baseline, 'd1', 'baseline', idx)
  return { idx, items, view: projectLevel(idx, 'fe.ui'), re: reclassified(baseline, idx, 'fe.ui') }
}

describe('C8 editMarks：改动晕、徽标、总是画出', () => {
  it('没有改动：什么都不标', () => {
    const { view, items, re } = marksOf(seed())
    const m = editMarks(view, items, re)
    expect([m.halo.size, m.badges.size, m.alwaysDrawn, m.relations.size, m.notes.size]).toEqual([0, 0, [], 0, 0])
    expect(NO_EDIT_MARKS.alwaysDrawn).toEqual([])
  })

  it('换带：模块晕「restratified」、徽标「移」；跨带变带内的关系总是画出、晕取换带色（裁决 22，X59）', () => {
    const { view, items, re } = marksOf(run(seed(), edit({ op: 'setStratum', id: 'fe.ui.form', stratum: 'mid' })))
    expect(re).toEqual(['rel.list-form'])
    // 投影里它已是带内直连（进「未画」），编辑层要它画出
    expect(view.undrawn?.flatMap(u => u.relationIds)).toContain('rel.list-form')
    const m = editMarks(view, items, re)
    expect(m.halo.get('fe.ui.form')).toBe('restratified')
    expect(m.badges.get('fe.ui.form')).toBe('移')
    expect(m.alwaysDrawn).toEqual(['rel.list-form'])
    expect(m.relations.get('rel.list-form')).toBe('restratified')
  })

  it('束里有变了归类的关系：束上写「含换带 N」、束带换带晕、关系总画（原型 9 号③）', () => {
    // list 换到底：view → list 仍跨带，落在「顶 → 底」那束上；把它当作变了归类的关系，看注记落到哪条束
    const { view, items } = marksOf(run(seed(), edit({ op: 'setStratum', id: 'fe.ui.list', stratum: 'low' })))
    const m = editMarks(view, items, ['rel.view-list'])
    const bundle = view.edges.find(e => e.relationIds.includes('rel.view-list'))!
    // 整束都是变了归类的：只有晕，不写注记（晕已说明）
    expect(m.notes.has(bundle.id)).toBe(false)
    expect(m.halo.get(bundle.id)).toBe('restratified')
    expect(m.alwaysDrawn).toContain('rel.view-list')
    // 束里还有别的关系：写「含换带 1」
    const mixed = { ...view, edges: view.edges.map(e => (e.id === bundle.id ? { ...e, relationIds: [...e.relationIds, 'rel.other'] } : e)) }
    expect(editMarks(mixed, items, ['rel.view-list']).notes.get(bundle.id)).toBe('含换带 1')
  })

  it('新增模块与新增关系：晕「added」、徽标「新」；关系落到视图边上', () => {
    const s = run(
      seed(),
      edit({ op: 'addModule', parent: 'fe.ui', name: 'Draft', id: 'fe.ui.draft' }),
      edit({ op: 'setStratum', id: 'fe.ui.draft', stratum: 'top' }),
      edit({ op: 'connect', from: 'fe.ui.draft', to: 'fe.ui.form', type: 'queries' }),
    )
    const { view, items, re } = marksOf(s)
    const m = editMarks(view, items, re)
    const node = view.nodes.find(n => n.moduleId === 'fe.ui.draft')!
    expect(m.halo.get(node.id)).toBe('added')
    expect(m.badges.get(node.id)).toBe('新')
    // 新模块的关系并进新增模块那一项（DL-89），关系 ID 在 item.relations 里
    const rel = items.flatMap(i => i.relations).find(r => r !== 'rel.view-list' && r !== 'rel.list-form')!
    expect(rel).toBeTruthy()
    const e = view.edges.find(x => x.relationIds.includes(rel))!
    expect(m.halo.get(e.id)).toBe('added')
    expect(m.alwaysDrawn).toContain(rel)
  })

  it('修改：晕「changed」、徽标「改」；删除不上画布；同一节点几项时 新 > 移 > 改', () => {
    expect(haloOf('removed')).toBeNull()
    expect(['merged', 'split', 'renamed', 'moved', 'changed'].map(k => haloOf(k as never))).toEqual(Array(5).fill('changed'))
    expect(EDIT_BADGE).toEqual({ added: '新', changed: '改', restratified: '移' })
    const s = run(
      seed(),
      edit({ op: 'updateModule', id: 'fe.ui.form', patch: { responsibility: '改过的职责' } }),
      edit({ op: 'setStratum', id: 'fe.ui.form', stratum: 'mid' }),
    )
    const { view, items, re } = marksOf(s)
    expect(items.map(i => i.kind).sort()).toEqual(['changed', 'restratified'])
    expect(editMarks(view, items, re).badges.get('fe.ui.form')).toBe('移')
  })

  it('不在本层的关系不进 alwaysDrawn', () => {
    const { view, items } = marksOf(seed())
    expect(editMarks(view, items, ['rel.not-here']).alwaysDrawn).toEqual([])
  })
})

describe('1-3 previewRestratum：松手后向上的关系变化（裁决 40 的判法）', () => {
  it('form 换到顶：list（中）→ form（顶）变成向上，多 1 条', () => {
    expect(previewRestratum(baseline, 'fe.ui', 'fe.ui.form', 'top')).toMatchObject({ upwardDelta: 1, before: 0, after: 1 })
  })
  it('换回会少：从多一条的状态换回原带，少 1 条；不改传入的索引', () => {
    const idx = designIndex(run(seed(), edit({ op: 'setStratum', id: 'fe.ui.form', stratum: 'top' })))
    expect(previewRestratum(idx, 'fe.ui', 'fe.ui.form', 'low').upwardDelta).toBe(-1)
    expect(idx.strata.get('fe.ui')!.find(s => s.id === 'top')!.members).toContain('fe.ui.form')
  })
  it('不变 / 不能换：0', () => {
    expect(previewRestratum(baseline, 'fe.ui', 'fe.ui.form', 'mid').upwardDelta).toBe(0)
    expect(previewRestratum(baseline, 'fe.ui', 'fe.ui.form', 'nope').upwardDelta).toBe(0)
    expect(previewRestratum(baseline, 'core', 'core.api', 'top').upwardDelta).toBe(0)
  })
  it('提示文字用「向上」', () => {
    expect(upwardHint(-1)).toBe('松手后向上的关系少 1 条')
    expect(upwardHint(2)).toBe('松手后向上的关系多 2 条')
    expect(upwardHint(0)).toBeNull()
  })
})
