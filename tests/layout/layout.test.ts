import { describe, expect, it } from 'vitest'
import { loadModel, projectLevel } from '../../src/model'
import type { Box } from '../../src/layout/geometry'
import {
  BAND,
  ROOT_BAND,
  bandColumnsFor,
  PARALLEL_GAP,
  cacheKey,
  edgeRoute,
  isBoundaryEdge,
  isOutsideEdge,
  outsideRoutes,
  compassOf,
  LAYOUT_VERSION,
  contentBounds,
  edgeLabel,
  edgeWeight,
  layoutLayered,
  layoutView,
  moreChipId,
  parallelOffsets,
  spreadEnds,
  type EdgeRoute,
  gapHeight,
  gapTracks,
  portFor,
  rowsFor,
} from '../../src/layout/layout'
import type { LevelView, ViewEdge } from '../../src/model'
import { sampleFiles, scenarioFiles } from '../fixtures/sample'

const { index } = loadModel(sampleFiles())

describe('layoutLayered · 分层总览', () => {
  const view = projectLevel(index, 'sys')
  const pv = layoutLayered(view)

  it('O7（第二十六轮「密度」修订）：列数随画布宽度，至少 3、至多 maxColumns，只决定每行放几个；带宽随内容（不按画布铺满）；缓存按列数区分', () => {
    expect(bandColumnsFor(400)).toBe(3)
    expect(bandColumnsFor(10_000)).toBe(BAND.maxColumns)
    // 原型 1 号：760 px 宽的画布（减去框留白与两侧栏）一行放 6 块，DeskState 的 5 块一行放下
    expect(bandColumnsFor(760)).toBe(6)
    const narrow = layoutLayered(view, { bandColumns: 3 }).nodes.get('infra')!
    const wide = layoutLayered(view, { bandColumns: 8 }).nodes.get('infra')!
    expect(wide.w).toBeGreaterThanOrEqual(narrow.w)
    expect(wide.h).toBeLessThanOrEqual(narrow.h)
    expect(cacheKey(view, { bandColumns: 3 })).not.toBe(cacheKey(view, { bandColumns: 8 }))
  })

  it('O6：展开的层的占位块变为「收起」，仍占一个位置', () => {
    const v = projectLevel(index, 'sys', { showBoundaries: true, expandedBands: ['app'] })
    expect(layoutLayered(v).nodes.has(moreChipId('app'))).toBe(true)
  })

  it('带按层序自上而下排列，等宽且互不重叠', () => {
    const bands = ['infra', 'app', 'domain'].map(id => pv.nodes.get(id)!)
    expect(new Set(bands.map(b => b.w)).size).toBe(1)
    // 样例的 sys 是根层：带名一行在上沿的根层带（原型 13 号）
    for (let i = 1; i < bands.length; i++) expect(bands[i].y).toBeGreaterThanOrEqual(bands[i - 1].y + bands[i - 1].h + ROOT_BAND.gap)
  })

  it('核心模块与 +N 占位块落在所属带的中栏内', () => {
    for (const band of view.bands!) {
      const b = pv.nodes.get(band.layerId)!
      const chips = [...band.coreModuleIds, ...(band.hiddenCount ? [moreChipId(band.layerId)] : [])].map(id => pv.nodes.get(id)!)
      for (const c of chips) {
        expect(c.x).toBeGreaterThanOrEqual(ROOT_BAND.left)
        expect(c.x + c.w).toBeLessThanOrEqual(b.w - ROOT_BAND.right)
        // 根层：块在带名一行之下
        expect(c.y).toBeGreaterThanOrEqual(b.y + ROOT_BAND.head)
        expect(c.y + c.h).toBeLessThanOrEqual(b.y + b.h)
      }
    }
  })

  it('相邻层之间是竖直线段，跨层的边走右侧通道', () => {
    const adjacent = pv.edges.get('infra->app:calls')!
    expect(adjacent.points).toHaveLength(2)
    expect(adjacent.points[0].x).toBe(adjacent.points[1].x)
    const skip = pv.edges.get('infra->domain:queries')!
    expect(skip.points).toHaveLength(4)
    expect(skip.points[1].x).toBeGreaterThan(pv.nodes.get('infra')!.w)
  })

  it('O3a：带右边的端口统一分配——通道边与参与者的边上半进、下半出，同一条带上互不重叠', async () => {
    const { index: idx } = loadModel(scenarioFiles())
    const back: ViewEdge = { id: 'domain->infra:notifies', kind: 'direct', from: 'domain', to: 'infra', type: 'notifies', relationIds: ['x'], mode: 'async' }
    const extra = (v: ReturnType<typeof projectLevel>) => ({
      ...v,
      edges: [...v.edges, back, { ...back, id: 'domain->infra:streams', type: 'streams' as const }],
    })
    for (const v of [extra(view), extra(projectLevel(idx, 'sys'))]) {
      const p = layoutLayered(v)
      const ids = new Set(v.bands!.map(b => b.layerId))
      const ys = new Map<string, number[]>()
      let ins = 0
      let outs = 0
      for (const e of v.edges) {
        const r = p.edges.get(e.id)
        if (!r) continue
        const ends = [
          [e.from, r.points[0], 'out'],
          [e.to, r.points[r.points.length - 1], 'in'],
        ] as const
        for (const [id, pt, end] of ends) {
          const b = p.nodes.get(id)!
          if (!ids.has(id) || pt.x !== b.x + b.w) continue
          if (end === 'in') {
            ins++
            expect(pt.y).toBeGreaterThan(b.y)
            expect(pt.y).toBeLessThan(b.y + b.h / 2)
          } else {
            outs++
            expect(pt.y).toBeGreaterThan(b.y + b.h / 2)
            expect(pt.y).toBeLessThan(b.y + b.h)
          }
          ys.set(id, [...(ys.get(id) ?? []), pt.y])
        }
      }
      expect(ins).toBeGreaterThan(0)
      expect(outs).toBeGreaterThan(0)
      for (const list of ys.values()) expect(new Set(list).size).toBe(list.length)
    }
    // 对端在下方的按车道由外到内自上而下：infra 的两条进边来自下方的 domain，外道那条在上
    const p = layoutLayered(extra(view))
    const lane = (id: string) => p.edges.get(id)!.points[1].x
    const yIn = (id: string) => p.edges.get(id)!.points.at(-1)!.y
    const [a, b] = ['domain->infra:notifies', 'domain->infra:streams'].sort((x, y) => lane(x) - lane(y))
    expect(yIn(a)).toBeGreaterThan(yIn(b))
  })

  it('O3b：核心跨层边朝对端取顶边或底边，左半进、右半出，半边内按对端横向位置排；跨多层的走核心车道、不穿过中间的带', () => {
    const { index: idx } = loadModel(scenarioFiles())
    const base = projectLevel(idx, 'sys')
    const mk = (id: string, type: ViewEdge['type']): ViewEdge => {
      const [from, to] = id.split(':')[0].split('->')
      return { id, kind: 'direct', from, to, type, relationIds: ['x'], mode: 'sync' }
    }
    const added = [
      mk('domain.services->infra.player:notifies', 'notifies'),
      mk('infra.framework->domain.services:calls', 'calls'),
      mk('app.solution->infra.player:notifies', 'notifies'),
    ]
    const v = { ...base, coreEdges: [...(base.coreEdges ?? []), ...added] }
    const p = layoutLayered(v)
    const box = (id: string) => p.nodes.get(id)!
    // 同一节点同一侧有进有出时左半进、右半出；只有一种时用整条边（L31）
    const sideKey = (id: string, y: number) => `${id}|${y}`
    const ins = new Set(v.coreEdges.flatMap(e => [sideKey(e.to, p.coreEdges.get(e.id)!.points.at(-1)!.y)]))
    const outs = new Set(v.coreEdges.filter(e => !isOutsideEdge(v, e)).map(e => sideKey(e.from, p.coreEdges.get(e.id)!.points[0].y)))
    for (const e of v.coreEdges) {
      const r = p.coreEdges.get(e.id)!
      const [s, t] = [r.points[0], r.points.at(-1)!]
      if (!isOutsideEdge(v, e)) {
        const a = box(e.from)
        expect([a.y, a.y + a.h]).toContain(s.y)
        if (ins.has(sideKey(e.from, s.y))) expect(s.x).toBeGreaterThan(a.x + a.w / 2)
        else expect(s.x > a.x && s.x < a.x + a.w).toBe(true)
      }
      const b = box(e.to)
      expect([b.y, b.y + b.h]).toContain(t.y)
      if (outs.has(sideKey(e.to, t.y))) expect(t.x).toBeLessThan(b.x + b.w / 2)
      else expect(t.x > b.x && t.x < b.x + b.w).toBe(true)
    }
    // 半边内按对端横向位置：app.solution 顶边的两条进边，infra.player（左）在 infra.framework（右）之左
    const endX = (id: string) => p.coreEdges.get(id)!.points.at(-1)!.x
    expect(endX('infra.player->app.solution:queries')).toBeLessThan(endX('infra.framework->app.solution:calls'))
    // 跨多层：正交折线，横段在带间空隙、竖段在带外；有共同端点的两条不同车道
    const app = box('app')
    const multi = ['domain.services->infra.player:notifies', 'infra.framework->domain.services:calls'].map(id => p.coreEdges.get(id)!)
    for (const r of multi) {
      expect(r.curve).toBeUndefined()
      expect(r.points.slice(1).every((q, i) => q.x === r.points[i].x || q.y === r.points[i].y)).toBe(true)
      r.points.slice(1).forEach((q, i) => {
        const o = r.points[i]
        const crossesApp = Math.max(o.y, q.y) > app.y && Math.min(o.y, q.y) < app.y + app.h && Math.min(o.x, q.x) < app.x + app.w
        expect(crossesApp).toBe(false)
      })
    }
    expect(multi[0].points[2].x).not.toBe(multi[1].points[2].x)
    // 车道常留：框宽含核心车道，与是否悬停无关
    expect(p.parentFrame!.x + p.parentFrame!.w).toBeGreaterThanOrEqual(Math.max(...multi.map(r => r.points[2].x)))
  })

  it('同一空隙里的多条边横向错开', () => {
    const xs = ['infra->app:calls', 'infra->app:queries'].map(id => pv.edges.get(id)!.points[0].x)
    expect(xs[0]).not.toBe(xs[1])
  })

  it('核心跨层边是从上层底部到下层顶部的曲线', () => {
    const e = pv.coreEdges.get('infra.framework->app.solution:calls')!
    expect(e.curve).toBe(true)
    const from = pv.nodes.get('infra.framework')!
    const to = pv.nodes.get('app.solution')!
    expect(e.points[0].y).toBe(from.y + from.h)
    expect(e.points[1].y).toBe(to.y)
  })

  it('外框包含所有节点与右侧通道', () => {
    const b = contentBounds(pv)!
    const lane = pv.edges.get('infra->domain:queries')!.points[1].x
    // 外框含父模块框（留 BAND.framePad，标题在框线上方）
    expect(b.x).toBe(-BAND.framePad)
    expect(b.x + b.w).toBeGreaterThanOrEqual(lane)
  })
})

