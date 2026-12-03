/**
 * 任务视角的叠加分类（TV-3–TV-8，契约 X2 §2.3、X4、X5）：约定 / 实际 / 偏离 / 违规，投影到层次视图，定位的层。
 */
import { describe, expect, it } from 'vitest'
import {
  assignFiles,
  compareDiff,
  compareGate,
  diffSides,
  governanceReport,
  projectLevel,
  load,
  taskNodeMarks,
  taskOverlay,
  taskViewLevel,
  agreedModules,
  type SketchEntity,
} from '@/model'
import { CODE, DEPS, SRC, setup } from './helpers'

const SKETCH = `
sketch:
  id: task-demo
  mount: core
  modules:
    - { id: core.impl, name: Impl, designNote: 实现要改 }
    - { id: core.util, name: Util }
    - { id: core.api, name: Api }
  relations:
    - { id: rel.task.api-util, from: core.api, to: core.util, type: queries, designNote: 接口直接查工具 }
`

function sketchOf(text = SKETCH): SketchEntity {
  const s = load([{ path: 'designs/task/sketches/t.yaml', text }]).model.sketches[0]
  return { ...s, design: 'task' }
}

/** base：没有 core.impl → ui.view 那条越层依赖；head：helpers 的全部依赖 */
function fixture() {
  const head = setup()
  const baseDeps = DEPS.filter(d => !(d.from === 'src/core/impl/i.ts' && d.to === 'src/ui/view/a.ts'))
  const baseFiles = [...SRC, 'src/core/util/old.ts']
  const baseOwn = assignFiles(head.index, baseFiles, [])
  const baseReport = governanceReport(head.index, baseOwn, { files: baseFiles, packages: {} }, { ...CODE, deps: baseDeps }, null)
  const gate = compareGate({ index: head.index, base: baseReport, head: head.report, headIssues: [], modelDir: 'model/t' })
  const sides = (changes = CHANGED) =>
    diffSides({
      index: head.index,
      base: { report: baseReport, own: baseOwn, files: baseFiles },
      head: { report: head.report, own: head.own, files: SRC },
      changes,
      entryOf: head.entryOf,
    })
  return { ...head, baseOwn, baseFiles, baseReport, gate, branch: sides(), sides }
}

/** git diff --numstat 的形状（GD-1）；docs/notes.md 不在两边源码清单里，结构差异不算它（与 arch diff 同口径） */
const CHANGED = [
  { file: 'src/core/impl/i.ts', added: 3, removed: 1 },
  { file: 'src/ui/view/a.ts', added: 1, removed: 0 },
  { file: 'src/core/util/old.ts', added: 0, removed: 9 },
  { file: 'docs/notes.md', added: 2, removed: 0 },
]

describe('TV-3 约定的模块', () => {
  it('草图写了 designNote 的模块、要加 / 改的关系的两端；只列描述里有的', () => {
    const { index } = setup()
    expect(agreedModules(index, sketchOf())).toEqual(['core.api', 'core.impl', 'core.util'])
  })
  it('草图相对描述改了结构的模块也算（这里 core.util 的 kind 改了），没写 designNote 的不算', () => {
    const { index } = setup()
    const s = sketchOf(`
sketch:
  id: t
  mount: core
  modules:
    - { id: core.util, name: Util, kind: subsystem }
    - { id: core.api, name: Api }
`)
    expect(agreedModules(index, s)).toEqual(['core.util'])
  })
})

describe('TV-4 实际：改到的文件归属的模块', () => {
  it('取结构差异动到的模块：新增 / 修改按 head 的归属，删掉的按 base 的归属；不在源码清单里的文件不算', () => {
    const { index, branch } = fixture()
    const o = taskOverlay({ index, branch, sketch: null })
    expect(o.actual.sort()).toEqual(['core.impl', 'core.util', 'ui.view'])
    expect(o.modules.get('core.util')!.files).toBe(1)
    expect(o.unowned).toEqual([])
    expect(o.sketch).toBeNull()
    expect(o.verdict).toBe('red')
  })
  it('两边报告还没齐（branch 为 null）：没有实际与违规，结论待定', () => {
    const { index } = fixture()
    const o = taskOverlay({ index, branch: null, sketch: null })
    expect(o.counts).toEqual({ agreed: 0, actual: 0, deviations: 0, violations: 0 })
    expect(o.verdict).toBeNull()
  })
})

