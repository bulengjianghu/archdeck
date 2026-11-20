/**
 * C1、L55、L56（ADR-0081；裁决 43、44）：行的来源（声明的层 / 依赖深度 / 未归层 / 没有 tiers 一行）、带内次序 = 声明顺序、
 * 稳定性（加一个模块其他模块次序不变、换宽度次序不变）、布局输入里没有依赖线（三态切换节点不动）。
 */
import { describe, expect, it } from 'vitest'
import { loadModel, projectLevel, type LevelView, type RawFile } from '../../src/model'
import { ISOLATED_ROW, UNSTRATIFIED_ROW, cacheKey, layoutView, routeOverlay, rowsFor, type LayoutTiers, type PositionedView } from '../../src/layout/layout'

const files = (children: string[], strata?: string): RawFile[] =>
  Object.entries({
    'system.yaml': 'system: { id: sys, name: S }',
    'modules/all.yaml': `
modules:
  - { id: app, name: App }
${children.map(c => `  - { id: app.${c}, name: ${c.toUpperCase()}, parent: app }`).join('\n')}
relations:
  - { id: r1, from: app.a, to: app.b, type: queries }
  - { id: r2, from: app.b, to: app.c, type: commands }
  - { id: r3, from: app.a, to: app.d, type: queries }
`,
    ...(strata ? { 'intent/strata.yaml': strata } : {}),
  }).map(([path, text]) => ({ path, text }))

/** 层 = 一个模块（ADR-0090）：app 下两层 app.top、app.low，各自的子模块都是核心（带内常显），按 low 的给定次序声明；d 与上方带相连 */
const layeredFiles = (low: string[]): RawFile[] =>
  Object.entries({
    'system.yaml': 'system: { id: sys, name: S }',
    'modules/all.yaml': `
modules:
  - { id: app, name: App }
  - { id: app.top, name: Top, parent: app }
  - { id: app.top.y, name: Y, parent: app.top, role: core }
  - { id: app.top.x, name: X, parent: app.top, role: core }
  - { id: app.low, name: Low, parent: app }
${low.map(c => `  - { id: app.low.${c}, name: ${c.toUpperCase()}, parent: app.low, role: core }`).join('\n')}
relations:
  - { id: r1, from: app.top.x, to: app.low.d, type: queries }
`,
    'intent/strata.yaml': `
strata:
  app:
    - { id: top, name: 上, order: 1, mayDependOn: [low], members: [app.top] }
    - { id: low, name: 下, order: 2, mayDependOn: [], members: [app.low] }
`,
  }).map(([path, text]) => ({ path, text }))

const viewOf = (children: string[], strata?: string) => projectLevel(loadModel(files(children, strata)).index, 'app')

/** 行内的阅读顺序：按排（y）再按 x */
const readingOrder = (pv: PositionedView, ids: readonly string[]) =>
  [...ids].sort((p, q) => pv.nodes.get(p)!.y - pv.nodes.get(q)!.y || pv.nodes.get(p)!.x - pv.nodes.get(q)!.x)

describe('C1 rowsFor：行的来源', () => {
  it('tiers 为 null（没有代码事实、也没有基点）：全部内部节点一行，按声明顺序', () => {
    const v = viewOf(['a', 'b', 'c', 'd'])
    expect(rowsFor(v, null)).toEqual([
      { id: UNSTRATIFIED_ROW, kind: 'unstratified', members: ['app.a', 'app.b', 'app.c', 'app.d'], label: '未归层', draggable: false, line: 0, bands: [] },
    ])
  })

  it('按依赖排：一层号一行（kind depth、不可拖、L66 不写「深度 N」）；孤立的一行；tiers 里没有的（草图新加的模块）进「未归层」排最下', () => {
    const v = viewOf(['a', 'b', 'c', 'd', 'e', 'n'])
    const tiers: LayoutTiers = { tier: { 'app.a': 0, 'app.b': 1, 'app.d': 1, 'app.c': 2 }, count: 3, groups: [], isolated: ['app.e'], banded: false }
    const rows = rowsFor(v, tiers)
    expect(rows.map(r => [r.id, r.kind, r.members, r.draggable])).toEqual([
      ['tier:0', 'depth', ['app.a'], false],
      ['tier:1', 'depth', ['app.b', 'app.d'], false],
      ['tier:2', 'depth', ['app.c'], false],
      [ISOLATED_ROW, 'depth', ['app.e'], false],
      [UNSTRATIFIED_ROW, 'unstratified', ['app.n'], false],
    ])
    // L66（ADR-0091）：依赖深度不是分类，行不带文字；line 即自上而下的行号
    expect(rows.map(r => r.label)).toEqual(['', '', '', '', '未归层'])
    expect(rows.map(r => r.line)).toEqual([0, 1, 2, 3, 4])
  })

  it('声明了分层（非根）：一层一条带（层 = 一个模块，ADR-0090），带内是层模块的子模块、按声明顺序；L67：单成员带（层模块）与根层的带不可拖', () => {
    const v = projectLevel(loadModel(layeredFiles(['c', 'b', 'd', 'e'])).index, 'app')
    expect(v.mode).toBe('layered')
    const rows = rowsFor(v, null)
    expect(rows.map(r => [r.id, r.kind, r.members, r.draggable, r.line])).toEqual([
      ['app.top', 'declared', ['app.top.y', 'app.top.x'], false, 0],
      ['app.low', 'declared', ['app.low.c', 'app.low.b', 'app.low.d', 'app.low.e'], false, 1],
    ])
    expect(rows.map(r => r.id)).toEqual(v.bands!.map(b => b.layerId))
    const rootStrata = `
strata:
  sys:
    - { id: app, name: App, order: 1, mayDependOn: [], members: [app] }
`
    const root = projectLevel(loadModel(files(['a', 'b'], rootStrata)).index, 'sys')
    expect(rowsFor(root, null).every(r => r.kind === 'declared' && !r.draggable)).toBe(true)
  })
})