describe('layoutView', () => {
  it('普通层次用行引擎排布（L55）：节点不重叠、每条边都有走线（边界边按需走线，edgeRoute）', async () => {
    const view = projectLevel(index, 'infra')
    const pv = await layoutView(view)
    const boxes = [...pv.nodes.values()]
    expect(boxes).toHaveLength(view.nodes.length)
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]
        const b = boxes[j]
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
        expect(overlap).toBe(false)
      }
    for (const e of view.edges) expect(edgeRoute(pv, e)!.points.length).toBeGreaterThanOrEqual(2)
  })

  it('同样的视图命中缓存，得到同样的坐标', async () => {
    const a = await layoutView(projectLevel(index, 'infra'))
    const b = await layoutView(projectLevel(index, 'infra'))
    expect([...b.nodes]).toEqual([...a.nodes])
  })

  it('空层次不调用布局', async () => {
    const pv = await layoutView(projectLevel(index, 'infra.mus'))
    expect(pv.nodes.size).toBe(0)
    expect(contentBounds(pv)).toBeNull()
  })

  it('缓存键随节点或边的变化而变化', () => {
    const full = projectLevel(index, 'infra')
    const noBoundary = projectLevel(index, 'infra', { showBoundaries: false })
    expect(cacheKey(full)).not.toBe(cacheKey(noBoundary))
  })
})

