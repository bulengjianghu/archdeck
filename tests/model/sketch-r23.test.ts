/**
 * 第二十三轮 B 线（ADR-0066）：X25 分层操作族（根与非根同一套）、X26 改动写到会话里没有的那一张时按 X18 推出再应用。
 * X7d 的精确端点与聚合显示见 sketch-v2.test.ts 与 tests/layout/sketch.test.ts。
 */
import { describe, expect, it } from 'vitest'
import { applyDesignEdit, applyEdit, loadModel, parseDesignOp, seedFromBaseline, validateSketch, type DesignEditContext, type DesignEditOp, type EditContext, type RawFile, type SketchDef, type SketchSet } from '../../src/model'

const SKELETON = `
sketch:
  id: skeleton
  mount: root
  lifetime: persistent
  modules:
    - { id: fe, name: Front, children: [{ id: fe.ui, name: UI }] }
    - { id: core, name: Core, children: [{ id: core.api, name: Api }, { id: core.store, name: Store }] }
  strata:
    root:
      - { id: fe, name: Front, order: 1, mayDependOn: [core], members: [fe] }
      - { id: core, name: Core, order: 2, members: [core] }
`
const MODULES = `
modules:
  - { id: fe.ui.view, name: View, parent: fe.ui }
  - { id: fe.ui.list, name: List, parent: fe.ui }
  - { id: fe.ui.form, name: Form, parent: fe.ui }
  - { id: core.api.impl, name: Impl, parent: core.api }
relations:
  - { id: rel.view-api, from: fe.ui.view, to: core.api, type: queries }
`
const files: RawFile[] = Object.entries({ 'system.yaml': 'system: { id: sys, name: S }', 'intent/skeleton.yaml': SKELETON, 'modules/all.yaml': MODULES }).map(([path, text]) => ({ path, text }))
const baseline = loadModel(files).index
const persistent = baseline.model.sketches
const ctx: DesignEditContext = { design: 'd1', persistent, baseline }
const ectx: EditContext = { persistent, designSketch: true, known: id => baseline.modules.has(id) }
const run = (set: SketchSet, op: DesignEditOp) => {
  const r = applyDesignEdit(set, op, ctx)
  if (!r.ok) throw new Error(r.reason)
  return r
}
const ui = (): SketchDef => ({
  ...seedFromBaseline('fe.ui', baseline, { id: 'd1' }),
  strata: {
    'fe.ui': [
      { id: 'show', name: '展示', order: 1, mayDependOn: ['input'], members: ['fe.ui.view', 'fe.ui.list'] },
      { id: 'input', name: '输入', order: 2, mayDependOn: [], members: ['fe.ui.form'] },
    ],
  },
})
const edit = (def: SketchDef, op: Parameters<typeof applyEdit>[1]) => {
  const r = applyEdit(def, op, ectx)
  if (!r.ok) throw new Error(r.reason)
  return r.sketch
}

