/**
 * 任务单（DL-36、DL-37，TK-2–TK-4）：核验偏差 ↔ 改动项号的映射（六类各一例 + 改 ID）、不核验的项、对不上号的偏差、任务单头、Markdown。
 * 每一类：当前版本 = 基线时「待做」带原号；按草图实现后的当前版本「✓」。
 */
import { describe, expect, it } from 'vitest'
import {
  archiveGates,
  designUnproven,
  approvalDrift,
  applyDesignEdit,
  changeItems,
  checkSketches,
  designEntities,
  EMPTY_CHANGE_TABLE,
  loadModel,
  reconcileChanges,
  seedFromBaseline,
  taskList,
  taskMarkdown,
  type DesignEditContext,
  type DesignEditOp,
  type ModelIndex,
  type RawFile,
  type SketchSet,
  type TaskInput,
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
        - { id: core.store, name: Store, kind: subsystem }
`
const MODULES = `
modules:
  - { id: fe.ui.view, name: View, parent: fe.ui, kind: component }
  - { id: fe.ui.list, name: List, parent: fe.ui, kind: component }
  - { id: fe.ui.form, name: Form, parent: fe.ui, kind: component }
relations:
  - { id: rel.view-api, from: fe.ui.view, to: core.api, type: queries }
  - { id: rel.list-api, from: fe.ui.list, to: core.api, type: queries }
  - { id: rel.view-list, from: fe.ui.view, to: fe.ui.list, type: queries }
  - { id: rel.form-store, from: fe.ui.form, to: core.store, type: commands }
`
const version = (modules: string): ModelIndex =>
  loadModel(
    Object.entries({ 'system.yaml': 'system: { id: sys, name: S }', 'intent/skeleton.yaml': SKELETON, 'modules/all.yaml': modules }).map(
      ([path, text]): RawFile => ({ path, text }),
    ),
  ).index
const baseline = version(MODULES)
const ctx: DesignEditContext & { baseline: ModelIndex } = { design: 'd1', persistent: baseline.model.sketches, baseline }
const seed = (): SketchSet => ({ 'fe.ui': seedFromBaseline('fe.ui', baseline, { id: 'd1' }) })
const run = (...ops: DesignEditOp[]): SketchSet =>
  ops.reduce<SketchSet>((s, op) => {
    const r = applyDesignEdit(s, op, ctx)
    if (!r.ok) throw new Error(r.reason)
    return r.design
  }, seed())

/** 编号表：按改动项给号（模拟页面每步对一次表） */
const tableOf = (set: SketchSet) => reconcileChanges(EMPTY_CHANGE_TABLE, changeItems(set, baseline, 'd1'), { round: 1, by: 'ai' }, 't')
const input = (set: SketchSet, current: ModelIndex, over: Partial<TaskInput> = {}): TaskInput => ({
  design: 'd1',
  name: 'D1',
  status: 'accepted',
  approval: { at: '2026-11-05', sketches: {} },
  sketches: set,
  baseline,
  table: tableOf(set),
  checks: checkSketches(current, designEntities(set, 'd1'), new Map(), new Map([['d1', baseline]])).filter(c => c.design === 'd1'),
  ...over,
})


const facts = (status: 'confirmed' | 'unconfirmed') => ({ relations: new Map([['rel.form-list', status] as const]) })
// 设计：Form → List 新增一条 queries（要改代码）
const connected = () => run({ op: 'edit', sketch: 'fe.ui', edit: { op: 'connect', from: 'fe.ui.form', to: 'fe.ui.list', type: 'queries', id: 'rel.form-list' } })
// 「只改描述不改代码」：描述里补上了这条关系，代码没变
const describedOnly = version(MODULES + '  - { id: rel.form-list, from: fe.ui.form, to: fe.ui.list, type: queries }\n')

describe('DL-85 落点：code 组的代码证据（必要条件）', () => {
  it('只改描述不改代码：核验已对上，但代码事实里未证实 → 仍是待做，归档第二关不过', () => {
    const set = connected()
    const t = taskList(input(set, describedOnly, { current: describedOnly, facts: facts('unconfirmed') }))
    const row = t.rows.find(r => r.kind === 'added' && r.entity === 'relation')!
    expect(row).toMatchObject({ landing: 'code', state: 'todo' })
    expect(row.evidence).toEqual([expect.objectContaining({ relation: 'rel.form-list', status: 'unconfirmed' })])
    expect(row.remaining.map(r => r.code)).toContain('fact.unconfirmed')
    expect(row.manual.join()).toContain('人看')
    const unproven = designUnproven(designEntities(set, 'd1'), describedOnly, baseline, 'd1', facts('unconfirmed'))
    expect(unproven).toEqual(['Form → List'])
    const g = archiveGates({ checks: [], gateErrors: [], unproven, drift: approvalDrift({ at: 't', sketches: {} }, {}) })
    expect(g.gates[1]).toMatchObject({ ok: false, detail: expect.stringContaining('未证实') })
  })
  it('代码事实里已证实 → ✓，第二关不拦；代码事实不可得时标「需要人看」、不判', () => {
    const set = connected()
    expect(taskList(input(set, describedOnly, { current: describedOnly, facts: facts('confirmed') })).rows.find(r => r.entity === 'relation')).toMatchObject({ state: 'done' })
    expect(designUnproven(designEntities(set, 'd1'), describedOnly, baseline, 'd1', facts('confirmed'))).toEqual([])
    const unknown = taskList(input(set, describedOnly, { current: describedOnly, facts: null })).rows.find(r => r.entity === 'relation')!
    expect(unknown).toMatchObject({ state: 'done', evidence: [expect.objectContaining({ status: 'unknown' })] })
    expect(unknown.manual.join()).toContain('代码事实不可得')
  })
})

describe('DL-87 文字字段可核验：当前描述以草图原文开头', () => {
  const set = run({ op: 'edit', sketch: 'fe.ui', edit: { op: 'updateModule', id: 'fe.ui.list', patch: { responsibility: '列出条目' } } })
  it('还不是草图原文 → 待做（describe 组）；以原文开头（后面补充）→ ✓', () => {
    const before = taskList(input(set, baseline, { current: baseline }))
    expect(before.rows[0]).toMatchObject({ landing: 'describe', state: 'todo', remaining: [expect.objectContaining({ code: 'text.field' })] })
    const cur = version(MODULES.replace('name: List, parent: fe.ui,', 'name: List, responsibility: 列出条目，按时间倒序, parent: fe.ui,'))
    expect(taskList(input(set, cur, { current: cur })).rows[0]).toMatchObject({ state: 'done', remaining: [] })
  })
  it('textMatches：名称要相等，列表要包含草图写的每一项', async () => {
    const { textMatches } = await import('../../src/model')
    expect(textMatches('name', 'A', 'A ')).toBe(true)
    expect(textMatches('name', 'A', 'AB')).toBe(false)
    expect(textMatches('includes', ['x'], ['y', 'x'])).toBe(true)
    expect(textMatches('includes', ['x', 'z'], ['x'])).toBe(false)
  })
})

describe('DL-86 张级的分层改动自成一项、落在 owner', () => {
  it('草图给父模块加了分层：一项「修改 X 的分层」，人拥有文件 intent/strata.yaml，分层的偏差归到它（不再对不上号）', () => {
    const set = run({ op: 'edit', sketch: 'fe.ui', edit: { op: 'addStratum', parent: 'fe.ui', name: '上', id: 'top', members: ['fe.ui.view', 'fe.ui.list', 'fe.ui.form'] } })
    const t = taskList(input(set, baseline, { current: baseline }))
    const row = t.rows.find(r => r.key === 'changed:strata:fe.ui')!
    expect(row).toMatchObject({ landing: 'owner', state: 'todo', owner: [expect.objectContaining({ file: 'intent/strata.yaml' })] })
    expect(t.unmatched).toEqual([])
  })
})

describe('DL-89 任务单即实施简报', () => {
  it('Markdown 按三组输出，末尾自带实施约定：三组做法、搬移关系（不在草图里的标「本设计不做」）、决定、图解、工程约定、禁止项', async () => {
    const { taskBrief } = await import('../../src/model')
    const set = connected()
    const notes = {
      decisions: [{ id: 'd1', question: '放哪', choice: 'A', why: '因为', at: 't', by: 'ai' as const }],
      lineage: [
        { id: 'l1', from: ['fe.ui.view'], to: ['fe.ui.form'], kind: 'move' as const, note: '搬代码', at: 't', by: 'ai' as const },
        { id: 'l2', from: ['fe.ui.list'], to: ['fe.elsewhere'], kind: 'move' as const, at: 't', by: 'ai' as const },
      ],
      open: [],
      handoffs: [],
      seq: { d: 2, l: 3, q: 1, h: 1 },
    }
    const md = taskMarkdown(taskList(input(set, baseline, { current: baseline, brief: taskBrief('d1', notes, ['_design'], set) })))
    expect(md).toMatch(/## 一、改代码（1）[\s\S]*## 实施约定/)
    expect(md).toContain('### 三组各怎么做')
    expect(md).toContain('- l1 搬移：fe.ui.view → fe.ui.form。搬代码')
    expect(md).toMatch(/l2（fe\.ui\.list → fe\.elsewhere）/)
    expect(md).toContain('本设计不做')
    expect(md).toContain('d1 放哪：A（因为）')
    expect(md).toContain('designs/d1/explainers/_design.html')
    expect(md).toContain('arch own')
    expect(md).toContain('不许碰')
  })

  it('偏差按「所在草图 + 实体 ID」归项，归不到时取最深的那一项（不挂到上一层的项下）', () => {
    // 两项：fe.ui 的原则、fe.ui.view 的职责；当前版本里 rel.view-list 改了起点 → 偏差的两端在 fe.ui.view 之下，归 fe.ui.view 的项
    const set = run(
      { op: 'edit', sketch: 'fe.ui', edit: { op: 'setAbstraction', text: '按角色分' } },
      { op: 'edit', sketch: 'fe.ui', edit: { op: 'updateModule', id: 'fe.ui.view', patch: { responsibility: '画' } } },
    )
    const drifted = version(MODULES.replace('{ id: rel.view-list, from: fe.ui.view, to: fe.ui.list, type: queries }', '{ id: rel.view-list, from: fe.ui.form, to: fe.ui.list, type: queries }'))
    const t = taskList(input(set, drifted))
    const row = t.rows.find(r => r.remaining.some(d => d.key.includes('rel.view-list')))
    expect(row?.id).toBe('fe.ui.view')
  })

  it('对不上号按偏差种类给具体原因：草图沿用基线、当前版本之后改了的关系 → 基线之后已变', () => {
    const set: SketchSet = { 'fe.ui': { ...seed()['fe.ui'], closed: undefined } }
    const drifted = version(MODULES.replace('{ id: rel.view-list, from: fe.ui.view, to: fe.ui.list, type: queries }', '{ id: rel.view-list, from: fe.ui.form, to: fe.ui.list, type: queries }'))
    const t = taskList(input(set, drifted))
    expect(t.unmatched.find(u => u.key.includes('rel.view-list'))?.reason).toContain('基线之后已变')
  })
})