describe('TV-5 偏离：草图核对（X4）对不上的，按稳定键', () => {
  it('草图的关系在描述里没有 → missing-relation 偏离，落在两端模块；info 不算', () => {
    const { index } = fixture()
    const o = taskOverlay({ index, branch: null, sketch: sketchOf() })
    expect(o.deviations.map(d => d.key)).toEqual(['missing-relation:rel.task.api-util'])
    expect(o.modules.get('core.api')!.deviations).toEqual(['missing-relation:rel.task.api-util'])
    expect(o.modules.get('core.util')!.deviations).toEqual(['missing-relation:rel.task.api-util'])
    expect(o.agreed.sort()).toEqual(['core.api', 'core.impl', 'core.util'])
  })
  it('R3（L-89）：约定新建、代码已落在父模块下的模块不算偏离，列进 plannedNewModules，父模块是落点；没落代码的照旧是偏离', () => {
    const { index } = fixture()
    const s = sketchOf(`
sketch:
  id: t-new
  mount: core
  modules:
    - { id: core.fresh, name: 新件, responsibility: 新建 }
`)
    const without = taskOverlay({ index, branch: null, sketch: s })
    expect(without.deviations.map(d => d.key)).toEqual(['missing-module:core.fresh'])
    expect(without.plannedNewModules).toEqual([])
    const fresh = [{ id: 'core.fresh', name: '新件', parent: 'core', files: ['src/core/fresh.ts'] }]
    const o = taskOverlay({ index, branch: null, sketch: s, plannedNew: { modules: fresh, deps: [], owners: new Map() } })
    expect(o.deviations).toEqual([])
    expect(o.plannedNewModules).toEqual(fresh)
    expect(o.agreed).toContain('core')
    expect(o.sketch!.deviations.find(d => d.key === 'missing-module:core.fresh')).toBeDefined()
  })
})

describe('TV-6、TV-7 违规与架构检查', () => {
  it('X3 新增的越层依赖 → 违规，落在两端；结论红', () => {
    const { index, gate, branch } = fixture()
    expect(gate.verdict).toBe('red')
    const o = taskOverlay({ index, branch, sketch: null })
    const v = o.violations.find(x => x.kind === 'rule')!
    expect(v.modules).toEqual(['core.impl', 'ui.view'])
    expect(o.modules.get('core.impl')!.violations).toContain(v.key)
    expect(o.verdict).toBe('red')
  })
  it('两边一样 → 没有违规，结论绿', () => {
    const { index, own, report, entryOf } = fixture()
    const same = { report, own, files: SRC }
    const o = taskOverlay({ index, branch: diffSides({ index, base: same, head: same, changes: [], entryOf }), sketch: null })
    expect(o.violations).toEqual([])
    expect(o.verdict).toBe('green')
  })
})

describe('TV-8 投影到本层视图节点', () => {
  it('节点的子树里有标记就带上：违规压过偏离；没有标记的节点不出现', () => {
    const { index, branch, report } = fixture()
    const o = taskOverlay({ index, branch, sketch: sketchOf(), headReport: report })
    const root = taskNodeMarks(o, index, projectLevel(index, index.rootId))
    // SK-6：越层的新依赖（core.impl → ui.view）在草图范围里、草图没覆盖，也是约定外的连线（偏离多一处）
    expect(o.deviations.map(d => d.key)).toEqual(['missing-relation:rel.task.api-util', 'unplanned:core.impl>ui.view'])
    expect(root.get('core')).toMatchObject({ agreed: true, files: 2, deviations: 2, tone: 'violation' })
    expect(root.get('ui')).toMatchObject({ agreed: false, files: 1, tone: 'violation' })
    const core = taskNodeMarks(o, index, projectLevel(index, 'core'))
    expect(core.get('core.api')).toMatchObject({ agreed: true, files: 0, deviations: 1, tone: 'deviation' })
    expect(core.get('core.impl')).toMatchObject({ agreed: true, files: 1, tone: 'violation' })
    expect(core.has('core.future')).toBe(false)
  })
})