describe('X25 分层操作族：非根', () => {
  it('加层：按位置插入、层序重排为 1…N，可同时给成员（从原层移出）、问题与判定问；ID 冲突、父模块不在本张时拒绝', () => {
    const s = edit(ui(), { op: 'addStratum', parent: 'fe.ui', name: '外壳', id: 'shell', at: 0, asks: '谁承载页面', admits: '它是不是页面容器？', members: ['fe.ui.view'] })
    expect(s.strata!['fe.ui'].map(x => [x.id, x.order, x.members])).toEqual([
      ['shell', 1, ['fe.ui.view']],
      ['show', 2, ['fe.ui.list']],
      ['input', 3, ['fe.ui.form']],
    ])
    expect(s.strata!['fe.ui'][0]).toMatchObject({ asks: '谁承载页面', admits: '它是不是页面容器？', mayDependOn: [] })
    expect(applyEdit(ui(), { op: 'addStratum', parent: 'fe.ui', name: 'x', id: 'show' }, ectx)).toMatchObject({ ok: false, code: 'id-taken' })
    expect(applyEdit(ui(), { op: 'addStratum', parent: 'core.api', name: 'x' }, ectx)).toMatchObject({ ok: false, code: 'not-found' })
    // 中文名没有 ID 时生成不冲突的 s<N>
    const auto = edit(edit(ui(), { op: 'addStratum', parent: 'fe.ui', name: '甲' }), { op: 'addStratum', parent: 'fe.ui', name: '乙' })
    expect(auto.strata!['fe.ui'].map(x => x.id)).toEqual(['show', 'input', 's3', 's4'])
  })

  it('改层：名称、判定问、原则；空串去掉；改层 ID 时其他层的 mayDependOn 与成员的 stratum 跟着改', () => {
    const base = ui()
    base.modules!.find(m => m.id === 'fe.ui.form')!.stratum = 'input'
    base.strata!['fe.ui'][1].members = []
    const s = edit(base, { op: 'updateStratum', parent: 'fe.ui', id: 'input', patch: { name: '会话', admits: '它持有会话吗？', abstraction: '原则', newId: 'session' } })
    expect(s.strata!['fe.ui'][1]).toMatchObject({ id: 'session', name: '会话', admits: '它持有会话吗？', abstraction: '原则' })
    expect(s.strata!['fe.ui'][0].mayDependOn).toEqual(['session'])
    expect(s.modules!.find(m => m.id === 'fe.ui.form')!.stratum).toBe('session')
    expect(edit(s, { op: 'updateStratum', parent: 'fe.ui', id: 'session', patch: { abstraction: '' } }).strata!['fe.ui'][1].abstraction).toBeUndefined()
    expect(applyEdit(s, { op: 'updateStratum', parent: 'fe.ui', id: 'nope', patch: { name: 'x' } }, ectx)).toMatchObject({ ok: false, code: 'not-found' })
  })

  it('删层：成员并进 moveTo 或成为没归层的（ST-6 提示）；其他层的 mayDependOn 去掉它；排序与可依赖', () => {
    const moved = edit(ui(), { op: 'removeStratum', parent: 'fe.ui', id: 'input', moveTo: 'show' })
    expect(moved.strata!['fe.ui']).toEqual([{ id: 'show', name: '展示', order: 1, mayDependOn: [], members: ['fe.ui.view', 'fe.ui.list', 'fe.ui.form'] }])
    const loose = edit(ui(), { op: 'removeStratum', parent: 'fe.ui', id: 'input' })
    const v = validateSketch(loose, { persistent, file: 'designs/d1/sketches/fe.ui.yaml', index: baseline })
    expect(v.warnings.filter(w => w.code === 'sketch.stratum').map(w => w.target.module)).toEqual(['fe.ui.form'])
    const sorted = edit(ui(), { op: 'reorderStratum', parent: 'fe.ui', id: 'input', to: 0 })
    expect(sorted.strata!['fe.ui'].map(x => [x.id, x.order])).toEqual([
      ['input', 1],
      ['show', 2],
    ])
    expect(edit(ui(), { op: 'setStratumDeps', parent: 'fe.ui', id: 'input', mayDependOn: ['show'] }).strata!['fe.ui'][1].mayDependOn).toEqual(['show'])
    expect(applyEdit(ui(), { op: 'setStratumDeps', parent: 'fe.ui', id: 'input', mayDependOn: ['input'] }, ectx)).toMatchObject({ ok: false, code: 'invalid' })
    expect(applyEdit(ui(), { op: 'setStratumDeps', parent: 'fe.ui', id: 'input', mayDependOn: ['zzz'] }, ectx)).toMatchObject({ ok: false, code: 'not-found' })
  })

  it('父模块在本张还没声明分层时加层即声明（其余子模块没归层，ST-6 提示）', () => {
    const s = edit(seedFromBaseline('fe.ui', baseline, { id: 'd1' }), { op: 'addStratum', parent: 'fe.ui', name: 'A', id: 'a', members: ['fe.ui.view'] })
    expect(s.strata!['fe.ui']).toEqual([{ id: 'a', name: 'A', order: 1, mayDependOn: [], members: ['fe.ui.view'] }])
  })
})

