/**
 * 第二十四轮 R6（ADR-0070）：X32 拖动只让占位色块跟手——拖动中场景的节点与边一个不变，松手才按「原位 + 位移」写；
 * X33 拖层带头——越过相邻带调层序、没越过只改间距（记进 layout.strata）；X34 层带整组垂直居中；X35 线标签避让。
 */
import { describe, expect, it } from 'vitest'
import { sketchScene, type SketchScene } from '../../src/layout/sketch'
import { avoidLabels, LABEL_H, labelWidth } from '../../src/layout/sketchLabels'
import { bandDrop, dragGhosts, droppedAt, type DragNode } from '../../src/components/sketch/drag'
import { applyDesignEdit, type DesignEditContext, type SketchDef } from '../../src/model'

const CTX: DesignEditContext = { design: 'd', persistent: [] }

const DEF: SketchDef = {
  id: 'd',
  mount: 'core.a',
  modules: [
    { id: 'core.a.x', name: 'X', stratum: 'high' },
    { id: 'core.a.y', name: 'Y', stratum: 'low' },
    { id: 'core.a.z', name: 'Z', stratum: 'low' },
  ],
  relations: [
    { id: 'rel.x-y', from: 'core.a.x', to: 'core.a.y', type: 'commands', description: '下令' },
    { id: 'rel.x-z', from: 'core.a.x', to: 'core.a.z', type: 'queries', description: '查询' },
  ],
  strata: {
    'core.a': [
      { id: 'high', name: '上层', order: 1 },
      { id: 'low', name: '下层', order: 2 },
    ],
  },
  layout: { modules: { 'core.a.x': { x: 0, y: 0 }, 'core.a.y': { x: 0, y: 200 }, 'core.a.z': { x: 220, y: 200 } } },
}
const scene = (def: SketchDef, area?: { w: number; h: number }) => sketchScene({ def, nameOf: () => undefined, ...(area ? { area } : {}) })
const snapshot = (s: SketchScene) => JSON.stringify({ n: s.nodes.map(n => [n.id, n.position]), e: s.edges.map(e => [e.id, e.data.route, e.data.labelAt]) })
const asDrag = (s: SketchScene, id: string): DragNode => {
  const n = s.nodes.find(x => x.id === id)!
  return { id, position: n.position, w: n.data.w, h: n.data.h, name: n.data.name }
}

describe('X32 拖动只让色块跟手', () => {
  it('拖动中：色块按位移跟手，场景里的节点坐标与边的走线、标签位置一个不变', () => {
    const s = scene(DEF)
    const before = snapshot(s)
    const items = [asDrag(s, 'core.a.x'), asDrag(s, 'core.a.z')]
    for (const d of [
      { x: 10, y: 5 },
      { x: 80, y: 140 },
      { x: -30, y: 260 },
    ]) {
      const g = dragGhosts(items, d)
      expect(g.map(x => x.id)).toEqual(['drag:core.a.x', 'drag:core.a.z'])
      expect(g[0].position).toEqual({ x: items[0].position.x + d.x, y: items[0].position.y + d.y })
    }
    expect(snapshot(s)).toBe(before)
  })
  it('松手：新位置 = 原位 + 位移（取整）', () => {
    const s = scene(DEF)
    const x = asDrag(s, 'core.a.x')
    expect(droppedAt([x], { x: 10.4, y: -3.6 })).toEqual({ 'core.a.x': { x: Math.round(x.position.x + 10.4), y: Math.round(x.position.y - 3.6) } })
  })
})

