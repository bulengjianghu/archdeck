/**
 * 第二十六轮线 I（ADR-0088）：换带改动项（X51）、派生归类比较（X52）、分层其余改动仍按父合成（DL-86 修订）、
 * 来源记最后修改人与本回合（DL-98、DL-99）、落点与任务单 / 影响面 / 撤回 / 归档晋升（ADR-0072–0074）在有换带项的设计上走得通。
 */
import { describe, expect, it } from 'vitest'
import {
  applyDesignEdit,
  changeItems,
  checkSketches,
  designEntities,
  EMPTY_CHANGE_TABLE,
  estimateImpact,
  handOff,
  incomingByRelations,
  layoutForSave,
  load,
  loadModel,
  numbered,
  parseChangeTable,
  pendingRefs,
  promotionPatch,
  reclassified,
  reconcileChanges,
  revertOps,
  seedFromBaseline,
  sketchText,
  taskLanding,
  taskList,
  type ChangeItem,
  type DesignEditContext,
  type DesignEditOp,
  type ModelIndex,
  type RawFile,
  type SketchSet,
} from '../../src/model'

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
const STRATA = (top: string[], mid: string[], low: string[]) => `
strata:
  fe.ui:
    - { id: top, name: 顶, order: 1, asks: 问, admits: 判, mayDependOn: [mid, low], members: [${top.join(', ')}] }
    - { id: mid, name: 中, order: 2, asks: 问, admits: 判, mayDependOn: [low], members: [${mid.join(', ')}] }
    - { id: low, name: 底, order: 3, asks: 问, admits: 判, members: [${low.join(', ')}] }
`
const indexOf = (strata: string): ModelIndex => {
  const files: RawFile[] = Object.entries({ 'system.yaml': 'system: { id: sys, name: S }', 'intent/skeleton.yaml': SKELETON, 'modules/all.yaml': MODULES, 'intent/strata.yaml': strata }).map(
    ([path, text]) => ({ path, text }),
  )
  return loadModel(files).index
}
const baseline = indexOf(STRATA(['fe.ui.view'], ['fe.ui.list'], ['fe.ui.form']))
const ctx: DesignEditContext & { baseline: ModelIndex } = { design: 'd1', persistent: baseline.model.sketches, baseline }
const seed = (): SketchSet => ({ 'fe.ui': seedFromBaseline('fe.ui', baseline, { id: 'd1' }) })
const run = (set: SketchSet, ...ops: DesignEditOp[]): SketchSet =>
  ops.reduce<SketchSet>((s, op) => {
    const r = applyDesignEdit(s, op, ctx)
    if (!r.ok) throw new Error(r.reason)
    return r.design
  }, set)
const move = (id: string, stratum: string): DesignEditOp => ({ op: 'edit', sketch: 'fe.ui', edit: { op: 'setStratum', id, stratum } })
const designIndex = (set: SketchSet): ModelIndex => {
  const files: RawFile[] = Object.entries({
    'system.yaml': 'system: { id: sys, name: S }',
    'intent/skeleton.yaml': SKELETON,
    'modules/all.yaml': MODULES,
    'intent/strata.yaml': STRATA(['fe.ui.view'], ['fe.ui.list'], ['fe.ui.form']),
  }).map(([path, text]) => ({ path, text }))
  const sketches = Object.entries(set).map(([mount, def]) => ({ path: `sketches/${mount}.yaml`, text: JSON.stringify({ sketch: def }) }))
  return loadModel([...files, ...sketches]).index
}
const items = (set: SketchSet) => changeItems(set, baseline, 'd1', 'baseline', designIndex(set))