describe('X25 分层操作族：根同一套', () => {
  it('根的加层连成员模块一起建；改名同时改成员模块名；排序同 reorderLayer；可依赖按层 ID；删层同删除模块；非根草图里改根的层拒绝', () => {
    const root = seedFromBaseline('root', baseline, { id: 'd1' })
    const added = run({ root }, { op: 'edit', sketch: 'root', edit: { op: 'addStratum', parent: 'root', name: 'Share', id: 'share', at: 1, admits: '是不是共用件？' } })
    const s = added.design.root
    expect(s.modules!.map(m => m.id)).toEqual(['fe', 'core', 'share'])
    expect(s.strata!.root.map(x => [x.id, x.order])).toEqual([
      ['fe', 1],
      ['share', 2],
      ['core', 3],
    ])
    expect(s.strata!.root[1]).toMatchObject({ admits: '是不是共用件？', members: ['share'] })
    const renamed = run(added.design, { op: 'edit', sketch: 'root', edit: { op: 'updateStratum', parent: 'root', id: 'share', patch: { name: '共用' } } }).design.root
    expect([renamed.strata!.root[1].name, renamed.modules!.find(m => m.id === 'share')!.name]).toEqual(['共用', '共用'])
    const sorted = run(added.design, { op: 'edit', sketch: 'root', edit: { op: 'reorderStratum', parent: 'root', id: 'share', to: 0 } }).design.root
    expect(sorted.strata!.root.map(x => x.id)).toEqual(['share', 'fe', 'core'])
    const deps = run(added.design, { op: 'edit', sketch: 'root', edit: { op: 'setStratumDeps', parent: 'root', id: 'share', mayDependOn: ['core'] } }).design.root
    expect(deps.strata!.root[1].mayDependOn).toEqual(['core'])
    const gone = run(added.design, { op: 'edit', sketch: 'root', edit: { op: 'removeStratum', parent: 'root', id: 'share' } }).design.root
    expect([gone.modules!.map(m => m.id), gone.strata!.root.map(x => x.id)]).toEqual([
      ['fe', 'core'],
      ['fe', 'core'],
    ])
    expect(applyEdit(ui(), { op: 'addStratum', parent: 'root', name: 'x' }, ectx)).toMatchObject({ ok: false, code: 'root-only' })
  })

  it('AI 可出：形状校验收全部五个操作，多出的键拒绝', () => {
    const ok = (edit: Record<string, unknown>) => parseDesignOp({ op: 'edit', sketch: 'fe.ui', edit }, { agent: true }).ok
    expect(ok({ op: 'addStratum', parent: 'fe.ui', name: 'A', members: ['fe.ui.view'] })).toBe(true)
    expect(ok({ op: 'updateStratum', parent: 'fe.ui', id: 'a', patch: { name: 'B', admits: '?' } })).toBe(true)
    expect(ok({ op: 'updateStratum', parent: 'fe.ui', id: 'a', patch: { members: [] } })).toBe(false)
    expect(ok({ op: 'removeStratum', parent: 'fe.ui', id: 'a', moveTo: 'b' })).toBe(true)
    expect(ok({ op: 'reorderStratum', parent: 'fe.ui', id: 'a', to: 0 })).toBe(true)
    expect(ok({ op: 'setStratumDeps', parent: 'fe.ui', id: 'a', mayDependOn: [] })).toBe(true)
  })
})

describe('X26 跨张：写到会话里没有的那一张时按 X18 推出再应用', () => {
  it('一轮里改两张——会话里只有 fe.ui，core.api 那一张按基线推出后加框；挂载点不存在或是层时拒绝', () => {
    const r = run({ 'fe.ui': ui() }, { op: 'edit', sketch: 'core.api', edit: { op: 'addModule', parent: 'core.api', name: 'Cache', id: 'cache' } })
    expect(r.effects.createdSketches).toEqual(['core.api'])
    expect(r.design['core.api'].modules!.map(m => m.id)).toEqual(['core.api.impl', 'core.api.cache'])
    expect(applyDesignEdit({ 'fe.ui': ui() }, { op: 'edit', sketch: 'core.nope', edit: { op: 'addModule', parent: 'core.nope', name: 'X' } }, ctx)).toMatchObject({ ok: false, code: 'not-found' })
    expect(applyDesignEdit({ 'fe.ui': ui() }, { op: 'edit', sketch: 'core', edit: { op: 'addModule', parent: 'core', name: 'X' } }, ctx)).toMatchObject({ ok: false, code: 'invalid' })
    // 设计里新出现的模块（会话里有）也能作挂载点
    const two = run(r.design, { op: 'edit', sketch: 'core.api.cache', edit: { op: 'addModule', parent: 'core.api.cache', name: 'Lru', id: 'lru' } })
    expect(two.effects.createdSketches).toEqual(['core.api.cache'])
  })
})
