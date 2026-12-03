/**
 * IA-3、IA-4（ADR-0095，W1 按级常显）：普通层次的兄弟模块对每个方向合成一束（与根层带到带同一套 mergeBandEdges）；
 * 只有一种类型的对不合；第二十九轮 F6（IA-70）起框外芯片与参与者的线同样按模块对合；走线取布局给这一组的第一条
 */
import { describe, expect, it } from 'vitest'
import { mergeBandEdges, pairEdgeId } from '../../src/layout/canvas/bands'
import type { PositionedView } from '../../src/layout/layout'
import type { LevelView, ViewEdge } from '../../src/model'

const edge = (from: string, to: string, type: ViewEdge['type'], ids: string[], mode: ViewEdge['mode'] = 'sync'): ViewEdge => ({
  id: `${from}->${to}:${type}`,
  kind: ids.length > 1 ? 'aggregate' : 'direct',
  from,
  to,
  type,
  relationIds: ids,
  mode,
})

function pvOf(view: LevelView): PositionedView {
  const route = (i: number) => ({
    points: [
      { x: i, y: 0 },
      { x: i, y: 10 },
    ],
  })
  return { view, nodes: new Map(), edges: new Map(view.edges.map((e, i) => [e.id, route(i)] as const)), coreEdges: new Map() } as PositionedView
}

describe('IA-3、IA-4 按级常显：兄弟模块对合成一束', () => {
  const view: LevelView = {
    mode: 'graph',
    parentId: 'p',
    nodes: [
      { id: 'p.a', moduleId: 'p.a', role: 'module', hasChildren: false },
      { id: 'p.b', moduleId: 'p.b', role: 'module', hasChildren: false },
      { id: 'boundary:q', moduleId: 'q', role: 'boundary', hasChildren: false },
      { id: 'actor.u', moduleId: 'actor.u', role: 'actor', hasChildren: false },
    ],
    edges: [
      edge('p.a', 'p.b', 'commands', ['r1', 'r2']),
      edge('p.a', 'p.b', 'notifies', ['r3'], 'async'),
      edge('p.b', 'p.a', 'queries', ['r4']),
      edge('p.a', 'boundary:q', 'commands', ['r5']),
      edge('p.a', 'boundary:q', 'queries', ['r6']),
      edge('actor.u', 'p.a', 'commands', ['r7']),
      edge('actor.u', 'p.a', 'notifies', ['r8']),
    ],
  }

  it('同一方向多种类型的一对合成 pair:，条数、关系与同步 / 异步照合，种类不止一种记混合；走线取第一条', () => {
    const pv = pvOf(view)
    const m = mergeBandEdges(pv)
    const id = pairEdgeId('p.a', 'p.b')
    expect([...m.merged.keys()]).toContain(id)
    expect(m.merged.get(id)).toEqual(['p.a->p.b:commands', 'p.a->p.b:notifies'])
    const merged = m.pv.view.edges.find(e => e.id === id)!
    expect(merged.relationIds).toEqual(['r1', 'r2', 'r3'])
    expect(merged.mode).toBe('mixed')
    expect(m.mixedKinds.has(id)).toBe(true)
    expect(m.pv.edges.get(id)).toBe(pv.edges.get('p.a->p.b:commands'))
  })

  it('只有一种类型的反方向不合；F6（IA-70）：框外芯片与参与者的线也按模块对每个方向合成一束', () => {
    const m = mergeBandEdges(pvOf(view))
    const ids = m.pv.view.edges.map(e => e.id)
    expect(ids).toContain('p.b->p.a:queries')
    expect(ids).toEqual(expect.arrayContaining([pairEdgeId('p.a', 'boundary:q'), pairEdgeId('actor.u', 'p.a')]))
    expect(ids).toHaveLength(4)
    expect(m.merged.get(pairEdgeId('p.a', 'boundary:q'))).toEqual(['p.a->boundary:q:commands', 'p.a->boundary:q:queries'])
  })
})