describe('X51 换带改动项（C6）', () => {
  it('seed 的分层与基线相同：没有改动项', () => {
    expect(items(seed())).toEqual([])
  })

  it('拖一次 = 一条模块粒度的项：键 stratum:<模块>、种类 restratified、方面 { parent, from, to }、文案「换带 · 模块名：原带 → 新带」；不再并进父模块的分层项', () => {
    const list = items(run(seed(), move('fe.ui.view', 'mid')))
    expect(list.map(i => i.key)).toEqual(['stratum:fe.ui.view'])
    expect(list[0]).toMatchObject({
      kind: 'restratified',
      entity: 'module',
      id: 'fe.ui.view',
      modules: ['fe.ui.view'],
      relations: [],
      summary: '换带 · View：顶 → 中',
      facet: { parent: 'fe.ui', from: 'top', to: 'mid' },
    })
  })

  it('同一模块再拖一次是改这一项（键不变，from 保留最初的、to 更新）；拖回原带这项消失', () => {
    const once = run(seed(), move('fe.ui.view', 'mid'))
    const twice = run(once, move('fe.ui.view', 'low'))
    expect(items(twice).map(i => [i.key, i.facet])).toEqual([['stratum:fe.ui.view', { parent: 'fe.ui', from: 'top', to: 'low' }]])
    expect(items(run(twice, move('fe.ui.view', 'top')))).toEqual([])
  })

  it('两个模块各换一次 = 两项；撤回只把这一个模块放回原带，另一项不动', () => {
    const set = run(seed(), move('fe.ui.view', 'mid'), move('fe.ui.form', 'top'))
    const list = items(set)
    expect(list.map(i => i.key).sort()).toEqual(['stratum:fe.ui.form', 'stratum:fe.ui.view'])
    const view = list.find(i => i.id === 'fe.ui.view')!
    const r = revertOps(view, set, baseline)
    expect(r).toEqual({ ok: true, ops: [{ op: 'edit', sketch: 'fe.ui', edit: { op: 'setStratum', id: 'fe.ui.view', stratum: 'top' } }] })
    const after = run(set, ...(r.ok ? r.ops : []))
    expect(items(after).map(i => i.key)).toEqual(['stratum:fe.ui.form'])
  })

  it('DL-86（修订）：分层的其他改动（层名、增删层、可依赖）仍按父模块合成一项，成员换带不进那一项', () => {
    const set = run(seed(), move('fe.ui.view', 'mid'), { op: 'edit', sketch: 'fe.ui', edit: { op: 'updateStratum', parent: 'fe.ui', id: 'low', patch: { name: '基础' } } })
    const list = items(set)
    expect(list.map(i => i.key).sort()).toEqual(['changed:strata:fe.ui', 'stratum:fe.ui.view'])
    expect(list.find(i => i.key === 'changed:strata:fe.ui')!.summary).toBe('修改 UI 的分层')
    // 只有成员换带时没有父模块那一项
    expect(items(run(seed(), move('fe.ui.list', 'top'))).map(i => i.key)).toEqual(['stratum:fe.ui.list'])
  })

  it('X51：根层不出换带项（根层的带就是层模块，setStratum 拒绝）', () => {
    const root: SketchSet = { root: seedFromBaseline('root', baseline, { id: 'd1' }) }
    const r = applyDesignEdit(root, { op: 'edit', sketch: 'root', edit: { op: 'setStratum', id: 'fe', stratum: 'core' } }, ctx)
    expect(r.ok).toBe(false)
  })
})

describe('X52 派生归类比较 reclassified（裁决 22）', () => {
  it('跨带 → 带内：View 换到中带后 View → List 由跨带变带内；关系本身没改、不成项，只挂在换带项下', () => {
    const set = run(seed(), move('fe.ui.view', 'mid'))
    expect(reclassified(baseline, designIndex(set), 'fe.ui')).toEqual(['rel.view-list'])
    expect(items(set)[0].reclassified).toEqual(['rel.view-list'])
  })

  it('带内 → 跨带同样算；没有变归类的、框外的、父没有分层的不算', () => {
    const together = indexOf(STRATA(['fe.ui.view', 'fe.ui.list'], [], ['fe.ui.form']))
    const set = { 'fe.ui': seedFromBaseline('fe.ui', together, { id: 'd1' }) }
    const moved = run(set, { op: 'edit', sketch: 'fe.ui', edit: { op: 'setStratum', id: 'fe.ui.list', stratum: 'low' } })
    const files = (s: SketchSet): ModelIndex =>
      loadModel([
        ...Object.entries({ 'system.yaml': 'system: { id: sys, name: S }', 'intent/skeleton.yaml': SKELETON, 'modules/all.yaml': MODULES }).map(([path, text]) => ({ path, text })),
        ...Object.entries(s).map(([mount, def]) => ({ path: `sketches/${mount}.yaml`, text: JSON.stringify({ sketch: def }) })),
      ]).index
    // View → List 由带内变跨带；List → Form 由跨带变带内
    expect(reclassified(together, files(moved), 'fe.ui')).toEqual(['rel.list-form', 'rel.view-list'])
    expect(reclassified(baseline, baseline, 'fe.ui')).toEqual([])
    expect(reclassified(baseline, designIndex(run(seed(), move('fe.ui.view', 'mid'))), 'fe')).toEqual([])
  })
})