describe('边界节点', () => {
  it('普通层次（L4）：边界节点排在内部结构下方同一行、按层次顺序；边界边不参与布局，按需正交绕行、不穿节点、从目标上方进入', async () => {
    const view = projectLevel(index, 'infra', { showBoundaries: true })
    const pv = await layoutView(view)
    const inner = view.nodes.filter(n => n.role !== 'boundary').map(n => pv.nodes.get(n.id)!)
    const bottom = Math.max(...inner.map(b => b.y + b.h))
    const ids = view.nodes.filter(n => n.role === 'boundary').map(n => n.id)
    const boundaries = ids.map(id => pv.nodes.get(id)!)
    expect(boundaries.length).toBe(2)
    for (const b of boundaries) expect(b.y).toBeGreaterThan(bottom)
    expect(new Set(boundaries.map(b => b.y)).size).toBe(1)
    expect([...ids].sort((a, b) => pv.nodes.get(a)!.x - pv.nodes.get(b)!.x)).toEqual(ids)
    for (const e of view.edges.filter(isBoundaryEdge)) {
      expect(pv.edges.has(e.id)).toBe(false)
      const r = edgeRoute(pv, e)!
      expect(r.curve).toBeUndefined()
      expect(edgeRoute(pv, e)).toBe(r)
      r.points.slice(1).forEach((p, i) => expect(p.x === r.points[i].x || p.y === r.points[i].y).toBe(true))
      // L58：进入目标的最后一段朝着对端——进边界芯片（下层）自上而下进它的顶边，从芯片进内部节点自下而上进它的底边
      const [p, q] = r.points.slice(-2)
      const t = pv.nodes.get(e.to)!
      if (e.to.startsWith('boundary:')) {
        expect(q.y).toBe(t.y)
        expect(p.y).toBeLessThan(q.y)
      } else {
        expect(q.y).toBe(t.y + t.h)
        expect(p.y).toBeGreaterThan(q.y)
      }
      // 除进出端口的首尾两段外，不穿过任何节点（含两端自身）；首尾两段不穿过两端以外的节点
      for (const [id, b] of pv.nodes) {
        r.points.slice(1).forEach((p2, i) => {
          if ((id === e.from || id === e.to) && (i === 0 || i === r.points.length - 2)) return
          const a = r.points[i]
          const hit = Math.max(a.x, p2.x) > b.x && Math.min(a.x, p2.x) < b.x + b.w && Math.max(a.y, p2.y) > b.y && Math.min(a.y, p2.y) < b.y + b.h
          expect(hit).toBe(false)
        })
      }
    }
  })
})

