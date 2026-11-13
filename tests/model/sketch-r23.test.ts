/**
 * 第二十三轮 B 线（ADR-0066）：X25 分层操作族（根与非根同一套）、X26 改动写到会话里没有的那一张时按 X18 推出再应用。
 * X7d 的精确端点与聚合显示见 sketch-v2.test.ts 与 tests/layout/sketch.test.ts。
 */
import { describe, expect, it } from 'vitest'
import { applyDesignEdit, applyEdit, buildContextPack, buildSketchContext, loadModel, parseBlock, parseDesignOp, seedFromBaseline, validateSketch, type DesignEditContext, type DesignEditOp, type EditContext, type RawFile, type SketchDef, type SketchSet } from '../../src/model'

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
  it('一轮里改两张——会话里只有 fe.ui，core.api 那一张按基线推出后加框；挂载点不存在时拒绝、是层时换算到根（X28）', () => {
    const r = run({ 'fe.ui': ui() }, { op: 'edit', sketch: 'core.api', edit: { op: 'addModule', parent: 'core.api', name: 'Cache', id: 'cache' } })
    expect(r.effects.createdSketches).toEqual(['core.api'])
    expect(r.design['core.api'].modules!.map(m => m.id)).toEqual(['core.api.impl', 'core.api.cache'])
    expect(applyDesignEdit({ 'fe.ui': ui() }, { op: 'edit', sketch: 'core.nope', edit: { op: 'addModule', parent: 'core.nope', name: 'X' } }, ctx)).toMatchObject({ ok: false, code: 'not-found' })
    // X28（第二十三轮补丁 C23）：写到层（core）的换算到根草图——层的子模块画在根草图里
    const layer = run({ 'fe.ui': ui() }, { op: 'edit', sketch: 'core', edit: { op: 'addModule', parent: 'core', name: 'X', id: 'x' } })
    expect(layer.effects.createdSketches).toEqual(['root'])
    expect(JSON.stringify(layer.design.root)).toContain('core.x')
    expect(layer.design.core).toBeUndefined()
    // 设计里新出现的模块（会话里有）也能作挂载点
    const two = run(r.design, { op: 'edit', sketch: 'core.api.cache', edit: { op: 'addModule', parent: 'core.api.cache', name: 'Lru', id: 'lru' } })
    expect(two.effects.createdSketches).toEqual(['core.api.cache'])
  })
})

describe('X27 搬到任意父模块下（换父、换张）', () => {
  it('跨张搬：fe.ui.view → core.api 之下——从原张摘下、写进 core.api 那一张（推出），记 from；关系记精确成员、搬到该在的那一张；同父、搬进自己子树、父不存在拒绝', () => {
    const r = run({ 'fe.ui': ui() }, { op: 'move', sketch: 'fe.ui', id: 'fe.ui.view', parent: 'core.api' })
    expect(r.design['fe.ui'].modules!.map(m => m.id)).toEqual(['fe.ui.list', 'fe.ui.form'])
    expect(r.design['core.api'].modules!.map(m => [m.id, m.from])).toEqual([
      ['core.api.impl', undefined],
      ['core.api.view', ['fe.ui.view']],
    ])
    // view → core.api 成了连祖先的关系（core.api.view → core.api），去掉
    expect(r.effects.removed).toEqual(['rel.view-api'])
    expect(r.design['fe.ui'].strata!['fe.ui'][0].members).toEqual(['fe.ui.list'])
    const renamed = run({ 'fe.ui': ui() }, { op: 'move', sketch: 'fe.ui', id: 'fe.ui.list', parent: 'core.store', newId: 'rows' })
    expect(renamed.design['core.store'].modules!.map(m => [m.id, m.from])).toEqual([['core.store.rows', ['fe.ui.list']]])
    const no = (op: DesignEditOp) => applyDesignEdit({ 'fe.ui': ui() }, op, ctx)
    expect(no({ op: 'move', sketch: 'fe.ui', id: 'fe.ui.view', parent: 'fe.ui' })).toMatchObject({ ok: false, code: 'invalid' })
    expect(no({ op: 'move', sketch: 'fe.ui', id: 'fe.ui.view', parent: 'nope.x' })).toMatchObject({ ok: false, code: 'not-found' })
    expect(parseDesignOp({ op: 'move', sketch: 'fe.ui', id: 'fe.ui.view', parent: 'core.api', newId: 'v' }, { agent: true }).ok).toBe(true)
  })

  it('关系跟着走：一端留下时仍合原张（X9：另一端在范围外，是引用）就留在原张；两端都搬到同一处后成了那一张的内部关系', () => {
    const set = { 'fe.ui': { ...ui(), relations: [{ id: 'r.vl', from: 'fe.ui.view', to: 'fe.ui.list', type: 'queries' as const }] } }
    const one = run(set, { op: 'move', sketch: 'fe.ui', id: 'fe.ui.view', parent: 'core.store' })
    expect(one.design['fe.ui'].relations!.find(x => x.id === 'r.vl')).toMatchObject({ from: 'core.store.view', to: 'fe.ui.list' })
    const two = run(one.design, { op: 'move', sketch: 'fe.ui', id: 'fe.ui.list', parent: 'core.store' })
    expect(two.design['core.store'].relations!.find(x => x.id === 'r.vl')).toMatchObject({ from: 'core.store.view', to: 'core.store.list' })
    expect(two.design['fe.ui'].relations ?? []).toEqual([])
  })
})

