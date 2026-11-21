/**
 * ADR-0091（第二十七轮 2-1、2-2、2-3）：带只代表声明的层——并列的层同一行（L65）；选中按层收束（L68–L72，I5 selectionBundles）：
 * 到别的层 ≥ 2 个模块一束（×N · k 个模块）、只 1 个模块直连（在「+N」里连到「+N」）、同层逐条、框外芯片与参与者按对端逐根；
 * 节点 ×n；回放不收束（画布场景）；对照态取最重的结论；单击一束（b:）散开；悬停一束只描黄成员。
 * 夹具是假数据（03 第 4 节线 B「开工」：A 的接口合入前用本地假索引；层 = 一个模块，st 与 ac 层序相同 = 并列）。
 */
import { describe, expect, it } from 'vitest'
import { loadModel, projectLevel, type RawFile } from '../../src/model'
import { layoutView, rowsFor, bandLines, bandTextBoxes, ROOT_BAND } from '../../src/layout/layout'
import { actorRoutes, bundleFocusOfPair, bundleHead, bundleRoutes, sameBandRoutes, selectionBundles, worstLook } from '../../src/layout/canvas/bundles'
import { canvasScene, withEdgeHover, type CanvasInput, type ContrastLines, type EdgeContrast } from '../../src/layout/canvas'

const MODULES = `
modules:
  - { id: ui, name: 呈现 }
  - { id: ui.a, parent: ui, name: A, role: core }
  - { id: ui.b, parent: ui, name: B, role: core }
  - { id: ui.c, parent: ui, name: C }
  - { id: ui.d, parent: ui, name: D }
  - { id: st, name: 状态 }
  - { id: st.desk, parent: st, name: Desk, role: core }
  - { id: st.rules, parent: st, name: Rules, role: core }
  - { id: st.lay, parent: st, name: Lay, role: core }
  - { id: ac, name: 接入 }
  - { id: ac.x, parent: ac, name: X, role: core }
  - { id: ac.y, parent: ac, name: Y }
  - { id: co, name: 模型 }
  - { id: co.p, parent: co, name: P, role: core }
  - { id: co.q, parent: co, name: Q, role: core }
  - { id: co.r, parent: co, name: R }
relations:
  - { id: r1, from: ui.a, to: st.desk, type: queries }
  - { id: r2, from: ui.b, to: st.desk, type: commands }
  - { id: r3, from: ui.a, to: st.desk, type: commands }
  - { id: r4, from: ui.c, to: st.desk, type: queries }
  - { id: r5, from: st.desk, to: co.p, type: queries }
  - { id: r6, from: st.desk, to: st.rules, type: queries }
  - { id: r7, from: st.desk, to: st.rules, type: commands }
  - { id: r8, from: st.desk, to: ac.y, type: commands }
  - { id: r9, from: user, to: st.desk, type: commands }
  - { id: r10, from: ac.x, to: co.q, type: queries }
  - { id: r11, from: st.lay, to: co.p, type: queries }
`
const STRATA = `
strata:
  sys:
    - { id: ui, name: 呈现层, order: 1, mayDependOn: [st, ac, co], members: [ui] }
    - { id: st, name: 状态层, order: 2, mayDependOn: [co], members: [st] }
    - { id: ac, name: 接入层, order: 2, mayDependOn: [co], members: [ac] }
    - { id: co, name: 模型层, order: 3, mayDependOn: [], members: [co] }
`
const files = (strata = STRATA): RawFile[] =>
  Object.entries({
    'system.yaml': 'system: { id: sys, name: S }',
    'actors.yaml': 'actors:\n  - { id: user, name: 用户, kind: user }\n',
    'modules/all.yaml': MODULES,
    'intent/strata.yaml': strata,
  }).map(([path, text]) => ({ path, text }))

const { index } = loadModel(files())
const view = projectLevel(index, 'sys')

