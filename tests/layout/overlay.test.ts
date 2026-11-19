/**
 * C2、L57（ADR-0081）：依赖线在固定的节点上另行走线——不改节点、正交、不穿节点、端口朝对端、同输入同输出；
 * L58：框外芯片按层序方位（上层上、同层右、下层下、参与者左），内部节点连芯片的端口朝芯片。
 */
import { describe, expect, it } from 'vitest'
import { loadModel, projectLevel, type LevelView, type ViewNode } from '../../src/model'
import { edgeRoute, layoutView, routeOverlay, rowsFor, type Box } from '../../src/layout/layout'
import { scenarioFiles } from '../fixtures/sample'

const { index } = loadModel(scenarioFiles())
const crosses = (a: { x: number; y: number }, b: { x: number; y: number }, o: Box) =>
  Math.max(a.x, b.x) > o.x + 1 && Math.min(a.x, b.x) < o.x + o.w - 1 && Math.max(a.y, b.y) > o.y + 1 && Math.min(a.y, b.y) < o.y + o.h - 1

describe('C2 routeOverlay', () => {
  const view = projectLevel(index, 'infra', { showBoundaries: true })
  const inner = view.nodes.filter(n => n.role === 'module').map(n => n.id)

  it('不改节点位置；每条线正交、两端落在两端节点的边上、中间不穿过任何节点；同样的输入得到同一个结果（缓存）', async () => {
    const pv = await layoutView(view)
    const before = JSON.stringify([...pv.nodes])
    const links = inner.flatMap((a, i) => inner.filter((_, j) => j !== i).map(b => ({ id: `bundle:${a}->${b}`, from: a, to: b })))
    const routes = routeOverlay(pv, links)
    expect(JSON.stringify([...pv.nodes])).toBe(before)
    expect(routes.size).toBe(links.length)
    for (const l of links) {
      const pts = routes.get(l.id)!.points
      pts.slice(1).forEach((p, i) => expect(Math.abs(p.x - pts[i].x) < 0.5 || Math.abs(p.y - pts[i].y) < 0.5).toBe(true))
      const onEdge = (p: { x: number; y: number }, b: Box) =>
        (Math.abs(p.y - b.y) < 0.5 || Math.abs(p.y - b.y - b.h) < 0.5 || Math.abs(p.x - b.x) < 0.5 || Math.abs(p.x - b.x - b.w) < 0.5) &&
        p.x >= b.x - 0.5 &&
        p.x <= b.x + b.w + 0.5 &&
        p.y >= b.y - 0.5 &&
        p.y <= b.y + b.h + 0.5
      expect(onEdge(pts[0], pv.nodes.get(l.from)!)).toBe(true)
      expect(onEdge(pts.at(-1)!, pv.nodes.get(l.to)!)).toBe(true)
      for (const [id, b] of pv.nodes) pts.slice(2, -1).forEach((p, i) => (id === l.from || id === l.to ? null : expect(crosses(pts[i + 1], p, b)).toBe(false)))
    }
    expect(routeOverlay(pv, [...links].reverse())).toBe(routes)
  })

  it('两端不在本层的线不走；没有线时为空', async () => {
    const pv = await layoutView(view)
    expect(routeOverlay(pv, [{ id: 'x', from: 'nope', to: inner[0] }]).size).toBe(0)
    expect(routeOverlay(pv, []).size).toBe(0)
  })
})