describe('方位表示角色、框表示边界（A7、L4）', () => {
  const { index: idx } = loadModel(scenarioFiles())
  const inside = (b: Box, f: Box) => b.x >= f.x && b.y >= f.y && b.x + b.w <= f.x + f.w && b.y + b.h <= f.y + f.h
  const orthogonal = (pts: readonly { x: number; y: number }[]) => pts.slice(1).every((p, i) => p.x === pts[i].x || p.y === pts[i].y)

  it('分层总览：参与者（用户与外部系统）都在系统框左侧（A7 第二十六轮修订：用户在上方作废；右侧只留层间关系线）；参与者的边正交走线，进核心模块时先到空隙里自己的轨道', async () => {
    const view = projectLevel(idx, 'sys')
    const pv = await layoutView(view)
    const f = pv.frame!
    const viewer = pv.nodes.get('actor.viewer')!
    const biz = pv.nodes.get('actor.biz')!
    expect(viewer.x + viewer.w).toBeLessThan(f.x)
    expect(biz.x + biz.w).toBeLessThan(f.x)
    for (const e of view.edges.filter(x => x.from.startsWith('actor'))) {
      const r = pv.edges.get(e.id)!
      expect(r.curve).toBeUndefined()
      expect(orthogonal(r.points)).toBe(true)
    }
    for (const e of (view.coreEdges ?? []).filter(x => x.from === 'actor.biz')) {
      const r = pv.coreEdges.get(e.id)!
      const target = pv.nodes.get(e.to)!
      const [p, q] = r.points.slice(-2)
      expect(q.y).toBe(target.y)
      // 横段不贴着带的边框：在目标带上沿之上至少一个轨道留白（O14）
      const band = [...pv.nodes.entries()].find(([id, b]) => view.bands!.some(x => x.layerId === id) && inside(target, b))![1]
      expect(p.y).toBeLessThanOrEqual(band.y - BAND.trackPad)
    }
  })

  it('普通层次：内部节点在父模块框内；边界节点（没给层序时按下层）在父模块框下方、系统框之内，按层次顺序；参与者都在系统框左侧', async () => {
    const view = projectLevel(idx, 'infra', { showBoundaries: true })
    const pv = await layoutView(view)
    const pf = pv.parentFrame!
    const f = pv.frame!
    for (const n of view.nodes.filter(x => x.role === 'module')) expect(inside(pv.nodes.get(n.id)!, pf)).toBe(true)
    const bs = view.nodes.filter(n => n.role === 'boundary').map(n => n.id)
    expect(bs.length).toBeGreaterThan(0)
    for (const id of bs) {
      const b = pv.nodes.get(id)!
      expect(b.y).toBeGreaterThan(pf.y + pf.h)
      expect(inside(b, f)).toBe(true)
    }
    expect([...bs].sort((a, b) => pv.nodes.get(a)!.x - pv.nodes.get(b)!.x)).toEqual(bs)
    expect(inside(pf, f)).toBe(true)
    const viewer = pv.nodes.get('actor.viewer')!
    const biz = pv.nodes.get('actor.biz')!
    expect(viewer.x + viewer.w).toBeLessThan(f.x)
    expect(biz.x + biz.w).toBeLessThan(f.x)
  })

  it('普通层次：框外元素的边不参与布局，按需正交走线——参与者在左、从右边（朝系统框）进出，内部节点那一端在朝参与者的左边（L58）', async () => {
    const view = projectLevel(idx, 'infra', { showBoundaries: true })
    const pv = await layoutView(view)
    for (const e of view.edges.filter(x => isOutsideEdge(view, x))) {
      expect(pv.edges.has(e.id)).toBe(false)
      const r = edgeRoute(pv, e)!
      expect(orthogonal(r.points)).toBe(true)
    }
    const fromBiz = edgeRoute(
      pv,
      view.edges.find(e => e.from === 'actor.biz')!,
    )!
    const biz = pv.nodes.get('actor.biz')!
    expect(fromBiz.points[0].x).toBe(biz.x + biz.w)
    expect(fromBiz.points[1].x).toBeGreaterThan(biz.x + biz.w)
    const toViewer = view.edges.find(e => e.from === 'actor.viewer')!
    const fromViewer = edgeRoute(pv, toViewer)!
    const viewer = pv.nodes.get('actor.viewer')!
    expect(fromViewer.points[0].x).toBe(viewer.x + viewer.w)
    expect(fromViewer.points.at(-1)!.x).toBe(pv.nodes.get(toViewer.to)!.x)
  })

  it('L11：可见的框外边一起走线、分配轨道——任两条边没有共线且重叠的中间段，标签在各自的线上', async () => {
    const view = projectLevel(idx, 'infra', { showBoundaries: true })
    const pv = await layoutView(view)
    const visible = view.edges.filter(e => isOutsideEdge(view, e))
    const routes = outsideRoutes(pv, visible)
    expect(routes.size).toBe(visible.length)
    const segs = [...routes].flatMap(([id, r]) => r.points.slice(2, -1).map((b, i) => ({ id, a: r.points[i + 1], b })))
    for (const s1 of segs)
      for (const s2 of segs) {
        if (s1.id >= s2.id) continue
        const h = (s: typeof s1) => Math.abs(s.a.y - s.b.y) < 0.5
        if (h(s1) && h(s2) && Math.abs(s1.a.y - s2.a.y) < 0.5) {
          const [l1, r1] = [Math.min(s1.a.x, s1.b.x), Math.max(s1.a.x, s1.b.x)]
          const [l2, r2] = [Math.min(s2.a.x, s2.b.x), Math.max(s2.a.x, s2.b.x)]
          expect(l1 < r2 - 1 && l2 < r1 - 1).toBe(false)
        }
      }
    for (const r of routes.values()) expect(r.label).toBeDefined()
  })

  it('没有框外元素时没有系统框，只有父模块框', async () => {
    const pv = await layoutView(projectLevel(index, 'infra', { showBoundaries: false }))
    expect(pv.frame).toBeUndefined()
    expect(pv.parentFrame).toBeDefined()
  })
})