describe('DL-98、DL-99 来源与本回合（编号表）', () => {
  const at = (n: number) => `2026-11-19T00:00:0${n}Z`
  it('换带项来源记最后一次改它的人；其他项仍记首次', () => {
    const a = items(run(seed(), move('fe.ui.view', 'mid')))
    const t1 = reconcileChanges(EMPTY_CHANGE_TABLE, a, { round: 0, by: 'human' }, at(1))
    const b = items(run(seed(), move('fe.ui.view', 'low')))
    const t2 = reconcileChanges(t1, b, { round: 1, by: 'ai' }, at(2))
    expect(numbered(t2, b).map(x => [x.n, x.by, x.round, x.summary])).toEqual([[1, 'ai', 1, '换带 · View：顶 → 底']])
    // 其他种类：措辞变了也不改来源
    const add = (name: string): ChangeItem => ({ key: 'added:module:x', kind: 'added', entity: 'module', id: 'x', mount: 'fe.ui', summary: name, modules: ['x'], relations: [], removed: [], parts: [] })
    const u1 = reconcileChanges(EMPTY_CHANGE_TABLE, [add('新增 X')], { round: 1, by: 'ai' }, at(1))
    const u2 = reconcileChanges(u1, [add('新增 X2')], { round: 1, by: 'human' }, at(2))
    expect(u2.items[0]).toMatchObject({ by: 'ai', summary: '新增 X2', pending: true })
  })

  it('本回合 = 上次发给 AI 之后人的改动（含撤回）；发出后清掉、记交出时间；AI 做的不算本回合', () => {
    const one = items(run(seed(), move('fe.ui.view', 'mid')))
    const t1 = reconcileChanges(EMPTY_CHANGE_TABLE, one, { round: 0, by: 'human' }, at(1))
    expect(pendingRefs(t1)).toEqual([{ n: 1, key: 'stratum:fe.ui.view', kind: 'restratified', summary: '换带 · View：顶 → 中' }])
    const h = handOff(t1, at(2))
    expect(h.refs.map(r => r.n)).toEqual([1])
    expect(pendingRefs(h.table)).toEqual([])
    expect(h.table.items[0]).toMatchObject({ sent: true, handedAt: at(2) })
    expect(handOff(h.table, at(3)).table).toBe(h.table)
    // 人撤回 AI 已知道的改动 → 本回合（撤回也告诉 AI）
    const t3 = reconcileChanges(h.table, [], { round: 0, by: 'human' }, at(3))
    expect(pendingRefs(t3)).toEqual([{ n: 1, key: 'stratum:fe.ui.view', kind: 'restratified', summary: '换带 · View：顶 → 中', withdrawn: true }])
    // 做了又撤、AI 从没见过 → 不算
    const t4 = reconcileChanges(reconcileChanges(EMPTY_CHANGE_TABLE, one, { round: 0, by: 'human' }, at(1)), [], { round: 0, by: 'human' }, at(2))
    expect(pendingRefs(t4)).toEqual([])
    // AI 的一轮：不算本回合
    const t5 = reconcileChanges(EMPTY_CHANGE_TABLE, one, { round: 1, by: 'ai' }, at(1))
    expect(pendingRefs(t5)).toEqual([])
  })

  it('编号表读回保留本回合与交出记号（changes.json 往返）', () => {
    const t = reconcileChanges(EMPTY_CHANGE_TABLE, items(run(seed(), move('fe.ui.view', 'mid'))), { round: 0, by: 'human' }, 'x')
    expect(parseChangeTable(JSON.parse(JSON.stringify(t)))).toEqual(t)
    const h = handOff(t, 'y').table
    expect(parseChangeTable(JSON.parse(JSON.stringify(h)))).toEqual(h)
  })
})