describe('L65 并列的层同一行', () => {
  it('层序相同的带同一行，行内按声明次序；rowsFor 的 line / bands 一致', () => {
    expect(bandLines(view.bands!)).toEqual([['ui'], ['st', 'ac'], ['co']])
    const rows = rowsFor(view, null)
    expect(rows.map(r => [r.id, r.line, r.bands])).toEqual([
      ['ui', 0, ['ui']],
      ['st', 1, ['st', 'ac']],
      ['ac', 1, ['st', 'ac']],
      ['co', 2, ['co']],
    ])
    // L67：单成员的带（层模块）不可拖
    expect(rows.every(r => !r.draggable)).toBe(true)
  })

  it('布局：并列的两条带同高、同 y、左右并排不重叠，合起来与单独一行的带同宽；带里的模块在各自带的横向范围里', async () => {
    const pv = await layoutView(view, { bandColumns: 5 })
    const [ui, st, ac, co] = ['ui', 'st', 'ac', 'co'].map(id => pv.nodes.get(id)!)
    expect(st.y).toBe(ac.y)
    expect(st.h).toBe(ac.h)
    expect(st.x + st.w).toBeLessThan(ac.x)
    expect(ac.x + ac.w).toBeCloseTo(ui.x + ui.w, 5)
    expect(co.w).toBe(ui.w)
    expect(st.y).toBeGreaterThanOrEqual(ui.y + ui.h + ROOT_BAND.gap)
    expect(co.y).toBeGreaterThanOrEqual(st.y + st.h + ROOT_BAND.gap)
    for (const [band, kids] of [
      [st, ['st.desk', 'st.rules', 'st.lay']],
      [ac, ['ac.x']],
    ] as const)
      for (const k of kids) {
        const b = pv.nodes.get(k)!
        expect(b.x).toBeGreaterThanOrEqual(band.x)
        expect(b.x + b.w).toBeLessThanOrEqual(band.x + band.w)
      }
  })

  it('同一行两条并列带之间的线横穿间距（不进右侧通道）', async () => {
    const strata = STRATA
    const { index: ix } = loadModel(
      files(strata).map(f => (f.path === 'modules/all.yaml' ? { ...f, text: f.text + '  - { id: r12, from: st.rules, to: ac.x, type: commands }\n' } : f)),
    )
    const pv = await layoutView(projectLevel(ix, 'sys'), { bandColumns: 5 })
    const e = [...pv.view.edges].find(x => x.from === 'st' && x.to === 'ac')!
    const r = pv.edges.get(e.id)!
    const st = pv.nodes.get('st')!
    const ac = pv.nodes.get('ac')!
    expect(r.points).toHaveLength(2)
    expect(r.points[0].x).toBeCloseTo(st.x + st.w, 5)
    expect(r.points[1].x).toBeCloseTo(ac.x, 5)
    expect(r.points[0].y).toBe(r.points[1].y)
  })
})