describe('TV-2 定位的层', () => {
  it('公共祖先；它本身是涉及的模块（或只有一个模块）时取父模块；不存在的丢弃，全不存在为 null', () => {
    const { index } = setup()
    expect(taskViewLevel(index, ['core.api', 'core.impl'])).toBe('core')
    expect(taskViewLevel(index, ['core.api'])).toBe('core')
    expect(taskViewLevel(index, ['core.api', 'ui.view'])).toBe(index.rootId)
    expect(taskViewLevel(index, ['core', 'core.api'])).toBe(index.rootId)
    expect(taskViewLevel(index, ['nope', 'core.impl'])).toBe('core')
    expect(taskViewLevel(index, ['nope'])).toBeNull()
    expect(taskViewLevel(index, [])).toBeNull()
  })
})

describe('D8 任务视角与 arch diff 同一口径', () => {
  it('同一对提交：改到的模块与 compareDiff 的 modules.touched 一致（含文件数），新增违规条数与 diff.violations.added 一致，未描述依赖的新增与 diff.undescribed.added 一致', () => {
    const { index, own, baseOwn, baseFiles, baseReport, report, entryOf, gate, branch } = fixture()
    // arch diff 的接入层同样经 diffSides；这里再按 compareDiff 直接算一遍，确认 diffSides 只多了 GD-1 的过滤
    const files = new Set([...baseFiles, ...SRC])
    const direct = compareDiff({
      index,
      base: baseReport,
      head: report,
      gate,
      changes: CHANGED.filter(c => files.has(c.file)),
      ownersHead: own.owners,
      ownersBase: baseOwn.owners,
      entryOf,
    })
    expect(branch.diff).toEqual(direct)
    const o = taskOverlay({ index, branch, sketch: null })
    expect(Object.fromEntries([...o.modules].filter(([, m]) => m.files).map(([id, m]) => [id, m.files]))).toEqual(
      Object.fromEntries(direct.modules.touched.map(t => [t.module.id, t.files.length])),
    )
    expect(o.unowned).toEqual(direct.modules.unowned)
    expect(o.violations.filter(v => v.kind === 'rule')).toHaveLength(direct.violations.added)
    expect(o.violations.filter(v => v.kind === 'undescribed')).toHaveLength(direct.undescribed.added)
    expect(o.violations.filter(v => v.kind === 'cycle')).toHaveLength(direct.cycles.added.length)
  })
  it('偏离与外部草图核验同一份：代码里已有依赖的缺关系（SK-3）降为 info，任务视角不算偏离', () => {
    const { index, branch, report } = fixture()
    // core.impl → ui.view 在 head 的代码事实里已有依赖；草图约定这条关系、描述里还没有
    const s = sketchOf(`
sketch:
  id: t
  mount: core
  modules:
    - { id: core.impl, name: Impl }
  relations:
    - { id: rel.t.impl-view, from: core.impl, to: ui.view, type: calls }
`)
    const withCode = taskOverlay({ index, branch, sketch: s, headReport: report })
    expect(withCode.deviations.map(d => d.key)).not.toContain('missing-relation:rel.t.impl-view')
    const noCode = taskOverlay({ index, branch, sketch: s, headReport: null })
    expect(noCode.deviations.map(d => d.key)).toContain('missing-relation:rel.t.impl-view')
  })
})
