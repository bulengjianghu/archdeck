/**
 * 任务视角的叠加分类（TV-3–TV-8，契约 X2 §2.3、X4、X5）：约定 / 实际 / 偏离 / 违规，投影到层次视图，定位的层。
 */
import { describe, expect, it } from 'vitest'
import {
  assignFiles,
  compareGate,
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
  return { ...head, baseOwn, gate }
}

const CHANGED = [
  { path: 'src/core/impl/i.ts', status: 'modified' as const },
  { path: 'src/ui/view/a.ts', status: 'modified' as const },
  { path: 'src/core/util/old.ts', status: 'removed' as const },
  { path: 'docs/notes.md', status: 'modified' as const },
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
  it('新增 / 修改按 head 的归属，删掉的按 base 的归属；没有归属的列 unowned', () => {
    const { index, own, baseOwn } = fixture()
    const o = taskOverlay({ index, changed: CHANGED, headOwn: own, baseOwn, gate: null, sketch: null })
    expect(o.actual.sort()).toEqual(['core.impl', 'core.util', 'ui.view'])
    expect(o.modules.get('core.util')!.files).toBe(1)
    expect(o.unowned).toEqual(['docs/notes.md'])
    expect(o.sketch).toBeNull()
    expect(o.verdict).toBeNull()
    expect(o.counts).toEqual({ agreed: 0, actual: 3, deviations: 0, violations: 0 })
  })
})

describe('TV-5 偏离：草图核对（X4）对不上的，按稳定键', () => {
  it('草图的关系在描述里没有 → missing-relation 偏离，落在两端模块；info 不算', () => {
    const { index, own, baseOwn } = fixture()
    const o = taskOverlay({ index, changed: CHANGED, headOwn: own, baseOwn, gate: null, sketch: sketchOf() })
    expect(o.deviations.map(d => d.key)).toEqual(['missing-relation:rel.task.api-util'])
    expect(o.modules.get('core.api')!.deviations).toEqual(['missing-relation:rel.task.api-util'])
    expect(o.modules.get('core.util')!.deviations).toEqual(['missing-relation:rel.task.api-util'])
    expect(o.agreed.sort()).toEqual(['core.api', 'core.impl', 'core.util'])
  })
})

describe('TV-6、TV-7 违规与架构检查', () => {
  it('X3 新增的越层依赖 → 违规，落在两端；结论红', () => {
    const { index, own, baseOwn, gate } = fixture()
    expect(gate.verdict).toBe('red')
    const o = taskOverlay({ index, changed: CHANGED, headOwn: own, baseOwn, gate, sketch: null })
    const v = o.violations.find(x => x.kind === 'rule')!
    expect(v.modules).toEqual(['core.impl', 'ui.view'])
    expect(o.modules.get('core.impl')!.violations).toContain(v.key)
    expect(o.verdict).toBe('red')
  })
  it('两边一样 → 没有违规，结论绿', () => {
    const { index, own, report } = fixture()
    const gate = compareGate({ index, base: report, head: report, headIssues: [], modelDir: 'm' })
    const o = taskOverlay({ index, changed: [], headOwn: own, baseOwn: own, gate, sketch: null })
    expect(o.violations).toEqual([])
    expect(o.verdict).toBe('green')
  })
})

describe('TV-8 投影到本层视图节点', () => {
  it('节点的子树里有标记就带上：违规压过偏离；没有标记的节点不出现', () => {
    const { index, own, baseOwn, gate } = fixture()
    const o = taskOverlay({ index, changed: CHANGED, headOwn: own, baseOwn, gate, sketch: sketchOf() })
    const root = taskNodeMarks(o, index, projectLevel(index, index.rootId))
    expect(root.get('core')).toMatchObject({ agreed: true, files: 2, deviations: 1, tone: 'violation' })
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