describe('I5 selectionBundles：2-2 表的五种情形', () => {
  it('到别的层 ≥ 2 个模块收一束；1 个模块直连（在「+N」里连「+N」）；同层逐条；参与者逐根；×n 两个方向合计', async () => {
    const pv = await layoutView(view, { bandColumns: 5 })
    const s = selectionBundles(index, pv, 'st.desk', 'claim')
    const row = (id: string) => s.bundles.find(b => b.id === id)!
    // 呈现层：A（2 条）、B（1 条）、C（折在「+N」里，1 条）——3 个模块，一束到带
    expect(row('pair:ui=>st.desk')).toMatchObject({ peer: 'ui', peerKind: 'band', dir: 'in', count: 4, modules: 3, collapsed: true })
    expect(row('pair:ui=>st.desk').members).toEqual(
      expect.arrayContaining([
        { node: 'ui.a', count: 2 },
        { node: 'ui.b', count: 1 },
        { node: 'more:ui', count: 1 },
      ]),
    )
    expect(bundleHead(row('pair:ui=>st.desk'))).toBe('×4 · 3 个模块')
    // 模型层只有 P 一个模块：直连 P，不写数
    expect(row('pair:st.desk=>co.p')).toMatchObject({ peerKind: 'module', collapsed: false, count: 1, modules: 1 })
    expect(bundleHead(row('pair:st.desk=>co.p'))).toBe('')
    // 并列的接入层只有 Y（折在「+N」里）：连到「+N」
    expect(row('pair:st.desk=>more:ac')).toMatchObject({ peerKind: 'more', collapsed: false })
    // 同层：逐条到 Rules
    expect(row('pair:st.desk=>st.rules')).toMatchObject({ peerKind: 'module', collapsed: false, count: 2 })
    // 参与者
    expect(row('pair:user=>st.desk')).toMatchObject({ peerKind: 'actor', dir: 'in', count: 1 })
    expect(s.bundles).toHaveLength(5)
    expect(Object.fromEntries(s.nodeCounts)).toEqual({ 'ui.a': 2, 'ui.b': 1, 'more:ui': 1, 'co.p': 1, 'more:ac': 1, 'st.rules': 2 })
    expect(s.expanded).toBeNull()
  })

  it('选中一束（b:）散开成逐条线（focus ↔ 每个成员节点）；聚焦端取带内模块那一端', async () => {
    const pv = await layoutView(view, { bandColumns: 5 })
    expect(bundleFocusOfPair(view, 'ui=>st.desk')).toBe('st.desk')
    const s = selectionBundles(index, pv, 'st.desk', 'claim', { selected: 'ui=>st.desk' })
    expect(s.expanded?.bundle).toBe('pair:ui=>st.desk')
    expect(s.expanded!.edges.map(e => [e.from, e.to, e.relationIds])).toEqual(
      expect.arrayContaining([
        ['ui.a', 'st.desk', ['r1', 'r3']],
        ['ui.b', 'st.desk', ['r2']],
        ['more:ui', 'st.desk', ['r4']],
      ]),
    )
  })

  it('没分层的层次、不是带内模块的聚焦：不收束', async () => {
    const flat = projectLevel(index, 'st')
    const pv = await layoutView(flat, {}, null)
    expect(selectionBundles(index, pv, 'st.desk', 'claim').bundles).toEqual([])
    const pv2 = await layoutView(view, { bandColumns: 5 })
    expect(selectionBundles(index, pv2, 'ui', 'claim').bundles).toEqual([])
  })

  it('审核 M2：对照态一束的结论取自模块对模块的线——同一条带里别的模块的违规（只在带对带边上）不挂到本束', async () => {
    const pv = await layoutView(view, { bandColumns: 5 })
    const c = (o: Partial<EdgeContrast>): EdgeContrast => ({
      look: 'quiet',
      total: 1,
      none: 0,
      partial: 0,
      unjudged: 0,
      moduleLevel: 0,
      external: 0,
      violations: 0,
      knownViolations: 0,
      undescribed: 0,
      place: null,
      own: { none: 0, partial: 0, unjudged: 0 },
      deps: [],
      ...o,
    })
    const band = view.edges.find(e => e.from === 'st' && e.to === 'co')!
    const core = view.coreEdges!.find(e => e.from === 'st.desk' && e.to === 'co.p')!
    expect(band.relationIds).toEqual(expect.arrayContaining(['r5', 'r11']))
    const contrast = {
      edges: new Map([
        [band.id, c({ look: 'diff', violations: 1, total: 2 })],
        [core.id, c({})],
      ]),
      deps: [],
      chips: new Map(),
      inner: new Map(),
    } as ContrastLines
    const s = selectionBundles(index, pv, 'st.desk', 'contrast', { contrast })
    expect(s.bundles.find(b => b.id === 'pair:st.desk=>co.p')!.worst).toBe('ok')
    // 反过来：模块对模块的那条线有违规，本束挂违规
    const bad = { ...contrast, edges: new Map([[core.id, c({ look: 'diff', violations: 1 })]]) } as ContrastLines
    expect(selectionBundles(index, pv, 'st.desk', 'contrast', { contrast: bad }).bundles.find(b => b.id === 'pair:st.desk=>co.p')!.worst).toBe('violation')
  })

  it('审核 M3：单击进来的线（b:<对端>=><选中>，dir in）沿用选中的模块作聚焦，不跳到对端；没有上一次聚焦（刷新还原）时取 from', async () => {
    const { index: ix } = loadModel(
      files().map(f => (f.path === 'modules/all.yaml' ? { ...f, text: f.text + '  - { id: r30, from: st.rules, to: st.desk, type: notifies }\n' } : f)),
    )
    const v = projectLevel(ix, 'sys')
    expect(bundleFocusOfPair(v, 'st.rules=>st.desk', 'st.desk')).toBe('st.desk')
    expect(bundleFocusOfPair(v, 'st.rules=>st.desk', null)).toBe('st.rules')
    const pv = await layoutView(v, { bandColumns: 5 })
    const inn = selectionBundles(ix, pv, 'st.desk', 'claim').bundles.find(b => b.id === 'pair:st.rules=>st.desk')!
    expect(inn).toMatchObject({ dir: 'in', focus: 'st.desk', peer: 'st.rules' })
    const base = {
      positioned: pv,
      index: ix,
      stage: null,
      scenarioView: null,
      emphasis: null,
      participants: new Map(),
      mode: 'show' as const,
      reveal: [],
      diff: null,
      fileHits: null,
      branchPointId: null,
      hover: null,
    }
    const sc = canvasScene({ ...base, selection: { kind: 'pair', id: 'st.rules=>st.desk' }, bundleFocus: 'st.desk' })
    const ids = sc.edges.map(e => e.id)
    // 聚焦仍是 Desk：它的其余束照画（呈现层那一束、到 co.p 的单根）
    expect(ids).toEqual(expect.arrayContaining(['pair:ui=>st.desk', 'pair:st.desk=>co.p', 'pair:st.rules=>st.desk']))
    expect(sc.edges.find(e => e.id === 'pair:st.rules=>st.desk')!.data.selected).toBe(true)
  })

  it('L71：对照态一束的样子取成员里最重的结论；违规挂违规徽标', () => {
    expect(worstLook('violation')).toEqual({ look: 'diff', violation: 'new' })
    expect(worstLook('none').look).toBe('hollow')
    expect(worstLook('ok').look).toBe('quiet')
  })
})