describe('L10：标签、线宽档、平行边', () => {
  const ve = (id: string, from: string, to: string, n: number, type: ViewEdge['type'] = 'calls'): ViewEdge => ({
    id,
    kind: n > 1 ? 'aggregate' : 'direct',
    from,
    to,
    type,
    relationIds: Array.from({ length: n }, (_, i) => `r${i}`),
    mode: 'sync',
  })

  it('标签只标聚合条数：含多条关系为 ×N，其余为空，不写类型名', () => {
    expect(edgeLabel(ve('a', 'x', 'y', 1))).toBe('')
    expect(edgeLabel(ve('a', 'x', 'y', 3, 'queries'))).toBe('×3')
  })

  it('线宽三档：1 / 2–4 / ≥5', () => {
    expect([1, 2, 4, 5, 12].map(n => edgeWeight(ve('a', 'x', 'y', n)))).toEqual([1, 2, 2, 3, 3])
  })

  it('同一对节点（不论方向）的多条边对称错开，单条为 0', () => {
    const o = parallelOffsets([ve('a', 'x', 'y', 1), ve('b', 'x', 'y', 1, 'queries'), ve('c', 'y', 'x', 1, 'notifies'), ve('d', 'x', 'z', 1)])
    expect([o.get('a'), o.get('b'), o.get('c'), o.get('d')]).toEqual([-PARALLEL_GAP, 0, PARALLEL_GAP, 0])
  })

  it('同一对节点按类型的平行边各自走线、各有端口（行引擎沿边错开）', async () => {
    const { index: idx } = loadModel(sampleFiles({ 'z.yaml': 'relations: [{ id: x1, from: infra.player, to: app.solution, type: calls }]' }))
    const view = projectLevel(idx, 'infra', { showBoundaries: true })
    const pair = view.edges.filter(e => e.from === 'infra.player' && e.to === 'boundary:app')
    expect(pair.map(e => e.type).sort()).toEqual(['calls', 'queries'])
    const inner: LevelView = {
      ...view,
      edges: [ve('p:calls', 'infra.player', 'infra.framework', 1), ve('p:queries', 'infra.player', 'infra.framework', 2, 'queries')],
    }
    const pv = await layoutView(inner)
    const [a, b] = ['p:calls', 'p:queries'].map(id => pv.edges.get(id)!.points)
    const key = (q: { x: number; y: number }) => `${q.x},${q.y}`
    expect(key(a[0])).not.toBe(key(b[0]))
    expect(key(a.at(-1)!)).not.toBe(key(b.at(-1)!))
  })
})