describe('落点、任务单、影响面、归档（ADR-0072–0074 不倒退）', () => {
  const set = run(seed(), move('fe.ui.view', 'mid'))
  const item = () => items(set)[0]
  const tasks = (current: ModelIndex) =>
    taskList({
      design: 'd1',
      status: 'accepted',
      approval: { at: '2026-11-19', sketches: {} },
      sketches: set,
      baseline,
      current,
      table: reconcileChanges(EMPTY_CHANGE_TABLE, items(set), { round: 0, by: 'human' }, 'x'),
      checks: checkSketches(current, designEntities(set, 'd1'), new Map(), new Map([['d1', baseline]])).filter(c => c.design === 'd1'),
    })

  it('落人拥有的分层文件，不要求代码证据', () => {
    const land = taskLanding(item(), { sketches: set, current: baseline, facts: { relations: new Map() } })
    expect(land).toMatchObject({ landing: 'owner', evidence: [], manual: [] })
    expect(land.owner).toEqual([{ file: 'intent/strata.yaml', what: '「View」换到「中」带（原「顶」）' }])
  })

  it('任务单：认可时待做（当前版本还在原带），对上号、无对不上号的偏差；归档写入后（当前版本在新带）✓', () => {
    const before = tasks(baseline)
    expect(before.rows.map(r => [r.key, r.state, r.landing])).toEqual([['stratum:fe.ui.view', 'todo', 'owner']])
    expect(before.rows[0].remaining.map(x => x.key)).toEqual(['stratum:fe.ui.view'])
    expect(before.unmatched).toEqual([])
    const after = tasks(indexOf(STRATA([], ['fe.ui.view', 'fe.ui.list'], ['fe.ui.form'])))
    expect(after.rows.map(r => r.state)).toEqual(['done'])
    expect(after.unmatched).toEqual([])
  })

  it('影响面沿用张级意图：父模块一处 intent，不牵动依赖者', () => {
    const est = estimateImpact([item()], set, baseline, baseline, incomingByRelations(baseline), { sheets: false })
    expect(est.direct).toEqual([{ module: 'fe.ui', group: 'intent', via: ['stratum:fe.ui.view'], fresh: false }])
    expect(est.dependents).toEqual([])
  })

  it('归档晋升（X48）：这一节分层与基线、当前版本都不同 → 写进持久草图，成员按草图', () => {
    const p = promotionPatch(set['fe.ui'], null, 'fe.ui', { versions: [baseline] })
    expect(p.strataWritten).toEqual(['fe.ui'])
    const strata = p.set.find(x => x.path.join('.') === 'sketch.strata')!.value as Record<string, { id: string; members?: string[] }[]>
    expect(strata['fe.ui'].find(l => l.id === 'mid')!.members).toEqual(['fe.ui.list', 'fe.ui.view'])
  })
})

describe('ADR-0088（1-2）草图 layout：读忽略、写不出', () => {
  it('带 layout: 的旧草图夹具照常读（不报错、不标 needsLayout），只读不改；保存前整节去掉', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const file = path.join(import.meta.dirname, '../fixtures/c23/state.desk.yaml')
    const text = fs.readFileSync(file, 'utf8')
    expect(text).toMatch(/^ {2}layout:/m)
    const { model, issues } = load([{ path: 'designs/sketch-editor2/sketches/state.desk.yaml', text }])
    expect(issues.filter(i => i.severity === 'error')).toEqual([])
    const s = model.sketches[0]
    expect(s).not.toHaveProperty('needsLayout')
    expect(s.def.layout).toBeDefined()
    const saved = layoutForSave(s.def)
    expect(saved.sketch).not.toHaveProperty('layout')
    expect(sketchText(saved.sketch)).not.toMatch(/layout:/)
    expect(fs.readFileSync(file, 'utf8')).toBe(text)
  })
})