describe('DL-60 上下文带会话、DL-61–DL-63 提示词与交给人', () => {
  it('上下文包的其他张带会话里的全文与没保存标记；当前张没保存时标 unsaved', () => {
    const set = run({ 'fe.ui': ui() }, { op: 'edit', sketch: 'core.api', edit: { op: 'addModule', parent: 'core.api', name: 'Cache', id: 'cache' } }).design
    const c = buildSketchContext({ design: 'd1', mount: 'fe.ui', sketches: set, baseline, current: baseline, changes: [], dirty: ['core.api'] })
    expect(c.unsaved).toBeUndefined()
    expect(c.others).toHaveLength(1)
    expect(c.others[0]).toMatchObject({ mount: 'core.api', unsaved: true })
    expect(c.others[0].sketch!.modules!.map(m => m.id)).toContain('core.api.cache')
    expect(buildSketchContext({ design: 'd1', mount: 'fe.ui', sketches: set, baseline, current: baseline, changes: [], dirty: ['fe.ui'] }).unsaved).toBe(true)
  })

  it('「改」的输出约定列出跨张、搬移优先（move / demote / promote）、五个分层操作、以会话为准与交给人块', () => {
    const pack = buildContextPack(baseline, { project: 'p', anchor: { kind: 'none' }, mode: 'edit', text: 'x' })
    const text = pack.output.join('\n')
    for (const k of ['还没打开的张', 'move {sketch, id, parent, newId?}', '不要 remove 再 addModule', 'addStratum', 'updateStratum', 'removeStratum', 'reorderStratum', 'setStratumDeps', 'unsaved', '"kind":"handoff"'])
      expect(text).toContain(k)
    // 「问」不带
    expect(buildContextPack(baseline, { project: 'p', anchor: { kind: 'none' }, mode: 'ask', text: 'x' }).output.join('\n')).not.toContain('handoff')
  })

  it('DL-65（第二十三轮补丁 C25）：交给人只收做不了的设计改动与要拍板的取舍；流程动作（保存、校验、出轮次）与认可后的实现工作（改文档、改代码、规则登记）不列，画图不谈实现', () => {
    const text = buildContextPack(baseline, { project: 'p', anchor: { kind: 'none' }, mode: 'edit', text: 'x' }).output.join('\n')
    for (const k of ['只收两类', '需要人拍板的取舍', '"goal":"改后的目标全文草稿"', '不再列进交给人', '流程动作（保存、校验 / sketch_check、出轮次交评审', '认可之后的实现工作（改文档、改代码、规则登记', '不谈实现步骤'])
      expect(text).toContain(k)
    expect(text).not.toContain('运行 arch own')
  })

  it('交给人块：每条要 text，落点只认 file / module / sheet / command；空串落点、多出的键、没有 text 的条目各自丢掉（DA-12）；一条都不剩才不收', () => {
    expect(parseBlock({ kind: 'handoff', items: [{ text: ' 改 strata ', file: 'intent/strata.yaml', command: '' }] })).toEqual({
      ok: true,
      value: { kind: 'handoff', items: [{ text: '改 strata', file: 'intent/strata.yaml' }] },
    })
    expect(parseBlock({ kind: 'handoff', items: [] })).toMatchObject({ ok: false })
    expect(parseBlock({ kind: 'handoff', items: [{ text: 'x', owner: 'me' }, { file: 'a' }] })).toEqual({ ok: true, value: { kind: 'handoff', items: [{ text: 'x' }] } })
    expect(parseBlock({ kind: 'handoff', items: [{ file: 'a' }] })).toMatchObject({ ok: false })
  })
})