describe('边标签与终点（L10）', () => {
  it('平行边终点重合时沿目标节点边缘错开 PARALLEL_GAP，最后一段保持正交', () => {
    const edges = new Map<string, EdgeRoute>([
      [
        'p:calls',
        {
          points: [
            { x: 0, y: 0 },
            { x: 0, y: 40 },
            { x: 100, y: 40 },
            { x: 100, y: 80 },
          ],
        },
      ],
      [
        'p:queries',
        {
          points: [
            { x: 50, y: 0 },
            { x: 50, y: 30 },
            { x: 100, y: 30 },
            { x: 100, y: 80 },
          ],
        },
      ],
    ])
    const ve = (id: string): ViewEdge => ({ id, kind: 'direct', from: 'a', to: 'b', type: 'calls', relationIds: [], mode: 'sync' })
    spreadEnds([ve('p:calls'), ve('p:queries')], edges)
    const ends = [...edges.values()].map(r => r.points.slice(-2))
    expect(ends.map(([, e]) => e.x)).toEqual([100 - PARALLEL_GAP / 2, 100 + PARALLEL_GAP / 2])
    for (const [p, e] of ends) expect(p.x).toBe(e.x)
  })
})

describe('L11 端口方向（行引擎）', () => {
  const idx = loadModel(scenarioFiles()).index
  const view = projectLevel(idx, 'infra', { showBoundaries: true })

  it('向下的边从源的底边出、进目标的顶边；向上的边从顶边出、进底边；同一排的两端在同一侧；全程正交', async () => {
    const tiers = { tier: Object.fromEntries(rowsFor(view, null)[0].members.map((id, i) => [id, i % 2])), count: 2, groups: [], isolated: [], banded: false }
    const pv = await layoutView(view, {}, tiers)
    let checked = 0
    for (const e of view.edges.filter(x => !isOutsideEdge(view, x))) {
      const r = pv.edges.get(e.id)!
      const a = pv.nodes.get(e.from)!
      const b = pv.nodes.get(e.to)!
      const s0 = r.points[0]
      const t0 = r.points.at(-1)!
      if (b.y > a.y + a.h) {
        expect(s0.y).toBeCloseTo(a.y + a.h)
        expect(t0.y).toBeCloseTo(b.y)
      } else if (a.y > b.y + b.h) {
        expect(s0.y).toBeCloseTo(a.y)
        expect(t0.y).toBeCloseTo(b.y + b.h)
      } else expect([a.y, a.y + a.h].some(y => Math.abs(y - s0.y) < 0.5) && Math.abs(s0.y - a.y) < 0.5 === Math.abs(t0.y - b.y) < 0.5).toBe(true)
      r.points.slice(1).forEach((p, i) => expect(Math.abs(p.x - r.points[i].x) < 0.5 || Math.abs(p.y - r.points[i].y) < 0.5).toBe(true))
      checked++
    }
    expect(checked).toBeGreaterThan(0)
  })

  it('方位：参与者都在 left（A7 第二十六轮修订）、边界节点没给层序时 bottom（L58）、其余 inner', () => {
    const of = (id: string) => compassOf(view.nodes.find(n => n.id === id)!)
    expect(of('actor.viewer')).toBe('left')
    expect(of('actor.biz')).toBe('left')
    expect(compassOf(view.nodes.find(n => n.role === 'boundary')!)).toBe('bottom')
    expect(compassOf(view.nodes.find(n => n.role === 'module')!)).toBe('inner')
  })

  it('布局缓存键带布局算法版本；框外边只在内部节点上占端口也进键（左动右静的排序随之变），它们的走线按布局与可见集另行记忆', () => {
    expect(cacheKey(view)).toContain(LAYOUT_VERSION)
    const innerOnly = { ...view, edges: view.edges.filter(e => !isOutsideEdge(view, e)) }
    expect(cacheKey(innerOnly)).not.toBe(cacheKey(view))
    expect(cacheKey({ ...view })).toBe(cacheKey(view))
  })
})