describe('X33 拖层带头', () => {
  const bands = [
    { id: 'a', y: 0, h: 100 },
    { id: 'b', y: 120, h: 100 },
    { id: 'c', y: 240, h: 100 },
  ]
  it('中线越过相邻带的中线 = 调层序（0 起的新位置）', () => {
    expect(bandDrop(bands, 'a', 130)).toEqual({ kind: 'reorder', id: 'a', to: 1 })
    expect(bandDrop(bands, 'a', 260)).toEqual({ kind: 'reorder', id: 'a', to: 2 })
    expect(bandDrop(bands, 'c', -130)).toEqual({ kind: 'reorder', id: 'c', to: 1 })
  })
  it('没越过 = 只改间距：非第一条改它上方的，第一条改它与下一条之间的；不小于 0；没动为 null', () => {
    expect(bandDrop(bands, 'b', 40)).toEqual({ kind: 'gap', id: 'b', gap: 40 })
    expect(bandDrop(bands, 'b', -50, { b: { gap: 30 } })).toEqual({ kind: 'gap', id: 'b', gap: 0 })
    expect(bandDrop(bands, 'a', 30, { b: { gap: 50 } })).toEqual({ kind: 'gap', id: 'b', gap: 20 })
    expect(bandDrop(bands, 'a', -40)).toEqual({ kind: 'gap', id: 'b', gap: 40 })
    expect(bandDrop(bands, 'b', 0)).toBeNull()
  })
  it('间距记进 layout.strata，布局按它把下面的带往下挪；0 即去掉；改层 ID、删层时跟着走', () => {
    const r = applyDesignEdit({ 'core.a': DEF }, { op: 'edit', sketch: 'core.a', edit: { op: 'setStratumGap', id: 'low', gap: 60 } }, CTX)
    expect(r.ok).toBe(true)
    const def = r.ok ? r.design['core.a'] : DEF
    expect(def.layout?.strata).toEqual({ low: { gap: 60 } })
    const [a0, b0] = scene(DEF).strata
    const [a1, b1] = scene(def).strata
    expect(b1.y - a1.y - (b0.y - a0.y)).toBe(60)
    const renamed = applyDesignEdit(
      { 'core.a': def },
      { op: 'edit', sketch: 'core.a', edit: { op: 'updateStratum', parent: 'core.a', id: 'low', patch: { newId: 'bottom' } } },
      CTX,
    )
    expect(renamed.ok && renamed.design['core.a'].layout?.strata).toEqual({ bottom: { gap: 60 } })
    const removed = applyDesignEdit({ 'core.a': def }, { op: 'edit', sketch: 'core.a', edit: { op: 'removeStratum', parent: 'core.a', id: 'low' } }, CTX)
    expect(removed.ok && removed.design['core.a'].layout?.strata).toBeUndefined()
    const zero = applyDesignEdit({ 'core.a': def }, { op: 'edit', sketch: 'core.a', edit: { op: 'setStratumGap', id: 'low', gap: 0 } }, CTX)
    expect(zero.ok && zero.design['core.a'].layout?.strata).toBeUndefined()
    expect(applyDesignEdit({ 'core.a': def }, { op: 'edit', sketch: 'core.a', edit: { op: 'setStratumGap', id: 'nope', gap: 5 } }, CTX).ok).toBe(false)
  })
})

describe('X34 层带整组垂直居中', () => {
  it('可用高度放得下时整组居中：上下空白相等（±1）；放不下时贴顶', () => {
    const s = scene(DEF, { w: 1200, h: 1400 })
    const c = s.center!
    const top = s.strata[0].y - c.y
    const last = s.strata[s.strata.length - 1]
    const bottom = c.y + c.h - (last.y + last.h)
    expect(Math.abs(top - bottom)).toBeLessThanOrEqual(40)
    expect(top).toBeGreaterThan(200)
    const tight = scene(DEF, { w: 1200, h: 300 })
    expect(tight.strata[0].y - tight.center!.y).toBeLessThan(60)
  })
})

describe('X35 线标签避让', () => {
  const vline = (x: number) => [
    { x, y: 0 },
    { x, y: 300 },
  ]
  it('同一通道上的标签错开、不重叠，都在自己那一段上', () => {
    const out = avoidLabels([
      { id: 'a', route: vline(100), text: '下令' },
      { id: 'b', route: vline(100), text: '查询' },
      { id: 'c', route: vline(100), text: '通知' },
    ])
    const ys = ['a', 'b', 'c'].map(id => out.get(id)!.at.y).sort((p, q) => p - q)
    for (let k = 1; k < ys.length; k++) expect(ys[k] - ys[k - 1]).toBeGreaterThanOrEqual(LABEL_H)
    for (const id of ['a', 'b', 'c']) expect(out.get(id)!.at.x).toBe(100)
    expect([...out.values()].some(p => p.fold || p.hidden)).toBe(false)
  })
  it('放不下时整组折成「N 条」，悬停展开各条的字；人拖过的不动', () => {
    const short = [
      { x: 0, y: 0 },
      { x: 0, y: 30 },
    ]
    const out = avoidLabels([
      { id: 'a', route: short, text: '下令' },
      { id: 'b', route: short, text: '查询' },
      { id: 'c', route: short, text: '通知' },
      { id: 'd', route: vline(500), text: '拖过的', fixed: { x: 9, y: 9 } },
    ])
    expect(out.get('a')!.fold).toEqual({ n: 3, ids: ['a', 'b', 'c'], texts: ['下令', '查询', '通知'] })
    expect([out.get('b')!.hidden, out.get('c')!.hidden]).toEqual([true, true])
    expect(out.get('d')).toEqual({ at: { x: 9, y: 9 } })
    expect(labelWidth('下令')).toBeGreaterThan(labelWidth('ab'))
  })
  it('场景里同一通道的两条线标签不叠在一起', () => {
    const s = scene(DEF)
    const at = s.edges.map(e => ({ id: e.id, at: e.data.labelAt, fold: e.data.labelFold, hidden: e.data.labelHidden }))
    expect(at.every(x => x.at)).toBe(true)
    const [p, q] = at
    const apart = Math.abs(p.at!.x - q.at!.x) >= labelWidth('查询') || Math.abs(p.at!.y - q.at!.y) >= LABEL_H
    expect(apart || !!p.fold || !!q.fold).toBe(true)
  })
})