describe('L58 框外芯片按层序方位', () => {
  const base = projectLevel(index, 'infra', { showBoundaries: true })
  const chip = (id: string, side: 'above' | 'same' | 'below'): ViewNode =>
    ({ id: `boundary:${id}`, moduleId: id, role: 'boundary', hasChildren: false, side }) as ViewNode
  // 本排最右的一个（同层从右来时端口在它的右边；不是最右的改走底边，不横穿兄弟）
  const inner = rowsFor(base, null)[0].members.at(-1)!
  const edge = (from: string, to: string) => ({
    id: `${from}->${to}:calls`,
    kind: 'direct' as const,
    from,
    to,
    type: 'calls' as const,
    relationIds: ['r'],
    mode: 'sync' as const,
  })
  const view: LevelView = {
    ...base,
    nodes: [...base.nodes.filter(n => n.role !== 'boundary'), chip('up1', 'above'), chip('same1', 'same'), chip('same2', 'same'), chip('down1', 'below')],
    edges: [
      ...base.edges.filter(e => !e.from.startsWith('boundary:') && !e.to.startsWith('boundary:')),
      edge('boundary:up1', inner),
      edge(inner, 'boundary:same1'),
      edge(inner, 'boundary:down1'),
    ],
  }

  it('上层在父模块框上方、同层在右侧一列、下层在下方；参与者在系统框左侧；系统框包住全部芯片', async () => {
    const pv = await layoutView(view)
    const pf = pv.parentFrame!
    const f = pv.frame!
    const b = (id: string) => pv.nodes.get(`boundary:${id}`)!
    expect(b('up1').y + b('up1').h).toBeLessThan(pf.y)
    expect(b('down1').y).toBeGreaterThan(pf.y + pf.h)
    for (const id of ['same1', 'same2']) {
      expect(b(id).x).toBeGreaterThan(pf.x + pf.w)
      expect(b(id).y).toBeGreaterThanOrEqual(pf.y - b(id).h)
    }
    expect(b('same1').x).toBe(b('same2').x)
    for (const id of ['up1', 'same1', 'same2', 'down1'])
      expect(b(id).x >= f.x && b(id).y >= f.y && b(id).x + b(id).w <= f.x + f.w && b(id).y + b(id).h <= f.y + f.h).toBe(true)
    for (const a of view.nodes.filter(n => n.role === 'actor')) expect(pv.nodes.get(a.id)!.x + pv.nodes.get(a.id)!.w).toBeLessThan(f.x)
  })

  it('选中一跳时线沿自然方向：上层从上来（进内部节点顶边）、同层从右来（内部节点右边）、下层从下（内部节点底边）', async () => {
    const pv = await layoutView(view, { bandColumns: 8 })
    const n = pv.nodes.get(inner)!
    const r = (from: string, to: string) =>
      edgeRoute(
        pv,
        view.edges.find(e => e.from === from && e.to === to)!,
      )!.points
    expect(r('boundary:up1', inner).at(-1)!.y).toBeCloseTo(n.y)
    expect(r(inner, 'boundary:same1')[0].x).toBeCloseTo(n.x + n.w)
    expect(r(inner, 'boundary:down1')[0].y).toBeCloseTo(n.y + n.h)
  })

  it('同层芯片的线多于左边放得下的端口时，两头多出来的溢到芯片顶边与底边，端点互不重合（F 合入后复核）', async () => {
    const ids = rowsFor(base, null)[0].members
    const many: LevelView = {
      ...base,
      nodes: [...base.nodes.filter(n => n.role !== 'boundary'), chip('same1', 'same')],
      edges: [
        ...base.edges.filter(e => !e.from.startsWith('boundary:') && !e.to.startsWith('boundary:')),
        ...ids.flatMap(id => [edge(id, 'boundary:same1'), { ...edge(id, 'boundary:same1'), id: `${id}->boundary:same1:queries`, type: 'queries' as const }]),
      ],
    }
    const pv = await layoutView(many)
    const c = pv.nodes.get('boundary:same1')!
    const ends = many.edges.filter(e => e.to === 'boundary:same1').map(e => edgeRoute(pv, e)!.points.at(-1)!)
    expect(ends.length).toBeGreaterThan(Math.floor((c.h - 16) / 10) + 1)
    const sides = new Set(
      ends.map(p => (Math.abs(p.x - c.x) < 0.5 ? 'left' : Math.abs(p.y - c.y) < 0.5 ? 'top' : Math.abs(p.y - c.y - c.h) < 0.5 ? 'bottom' : 'right')),
    )
    expect(sides.has('left')).toBe(true)
    expect(sides.has('top') || sides.has('bottom')).toBe(true)
    for (let i = 0; i < ends.length; i++)
      for (let j = i + 1; j < ends.length; j++) expect(Math.hypot(ends[i].x - ends[j].x, ends[i].y - ends[j].y)).toBeGreaterThanOrEqual(4)
  })
})
