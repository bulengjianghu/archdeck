/**
 * 第二十三轮补丁 C23（X28 草图地址换算、X29 按张隔离）：模型层。
 * 回归样例是走查的真实一轮（tests/fixtures/c23/round.json，取自 sketch-editor2 的对话转录 turn gotx4rac-t1；草图为当时保存的 4 张）：
 * 23 条操作里 3 条写 `sketch: "state"`（根下的层），此前被拒、整块回滚。
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import {
  applyDesignEdit,
  isolateBySheet,
  load,
  loadModel,
  normalizeSheet,
  ROOT_MOUNT,
  seedFromBaseline,
  sheetOf,
  sketchText,
  splitEditBlock,
  strataIn,
  type DesignEditContext,
  type DesignEditOp,
  type EditBlock,
  type RawFile,
  type SketchSet,
} from '../../src/model'
import { FROZEN_MODEL_ROOT, SELF } from '../fixtures/frozen'

const root = path.resolve(import.meta.dirname, '../..')
const fixture = path.join(root, 'tests/fixtures/c23')

function realDesign() {
  // L54：冻结的自描述（快照 a40e35d2，已在 sketch-editor2 实现之后）
  const dir = path.join(FROZEN_MODEL_ROOT, SELF)
  const read = (d: string): RawFile[] =>
    fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
      const p = path.join(d, e.name)
      if (e.isDirectory()) return ['designs', 'governance'].includes(e.name) ? [] : read(p)
      return /\.ya?ml$/.test(e.name) ? [{ path: path.relative(dir, p), text: fs.readFileSync(p, 'utf8') }] : []
    })
  // 这一轮是 sketch-editor2 实现之前的走查：那时视图状态层（state）还没有分层。设计实现后人拥有的 intent/strata.yaml 有了 state 的「外壳 / 纯核心」，
  // 回放时把它去掉，还原当时的基线（只改输入，断言不变）
  const files0 = read(dir).map(f => {
    if (f.path !== path.join('intent', 'strata.yaml')) return f
    const doc = parseYaml(f.text) as { strata: Record<string, unknown> }
    delete doc.strata.state
    return { ...f, text: stringifyYaml(doc) }
  })
  const baseline = loadModel(files0).index
  const files: RawFile[] = fs
    .readdirSync(fixture)
    .filter(f => f.endsWith('.yaml'))
    .map(f => ({ path: `designs/sketch-editor2/sketches/${f}`, text: fs.readFileSync(path.join(fixture, f), 'utf8') }))
  const design: SketchSet = Object.fromEntries(load(files).model.sketches.map(e => [e.mount ?? ROOT_MOUNT, e.def]))
  const round = JSON.parse(fs.readFileSync(path.join(fixture, 'round.json'), 'utf8')) as { edit: EditBlock; outcome: { applied: boolean; reasons?: string[] } }
  const ctx: DesignEditContext = { design: 'sketch-editor2', persistent: [], baseline }
  return { baseline, design, round, ctx }
}

describe('X28 草图地址换算', () => {
  it('根下的层（挂载点不含点）换算到根草图；根、更深的挂载点原样', () => {
    const op: DesignEditOp = { op: 'edit', sketch: 'state', edit: { op: 'setAbstraction', text: 'x' } }
    expect(normalizeSheet(op)).toEqual({ ...op, sketch: ROOT_MOUNT })
    expect(sheetOf(op)).toBe(ROOT_MOUNT)
    expect(sheetOf({ op: 'edit', sketch: 'state.desk', edit: { op: 'setAbstraction', text: 'x' } })).toBe('state.desk')
    expect(sheetOf({ op: 'moveIn', id: 'a.b', layer: 'c' })).toBe(ROOT_MOUNT)
    expect(sheetOf({ op: 'restore', remove: [], restore: [] })).toBeNull()
    expect(normalizeSheet({ op: 'restore', remove: [{ sketch: 'state', id: 'state.x' }], restore: [] })).toEqual({
      op: 'restore',
      remove: [{ sketch: ROOT_MOUNT, id: 'state.x' }],
      restore: [],
    })
  })

  it('真实一轮：写 sketch: "state" 的分层操作换算到根草图后能落，state 一级有了「外壳 / 纯核心」', () => {
    const { design, round, ctx } = realDesign()
    const stateOps = splitEditBlock(round.edit).ops.filter(o => 'sketch' in o && o.sketch === 'state')
    expect(stateOps).toHaveLength(3)
    let cur = design
    for (const op of stateOps) {
      const r = applyDesignEdit(cur, op, ctx)
      expect(r.ok, r.ok ? '' : r.reason).toBe(true)
      if (r.ok) cur = r.design
    }
    expect(strataIn(cur[ROOT_MOUNT], 'state').map(s => s.name)).toEqual(['外壳', '纯核心'])
  })
})

describe('X29 隔离（第二十八轮 1a O4 起按操作计）', () => {
  it('真实一轮（回归 C23）：此前 23 条整块不落；现在全部收下、没有没落的张', () => {
    const { design, round, ctx } = realDesign()
    expect(round.outcome.applied).toBe(false)
    const ops = splitEditBlock(round.edit).ops
    expect(ops).toHaveLength(23)
    const r = isolateBySheet(design, ops, ctx)
    expect(r.ok && r.failed).toEqual([])
    expect(r.ok && r.ops).toHaveLength(23)
  })

  it('一条做不成：只这一条不落（O4：同张的其他条照常），其他照常、保持原顺序', () => {
    const { baseline } = realDesign()
    const ctx: DesignEditContext = { design: 'd', persistent: [], baseline }
    const design: SketchSet = {
      'state.desk': seedFromBaseline('state.desk', baseline, { id: 'd' }),
      'state.layout': seedFromBaseline('state.layout', baseline, { id: 'd' }),
    }
    const ops: DesignEditOp[] = [
      { op: 'edit', sketch: 'state.desk', edit: { op: 'addModule', parent: 'state.desk', name: 'W', id: 'w' } },
      { op: 'edit', sketch: 'state.layout', edit: { op: 'addModule', parent: 'state.layout', name: 'V', id: 'v' } },
      { op: 'edit', sketch: 'state.desk', edit: { op: 'removeRelation', id: 'rel.nope' } },
      { op: 'edit', sketch: 'state.layout', edit: { op: 'setAbstraction', text: '新原则' } },
    ]
    const r = isolateBySheet(design, ops, ctx)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.failed).toEqual([{ sheet: 'state.desk', reason: expect.stringContaining('rel.nope'), ops: 1, op: 3 }])
    expect(r.ops).toEqual([ops[0], ops[1], ops[3]])
  })

  it('依赖：被依赖的那条没落，依赖它的那条也做不成、连带不落（各写各的原因）；不相干的同张操作照常', () => {
    const { baseline } = realDesign()
    const ctx: DesignEditContext = { design: 'd', persistent: [], baseline }
    const design: SketchSet = {
      'state.desk': seedFromBaseline('state.desk', baseline, { id: 'd' }),
      'state.layout': seedFromBaseline('state.layout', baseline, { id: 'd' }),
    }
    const ops: DesignEditOp[] = [
      { op: 'edit', sketch: 'state.desk', edit: { op: 'addModule', parent: 'state.desk', name: 'W', id: 'w!' } },
      { op: 'edit', sketch: 'state.desk', edit: { op: 'setAbstraction', text: '新原则' } },
      { op: 'edit', sketch: 'state.layout', edit: { op: 'connect', from: 'state.layout.sketch', to: 'state.desk.w!', type: 'queries' } },
    ]
    const r = isolateBySheet(design, ops, ctx)
    expect(r.ok && r.failed.map(f => [f.sheet, f.op])).toEqual([
      ['state.desk', 1],
      ['state.layout', 3],
    ])
    expect(r.ok && r.ops).toEqual([ops[1]])
  })

  it('不属于某一张的撤回做不成：整串不落', () => {
    const { baseline } = realDesign()
    const ctx: DesignEditContext = { design: 'd', persistent: [], baseline }
    const r = isolateBySheet({}, [{ op: 'restore', remove: [{ sketch: 'state.desk', id: 'state.desk.ghost' }], restore: [] }], ctx)
    expect(r.ok).toBe(false)
  })

  it('sketchText 可序列化（换算后的根草图照常写回）', () => {
    const { design, round, ctx } = realDesign()
    const r = isolateBySheet(design, splitEditBlock(round.edit).ops, ctx)
    expect(r.ok).toBe(true)
    let cur = design
    for (const op of r.ok ? r.ops : []) {
      const x = applyDesignEdit(cur, op, ctx)
      if (x.ok) cur = x.design
    }
    expect(sketchText(cur[ROOT_MOUNT])).toContain('外壳')
  })
})
