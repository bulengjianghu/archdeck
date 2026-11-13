/**
 * X31（第二十三轮补丁 C24）：非根草图按分层画层带——层序与名称取自 strata.<挂载点>，未归层的单列一带在最后；模块在所属带内；
 * 带内只记相对位置（同一带整体平移显示不变），按显示的位置写回后显示不变（不动点）；根草图（X21）不受影响。
 */
import { describe, expect, it } from 'vitest'
import { sketchPositions, sketchScene, sketchStrata, stratumAt, stratumBandOf, SKETCH_NODE, UNSTRATIFIED } from '../../src/layout/sketch'
import type { SketchDef } from '../../src/model'

const DEF: SketchDef = {
  id: 'd',
  mount: 'core.a',
  modules: [
    { id: 'core.a.w', name: 'W' },
    { id: 'core.a.x', name: 'X', stratum: 'low' },
    { id: 'core.a.y', name: 'Y' },
    { id: 'core.a.z', name: 'Z' },
  ],
  strata: {
    'core.a': [
      { id: 'low', name: '下层', order: 2 },
      { id: 'high', name: '上层', order: 1, members: ['core.a.y'] },
      { id: 'empty', name: '空层', order: 3 },
    ],
  },
  layout: { modules: { 'core.a.x': { x: 0, y: 300 }, 'core.a.y': { x: 200, y: 500 }, 'core.a.z': { x: 400, y: 0 } } },
}
const ids = ['core.a.w', 'core.a.x', 'core.a.y', 'core.a.z']
const scene = (def: SketchDef) => sketchScene({ def, nameOf: () => undefined })

describe('X31 非根草图的层带', () => {
  it('层序按 order、名称取声明；未归层的（w、z）单列一带在最后；空层也画', () => {
    expect(sketchStrata(DEF)).toEqual([
      { id: 'high', name: '上层' },
      { id: 'low', name: '下层' },
      { id: 'empty', name: '空层' },
    ])
    const s = scene(DEF)
    expect(s.strata.map(b => [b.id, b.name, b.members])).toEqual([
      ['high', '上层', ['core.a.y']],
      ['low', '下层', ['core.a.x']],
      ['empty', '空层', []],
      [UNSTRATIFIED, '未归层', ['core.a.w', 'core.a.z']],
    ])
    // 带自上而下不重叠
    for (let k = 1; k < s.strata.length; k++) expect(s.strata[k].y).toBeGreaterThanOrEqual(s.strata[k - 1].y + s.strata[k - 1].h)
    // 带框画在中心区里，带头标层名、未归层标「未归层」
    const frames = s.nodes.filter(n => n.data.frame === 'stratum')
    expect(frames.map(n => n.data.stratum)).toEqual(['high', 'low', 'empty', UNSTRATIFIED])
    expect(frames[3].data.tag).toBe('未归层')
    expect(frames[0].data.count).toBe(1)
  })

  it('模块在所属带内（含没有 layout 的 w，放在带内的空位）；落点找带', () => {
    const s = scene(DEF)
    for (const b of s.strata)
      for (const id of b.members) {
        const n = s.nodes.find(x => x.id === id)!
        expect(n.position.y, id).toBeGreaterThan(b.y)
        expect(n.position.y + SKETCH_NODE.h, id).toBeLessThanOrEqual(b.y + b.h)
        expect(stratumAt(s.strata, n.position.y + 10)?.id).toBe(b.id)
      }
    const w = s.nodes.find(x => x.id === 'core.a.w')!.position
    const z = s.nodes.find(x => x.id === 'core.a.z')!.position
    expect(Math.abs(w.x - z.x) >= SKETCH_NODE.w || Math.abs(w.y - z.y) >= SKETCH_NODE.h).toBe(true)
  })

  it('带内只记相对位置：同一带整体平移，显示不变；按显示的位置写回，显示不变（不动点）', () => {
    const shifted: SketchDef = { ...DEF, layout: { modules: { ...DEF.layout!.modules, 'core.a.x': { x: 0, y: 900 } } } }
    const a = sketchPositions(DEF, ids)
    expect(sketchPositions(shifted, ids)).toEqual(a)
    const written: SketchDef = { ...DEF, layout: { modules: Object.fromEntries(ids.map(id => [id, a[id]])) } }
    expect(sketchPositions(written, ids)).toEqual(a)
  })

  it('更深的模块随所属的直接子模块归带；根草图没有层带（X21 不变）', () => {
    expect(stratumBandOf(DEF, 'core.a.y.k')).toBe('high')
    expect(stratumBandOf(DEF, 'core.a.w')).toBe(UNSTRATIFIED)
    const root: SketchDef = {
      id: 'd',
      mount: 'root',
      modules: [{ id: 'core', name: 'Core' }],
      strata: { root: [{ id: 'core', name: 'Core', members: ['core'] }] },
    }
    expect(sketchStrata(root)).toEqual([])
    expect(scene(root).strata).toEqual([])
  })

  it('没有分层的非根草图照旧（没有层带）', () => {
    const plain: SketchDef = { ...DEF, strata: undefined }
    expect(scene(plain).strata).toEqual([])
    expect(scene(plain).nodes.some(n => n.data.frame === 'stratum')).toBe(false)
  })
})
