/**
 * X46、X47：设计草图的外部引用当前版本里没有的，回退到设计的基线（base.commit 那一版）解析；
 * 已实现 / 已放弃的设计回退到就算一致、不报，起草中 / 已认可的报提醒 sketch.ref-moved；基线里也没有的仍是错误。
 */
import { describe, expect, it } from 'vitest'
import { loadModel, sketchText, type SketchDef } from '../../src/model'
import { validateSketch } from '../../src/model/intent/validate'
import { referenceStubs } from '../../vite/readModelDir'

const SYSTEM = { path: 'system.yaml', text: 'system: { id: sys, name: S }' }
const modules = (ids: string[]) => ({
  path: 'modules.yaml',
  text: `modules:\n  - { id: core, name: Core }\n${ids.map(id => `  - { id: ${id}, name: ${id}, parent: core }`).join('\n')}\n`,
})
/** 基线里叫 core.old，当前版本改名为 core.renamed */
const baseline = loadModel([SYSTEM, modules(['core.a', 'core.old'])]).index
const current = loadModel([SYSTEM, modules(['core.a', 'core.renamed'])]).index
const SKETCH: SketchDef = {
  id: 'd',
  mount: 'core.a',
  modules: [{ id: 'core.a.x', name: 'X' }],
  relations: [{ id: 'rel.x-old', from: 'core.a.x', to: 'core.old', type: 'queries' }],
}
const ctx = { persistent: [], file: 'designs/d/sketches/core.a.yaml', index: current }

describe('X46 引用回退到设计的基线', () => {
  it('没有基线时：当前版本里没有的引用是错误（X14 原样）', () => {
    const v = validateSketch(SKETCH, ctx)
    expect(v.errors.map(i => i.code)).toContain('sketch.ref')
  })

  it('基线里有：不再报错误', () => {
    const v = validateSketch(SKETCH, { ...ctx, fallback: { index: baseline, label: 'abcd1234', report: false } })
    expect(v.errors).toEqual([])
  })

  it('基线里也没有：仍是错误', () => {
    const gone: SketchDef = { ...SKETCH, relations: [{ id: 'rel.x-gone', from: 'core.a.x', to: 'core.gone', type: 'queries' }] }
    const v = validateSketch(gone, { ...ctx, fallback: { index: baseline, label: 'abcd1234', report: true } })
    expect(v.errors.map(i => i.code)).toContain('sketch.ref')
  })

  it('草图版本的引用文件：当前版本里没有的模块从基线补出，草图版本能加载、端点都在', () => {
    const files = [SYSTEM, { path: 'sketches/core.a.yaml', text: sketchText(SKETCH) }]
    expect(referenceStubs(current, files)?.text ?? '').not.toContain('core.old')
    const stubs = referenceStubs(current, files, baseline)
    expect(stubs?.text).toContain('core.old')
    const { index, issues } = loadModel([...files, stubs!])
    expect(index.modules.has('core.old')).toBe(true)
    expect(issues.filter(i => i.severity === 'error')).toEqual([])
  })
})

describe('X47 回退到的引用按设计状态报', () => {
  it('已实现 / 已放弃（report: false）：算一致，不报', () => {
    const v = validateSketch(SKETCH, { ...ctx, fallback: { index: baseline, label: 'abcd1234', report: false } })
    expect(v.issues.filter(i => i.code === 'sketch.ref-moved')).toEqual([])
  })

  it('起草中 / 已认可（report: true）：每个回退到的 ID 一条提醒，写明基于哪个基线', () => {
    const v = validateSketch(SKETCH, { ...ctx, fallback: { index: baseline, label: 'abcd1234', report: true } })
    expect(v.errors).toEqual([])
    const moved = v.warnings.filter(i => i.code === 'sketch.ref-moved')
    expect(moved).toHaveLength(1)
    expect(moved[0].message).toBe('引用的模块在当前版本已改名或不在：core.old，基于 abcd1234')
  })
})