describe('第十二轮 G1、G2、W（ADR-0039）', () => {
  const { index: idx } = loadModel(scenarioFiles())
  const mk = (id: string): ViewEdge => {
    const [from, to] = id.split(':')[0].split('->')
    return { id, kind: 'direct', from, to, type: 'calls', relationIds: ['x', 'y'], mode: 'sync' }
  }

  it('O14：空隙高度按轨道数撑开、不低于原值；轨道之间一个轨距，最外一条离带边留白', () => {
    expect(gapHeight(0, BAND.gap)).toBe(BAND.gap)
    expect(gapHeight(3, BAND.gap)).toBe(BAND.gap)
    expect(gapHeight(8, BAND.gap)).toBe(7 * BAND.track + 2 * BAND.trackPad)
    const base = projectLevel(idx, 'sys')
    const many = Array.from({ length: 8 }, (_, i) => mk(`infra.framework->domain.services:calls${i}`)).map((e, i) => ({
      ...e,
      from: i % 2 ? 'infra.player' : 'infra.framework',
    }))
    const tall = layoutLayered({ ...base, coreEdges: [...(base.coreEdges ?? []), ...many] })
    const flat = layoutLayered(base)
    const gapOf = (p: ReturnType<typeof layoutLayered>) => p.nodes.get('app')!.y - (p.nodes.get('infra')!.y + p.nodes.get('infra')!.h)
    expect(gapOf(flat)).toBeGreaterThanOrEqual(ROOT_BAND.gap)
    expect(gapOf(tall)).toBeGreaterThan(gapOf(flat))
    // 同时画出的（有共同端点的）横段互相离开至少一个轨距
    const ys = many.filter(e => e.from === 'infra.framework').map(e => tall.coreEdges.get(e.id)!.points[1].y)
    const sorted = [...ys].sort((a, b) => a - b)
    sorted.slice(1).forEach((y, i) => expect(y - sorted[i]).toBeGreaterThanOrEqual(BAND.track - 0.01))
  })

  it('O15：向下离开的核心车道横段内车道在下、向上离开的内车道在上；同车道号的共用一条轨道；框外边的横段在中间', () => {
    const e = (id: string) => ({ ...mk(id), relationIds: ['x'] })
    const items = [
      [
        { key: 'd0', edge: e('a->b:x'), group: 'down' as const, lane: 0, always: false },
        { key: 'd1', edge: e('a->c:x'), group: 'down' as const, lane: 1, always: false },
        { key: 'u0', edge: e('p->q:x'), group: 'up' as const, lane: 0, always: false },
        { key: 'u1', edge: e('p->r:x'), group: 'up' as const, lane: 1, always: false },
        { key: 'u1b', edge: e('s->t:x'), group: 'up' as const, lane: 1, always: false },
        { key: 's', edge: e('z->a:x'), group: 'side' as const, lane: 0, always: true },
      ],
    ]
    const { trackOf, counts } = gapTracks(items)
    const t = (k: string) => trackOf.get(k)!.t
    expect(counts[0]).toBe(5)
    expect(t('u0')).toBeLessThan(t('u1'))
    expect(t('u1')).toBe(t('u1b'))
    expect(t('s')).toBeGreaterThan(t('u1'))
    expect(t('d1')).toBeGreaterThan(t('s'))
    expect(t('d0')).toBeGreaterThan(t('d1'))
  })

  it('O16：分层总览里外部系统在系统框左侧，带与它的边从带的左边进出；右侧只有侧边通道与核心车道', async () => {
    const view = projectLevel(idx, 'sys')
    const pv = await layoutView(view)
    const bandIds = new Set(view.bands!.map(b => b.layerId))
    for (const e of view.edges.filter(x => x.from === 'actor.biz' || x.to === 'actor.biz')) {
      const r = pv.edges.get(e.id)!
      const band = bandIds.has(e.to) ? pv.nodes.get(e.to)! : pv.nodes.get(e.from)!
      const end = bandIds.has(e.to) ? r.points.at(-1)! : r.points[0]
      expect(end.x).toBe(band.x)
    }
    const right = Math.max(...view.bands!.map(b => pv.nodes.get(b.layerId)!.x + pv.nodes.get(b.layerId)!.w))
    for (const n of view.nodes.filter(x => x.role === 'actor')) expect(pv.nodes.get(n.id)!.x).toBeLessThan(right)
  })

  it('L31：同一侧放不下 PARALLEL_GAP 时等分压缩，不在边缘堆成一点；参与者、边界节点用整条边', () => {
    const box = { x: 0, y: 0, w: 176, h: 48 }
    const xs = Array.from({ length: 30 }, (_, i) => portFor(box, 'bottom', 'in', 'DOWN', { i, n: 30 }, undefined, false).x)
    expect(new Set(xs.map(x => Math.round(x * 10))).size).toBe(30)
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(8)
    expect(Math.max(...xs)).toBeLessThanOrEqual(168)
  })
})