describe('L72 束的走线：直达相邻层、隔行沿框内侧左沿绕开中间的层（D4）', () => {
  it('相邻层的一束竖直落在带边上；隔一行的绕到框内侧左沿，不穿过中间行的任何节点', async () => {
    const { index: ix } = loadModel(
      files().map(f =>
        f.path === 'modules/all.yaml'
          ? { ...f, text: f.text + '  - { id: r13, from: ui.a, to: co.p, type: queries }\n  - { id: r14, from: ui.b, to: co.q, type: queries }\n' }
          : f,
      ),
    )
    const v = projectLevel(ix, 'sys')
    const pv = await layoutView(v, { bandColumns: 5 })
    const s = selectionBundles(ix, pv, 'st.desk', 'claim')
    const up = s.bundles.find(b => b.id === 'pair:ui=>st.desk')!
    const routes = bundleRoutes(pv, [up])
    const pts = routes.get(up.id)!.points
    const ui = pv.nodes.get('ui')!
    // 方向：从呈现层（带的底边）到 Desk（顶边）；Desk 在带头文字区底下，先在块与带头之间横移到文字区外再竖直上去（D3，线不压带的文字）
    const desk = pv.nodes.get('st.desk')!
    expect(pts[0].y).toBeCloseTo(ui.y + ui.h, 5)
    expect(pts.at(-1)!.y).toBeCloseTo(desk.y, 5)
    for (let i = 1; i < pts.length; i++) expect(pts[i].x === pts[i - 1].x || pts[i].y === pts[i - 1].y).toBe(true)
    const st = pv.nodes.get('st')!
    const title = bandTextBoxes(st, true, true)[0]
    for (let i = 1; i < pts.length; i++) {
      const [p, q] = [pts[i - 1], pts[i]]
      const hit =
        Math.max(p.x, q.x) >= title.x && Math.min(p.x, q.x) <= title.x + title.w && Math.max(p.y, q.y) >= title.y && Math.min(p.y, q.y) <= title.y + title.h
      expect(hit, `段 ${i} 压到带头文字`).toBe(false)
    }
    // 从呈现层的 A 选中：到模型层的一束隔着并列的那一行，走左沿
    const s2 = selectionBundles(ix, pv, 'ui.a', 'claim')
    const down = s2.bundles.find(b => b.peer === 'co.p')!
    const r2 = bundleRoutes(pv, [down]).get(down.id)!.points
    expect(r2.length).toBeGreaterThanOrEqual(6)
    const frame = pv.parentFrame!
    const corridor = Math.min(...r2.map(p => p.x))
    expect(corridor).toBeLessThan(Math.min(pv.nodes.get('st')!.x, pv.nodes.get('ac')!.x))
    expect(corridor).toBeGreaterThan(frame.x)
    const middle = ['st', 'ac', 'st.desk', 'st.rules', 'st.lay', 'ac.x'].map(id => pv.nodes.get(id)!)
    for (let i = 1; i < r2.length; i++) {
      const [p, q] = [r2[i - 1], r2[i]]
      for (const b of middle) {
        const crossesX = Math.max(p.x, q.x) > b.x && Math.min(p.x, q.x) < b.x + b.w
        const crossesY = Math.max(p.y, q.y) > b.y && Math.min(p.y, q.y) < b.y + b.h
        expect(crossesX && crossesY, `段 ${i} 穿过 ${JSON.stringify(b)}`).toBe(false)
      }
    }
  })
})