describe('L56 带内次序 = 声明顺序：稳定性', () => {
  const tiersOf = (v: LevelView): LayoutTiers => ({
    tier: Object.fromEntries(v.nodes.filter(n => n.role === 'module').map(n => [n.id, ['app.a', 'app.n'].includes(n.id) ? 0 : 1])),
    count: 2,
    groups: [],
    isolated: [],
    banded: false,
  })

  for (const where of ['末尾', '中间'] as const)
    it(`同一视图在声明${where}加一个模块，其他模块的行内次序不变（行由依赖深度给出、多排换行也一样）`, async () => {
      const base = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
      const more = where === '末尾' ? [...base, 'n'] : ['a', 'b', 'c', 'n', 'd', 'e', 'f', 'g', 'h']
      const v0 = viewOf(base)
      const v1 = viewOf(more)
      for (const tiers of [null, tiersOf(v0)]) {
        const t1 = tiers && tiersOf(v1)
        const p0 = await layoutView(v0, { bandColumns: 3 }, tiers)
        const p1 = await layoutView(v1, { bandColumns: 3 }, t1)
        for (const r of rowsFor(v0, tiers)) {
          const ids = r.members
          expect(readingOrder(p1, ids)).toEqual(readingOrder(p0, ids))
          expect(readingOrder(p0, ids)).toEqual(ids)
        }
      }
    })

  it('同一视图三种 bandColumns（画布宽度）：行内次序不变，只改换行', async () => {
    const v = viewOf(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'])
    const ids = rowsFor(v, null)[0].members
    const orders = await Promise.all([3, 5, 8].map(async c => readingOrder(await layoutView(v, { bandColumns: c }, null), ids)))
    for (const o of orders) expect(o).toEqual(ids)
    const lines = async (c: number) =>
      new Set([...(await layoutView(v, { bandColumns: c }, null)).nodes].filter(([id]) => ids.includes(id)).map(([, b]) => b.y)).size
    expect(await lines(3)).toBe(3)
    expect(await lines(8)).toBe(1)
  })

  it('分层总览（声明的层）同样：带内次序 = 声明顺序，不再按「与上方带相连的边数」重排（O2a 修订）', async () => {
    const v = projectLevel(loadModel(layeredFiles(['c', 'b', 'd', 'e'])).index, 'app')
    for (const c of [3, 5, 8]) {
      const pv = await layoutView(v, { bandColumns: c }, null)
      const low = rowsFor(v, null)[1].members.filter(id => pv.nodes.has(id))
      expect(readingOrder(pv, low)).toEqual(['app.low.c', 'app.low.b', 'app.low.d', 'app.low.e'])
    }
  })
})

describe('C1、L57：布局输入里没有依赖线', () => {
  it('layoutView 只收视图、选项与行；依赖线另行走线（routeOverlay）不改节点；缓存键与依赖线、三态无关', async () => {
    const v = viewOf(['a', 'b', 'c', 'd'])
    const pv = await layoutView(v, {}, null)
    const routes = routeOverlay(pv, [{ id: 'bundle:app.c->app.a', from: 'app.c', to: 'app.a' }])
    expect(routes.has('bundle:app.c->app.a')).toBe(true)
    expect(pv.edges.has('bundle:app.c->app.a')).toBe(false)
    expect(layoutView.length).toBeLessThanOrEqual(3)
    expect(cacheKey(v, {}, null)).toBe(cacheKey({ ...v }, {}, null))
  })
})