describe('画布场景：收束、×n、回放不收束、悬停描黄', () => {
  const base = async (over: Partial<CanvasInput> = {}): Promise<CanvasInput> => ({
    positioned: await layoutView(view, { bandColumns: 5 }),
    index,
    stage: null,
    scenarioView: null,
    emphasis: null,
    participants: new Map(),
    mode: 'show',
    reveal: [],
    diff: null,
    fileHits: null,
    branchPointId: null,
    selection: { kind: 'module', id: 'st.desk' },
    hover: null,
    ...over,
  })

  it('选中 Desk：画出 5 根（一束 + 4 根单根），核心跨层边不再逐条画；节点 ×n、收束的带里相关模块亮起', async () => {
    const sc = canvasScene(await base())
    const ids = sc.edges.filter(e => e.id.startsWith('pair:') && (e.source === 'st.desk' || e.target === 'st.desk')).map(e => e.id)
    expect(ids.sort()).toEqual(['pair:st.desk=>co.p', 'pair:st.desk=>more:ac', 'pair:st.desk=>st.rules', 'pair:ui=>st.desk', 'pair:user=>st.desk'])
    expect(sc.edges.some(e => e.id.startsWith('core:') && (e.source === 'st.desk' || e.target === 'st.desk'))).toBe(false)
    const bundle = sc.edges.find(e => e.id === 'pair:ui=>st.desk')!
    expect(bundle.data.label).toBe('×4 · 3 个模块')
    expect(bundle.data.bundleCollapsed).toBe(true)
    expect(sc.edges.find(e => e.id === 'pair:st.desk=>st.rules')!.data.label).not.toMatch(/×/)
    const node = (id: string) => sc.nodes.find(n => n.id === id)!
    expect(node('ui.a').data.bundleCount).toBe(2)
    expect(node('ui.a').data.bundleLit).toBe(true)
    expect(node('st.rules').data.bundleCount).toBe(2)
    expect(node('st.rules').data.bundleLit).toBeUndefined()
  })

  it('L70：悬停一束只给成员描黄（bundle-peek），不描带与两端', async () => {
    const sc = canvasScene(await base())
    const { nodes } = withEdgeHover(sc.nodes, sc.edges, 'pair:ui=>st.desk')
    const peek = nodes.filter(n => n.class?.includes('bundle-peek')).map(n => n.id)
    expect(peek.sort()).toEqual(['more:ui', 'ui.a', 'ui.b'])
    expect(nodes.some(n => n.class?.includes('edge-end'))).toBe(false)
  })

  it('单击一束（b:）：这一束散成逐条线、第一根写「· 已散开」，其余的束照画', async () => {
    const sc = canvasScene(await base({ selection: { kind: 'pair', id: 'ui=>st.desk' } }))
    const ids = sc.edges.filter(e => e.id.startsWith('pair:') && (e.source === 'st.desk' || e.target === 'st.desk')).map(e => e.id)
    expect(ids).not.toContain('pair:ui=>st.desk')
    expect(ids).toEqual(expect.arrayContaining(['pair:ui.a=>st.desk', 'pair:ui.b=>st.desk', 'pair:more:ui=>st.desk', 'pair:st.desk=>co.p']))
    const spread = sc.edges.filter(e => ['pair:ui.a=>st.desk', 'pair:ui.b=>st.desk', 'pair:more:ui=>st.desk'].includes(e.id))
    expect(spread.filter(e => e.data.label?.includes('已散开'))).toHaveLength(1)
    expect(sc.nodes.find(n => n.id === 'st.desk')!.data.dim).toBe(false)
  })
})

describe('L72 补充：带内换排与并列右带的参与者', () => {
  const extra = (mods: string, rels = '') =>
    loadModel(files().map(f => (f.path === 'modules/all.yaml' ? { ...f, text: f.text.replace('relations:\n', `${mods}relations:\n`) + rels } : f))).index
  const crosses = (pts: readonly { x: number; y: number }[], boxes: readonly { x: number; y: number; w: number; h: number }[]) =>
    pts.slice(1).some((q, i) => {
      const p = pts[i]
      return boxes.some(
        b => Math.max(p.x, q.x) > b.x + 0.5 && Math.min(p.x, q.x) < b.x + b.w - 0.5 && Math.max(p.y, q.y) > b.y + 0.5 && Math.min(p.y, q.y) < b.y + b.h - 0.5,
      )
    })

  it('同一条带里换了排（「+N」排到第二排）：在两排之间的缝里走，不穿过别的块', async () => {
    const ix = extra(
      '  - { id: st.h1, parent: st, name: H1 }\n  - { id: st.h2, parent: st, name: H2 }\n',
      '  - { id: r20, from: st.rules, to: st.h1, type: queries }\n',
    )
    const pv = await layoutView(projectLevel(ix, 'sys'), { bandColumns: 3 })
    const s = selectionBundles(ix, pv, 'st.rules', 'claim')
    const b = s.bundles.find(x => x.peer === 'more:st')!
    expect(b).toBeDefined()
    expect(pv.nodes.get('more:st')!.y).toBeGreaterThan(pv.nodes.get('st.rules')!.y)
    const r = sameBandRoutes(pv, [b]).get(b.id)!
    const others = ['st.desk', 'st.lay'].map(id => pv.nodes.get(id)!)
    expect(crosses(r.points, others)).toBe(false)
  })

  it('左侧参与者到并列的右边那条带：不横穿左边的带，从上方的空隙进', async () => {
    const ix = extra('')
    const v = projectLevel(ix, 'sys')
    const pv = await layoutView(v, { bandColumns: 5 })
    const lines = [{ id: 'pair:user=>ac.x', from: 'user', to: 'ac.x', focus: 'ac.x', peer: 'user' }]
    const r = actorRoutes(pv, lines).get('pair:user=>ac.x')
    // 夹具里 user 只连 Desk；直接给一根假想的线验证走线
    expect(r).toBeDefined()
    const st = ['st', 'st.desk', 'st.rules', 'st.lay'].map(id => pv.nodes.get(id)!)
    expect(crosses(r!.points, st)).toBe(false)
    expect(r!.points[r!.points.length - 1].y).toBeCloseTo(pv.nodes.get('ac.x')!.y, 5)
  })
})

describe('审核 S3（4-4 的画布侧）：冻结快照 2026-11-20 上根层选中 DeskState 的收束数', () => {
  it('上一束 ×85 · 15 个模块、下一束 ×39 · 13 个模块、接入层一根到「+N」、同层两根 ×12 / ×8；束的条数等于描述里直接数的关系', async () => {
    const { frozenProject } = await import('./clarity/frozen')
    const { index: ix } = frozenProject('h5p-arch-desk')
    const pv = await layoutView(projectLevel(ix, ix.rootId), { bandColumns: 7, area: { w: 700, h: 660 } })
    const s = selectionBundles(ix, pv, 'state.desk', 'claim')
    expect(s.bundles.map(b => [b.id, b.count, b.modules, b.collapsed])).toEqual([
      ['pair:present=>state.desk', 85, 15, true],
      ['pair:state.desk=>more:access', 1, 1, false],
      ['pair:state.desk=>model', 39, 13, true],
      ['pair:state.desk=>state.layout', 8, 1, false],
      ['pair:state.desk=>state.transition', 12, 1, false],
    ])
    const under = (m: string, p: string) => m === p || !!ix.pathOf.get(m)?.includes(p)
    expect(ix.model.relations.filter(r => under(r.from, 'present') && under(r.to, 'state.desk')).length).toBe(85)
    expect(ix.model.relations.filter(r => under(r.from, 'state.desk') && under(r.to, 'model')).length).toBe(39)
  }, 60_000) // 冻结快照整项目载入与布局，全量并发下会超 20s
})
