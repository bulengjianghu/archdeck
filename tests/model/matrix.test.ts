/**
 * MX-1–MX-9（第二十六轮 · 线 D，ADR-0084；需求 2-3、1-7b）：矩阵投影。
 * 真实数据读冻结快照（L54）：DeskState、根层、呈现层的矩阵条数与画布聚合数对账；构造的夹具测向上、对照、共变、事实、定位。
 */
import { describe, expect, it } from 'vitest'
import {
  BODY_ID,
  DEFAULT_PROJECT_OPTIONS,
  carriersOf,
  bodyNodeId,
  levelContrast,
  pairId,
  assignFiles,
  boundarySide,
  cellKey,
  governanceReport,
  loadModel,
  matrixLocate,
  matrixProjection,
  matrixTargets,
  projectLevel,
  shortNames,
  type Baseline,
  type Coupling,
  type FileDep,
  type LevelView,
  type MatrixProjection,
} from '@/model'
import { fakeContrast, frozenDesk } from './__fakes__/matrix'
import { frozenSelf } from './governance/contrastFrozen'
import { RULES, setup as governanceSetup } from './governance/helpers'
import { bodyNodeKey, pairKey } from '../../src/state/transition/targets'

/** 画布聚合口径：本层一对视图节点之间的交互条数（L5 各类型的边合计；共用件的边也算） */
function canvasPairs(view: LevelView): Map<string, number> {
  const out = new Map<string, number>()
  for (const e of [...view.edges, ...(view.mode === 'graph' ? (view.shelfEdges ?? []) : [])]) {
    if (e.from === e.to) continue
    const k = `${e.from}|${e.to}`
    out.set(k, (out.get(k) ?? 0) + e.relationIds.length)
  }
  return out
}

/** 把矩阵的格按画布节点合起来（模块实体经 alias 落到带或「+N」；本体不在画布上，不计） */
function matrixPairs(m: MatrixProjection, view: LevelView): Map<string, number> {
  const axes = new Map([...m.rows, ...m.cols].map(a => [a.id, a]))
  const toNode = (id: string) => {
    const a = axes.get(id)!
    return view.alias?.[a.node] ?? a.node
  }
  const out = new Map<string, number>()
  for (const c of m.cells.values()) {
    if (c.row === BODY_ID || c.col === BODY_ID) continue
    const a = toNode(c.row)
    const b = toNode(c.col)
    if (a === b || !c.relations.length) continue
    const k = `${a}|${b}`
    out.set(k, (out.get(k) ?? 0) + c.relations.length)
  }
  return out
}

const sorted = (m: Map<string, number>) => [...m].sort(([a], [b]) => a.localeCompare(b))
const cell = (m: MatrixProjection, row: string, col: string) => m.cells.get(cellKey(row, col))

describe('MX-2 矩阵条数与画布聚合数一致（冻结快照）', () => {
  const { index, report } = frozenDesk()

  it.each([
    ['根层', index.rootId],
    ['呈现层', 'present'],
    ['DeskState', 'state.desk'],
  ])('%s：主张态每一对节点的条数 = 画布聚合边的条数', (_name, level) => {
    const view = projectLevel(index, level)
    const m = matrixProjection(index, view, 'claim', 'auto', null, report)
    expect(sorted(matrixPairs(m, view))).toEqual(sorted(canvasPairs(view)))
  })

  it.each([index.rootId, 'present', 'state.desk'])('%s：模块粒度合回画布节点也对得上', level => {
    const view = projectLevel(index, level)
    const m = matrixProjection(index, view, 'claim', 'module', null, report)
    expect(m.summary).toBe('module')
    if (level === index.rootId) return // 根层的模块粒度是层下的模块，层内的交互在画布上是「层内 N」
    expect(sorted(matrixPairs(m, view))).toEqual(sorted(canvasPairs(view)))
  })

  it('行合计 = 出、列合计 = 入、右下总数 = 全部格之和', () => {
    const view = projectLevel(index, 'state.desk')
    const m = matrixProjection(index, view, 'claim', 'auto', null, report)
    const cells = [...m.cells.values()]
    for (const r of m.rows) expect(m.out.get(r.id) ?? 0).toBe(cells.filter(c => c.row === r.id).reduce((s, c) => s + c.count, 0))
    for (const c of m.cols) expect(m.in.get(c.id) ?? 0).toBe(cells.filter(x => x.col === c.id).reduce((s, x) => s + x.count, 0))
    expect(m.total).toBe(cells.reduce((s, c) => s + c.count, 0))
    expect([...m.out.values()].reduce((s, n) => s + n, 0)).toBe(m.total)
    expect([...m.in.values()].reduce((s, n) => s + n, 0)).toBe(m.total)
  })

  it('DeskState：呈现层 → 浏览 是 64 条（画布上那一束）；「浏览」行出 38（原型 6 号）', () => {
    const view = projectLevel(index, 'state.desk')
    const m = matrixProjection(index, view, 'claim', 'auto', null, report)
    expect(cell(m, 'boundary:present', 'state.desk.browse')?.count).toBe(64)
    expect(m.out.get('boundary:present')).toBe(85)
    expect(m.out.get('state.desk.browse')).toBe(38)
  })

  it('1-7b 本体：下钻后子模块加本体合计 = 根层那一格（每一层次、每一个框外列都成立）', () => {
    const rootView = projectLevel(index, index.rootId)
    const root = matrixProjection(index, rootView, 'claim', 'auto', null, report)
    for (const layer of ['present', 'state', 'access', 'model']) {
      const m = matrixProjection(index, projectLevel(index, layer), 'claim', 'auto', null, report)
      for (const col of m.cols.filter(c => c.kind === 'boundary')) {
        const ext = col.members[0]
        expect(m.in.get(col.id) ?? 0, `${layer} → ${ext}`).toBe(cell(root, layer, ext)?.count ?? 0)
      }
    }
    // 呈现层有写在自己身上的交互：本体一行，计入模型层那一列
    const present = matrixProjection(index, projectLevel(index, 'present'), 'claim', 'auto', null, report)
    const body = present.rows.find(r => r.id === BODY_ID)
    expect(body?.label).toBe('本体（呈现层自己）')
    expect(cell(present, BODY_ID, 'boundary:model')?.count).toBeGreaterThan(0)
  })
})

describe('MX-1、MX-8 行列与汇总粒度（冻结快照）', () => {
  const { index, report } = frozenDesk()

  it('根层按层汇总：参与者在前，四层按层序；层内条数在对角格（「层内 N」）并计入合计', () => {
    const m = matrixProjection(index, projectLevel(index, index.rootId), 'claim', 'auto', null, report)
    expect(m.summary).toBe('layer')
    expect(m.rows.map(r => r.id)).toEqual(['actor.architect', 'actor.ai', 'present', 'state', 'access', 'model'])
    expect(m.cols.map(c => c.id)).toEqual(['present', 'state', 'access', 'model'])
    const inner = cell(m, 'present', 'present')!
    expect(inner.inner).toBe(true)
    expect(inner.count).toBeGreaterThan(0)
    expect(inner.select).toBeNull()
    expect(m.rows.find(r => r.id === 'present')?.select).toEqual({ kind: 'stratum', id: 'present' })
  })

  // 第二十七轮 ADR-0090：呈现层不再分层，改用接入层（声明分层的非根层，「存取件」带折了 6 个模块）
  it('接入层有折叠的带 → 按带汇总，可展开某条带、可切到模块粒度；框外按上 / 同 / 下排在本层之后', () => {
    const view = projectLevel(index, 'access')
    expect(view.bands!.some(b => b.hiddenCount > 0)).toBe(true)
    const m = matrixProjection(index, view, 'claim', 'auto', null, report)
    expect(m.summary).toBe('band')
    expect(m.canModule).toBe(true)
    const frame = m.rows.filter(r => r.side === 'frame')
    expect(frame.every(r => r.kind === 'band')).toBe(true)
    expect(frame.map(r => r.label)).toEqual(view.bands!.map(b => index.strata.get('access')!.find(s => s.id === b.stratum.split('/')[1])!.name))
    const block = m.expandable.find(e => e.label === '存取件')!
    expect(block.count).toBeGreaterThan(1)
    const opened = matrixProjection(index, view, 'claim', 'auto', null, report, null, { expand: [block.id] })
    expect(opened.rows.filter(r => r.block === `band:${block.id}`).length).toBe(block.count)
    // 别的带的出不变（展开只是把这条带拆开）
    for (const r of m.rows.filter(x => x.side === 'frame' && x.id !== block.id)) expect(opened.out.get(r.id)).toBe(m.out.get(r.id))
    // 框外：方位与次序
    const sides = m.rows.filter(r => r.kind === 'boundary').map(r => r.side)
    expect(sides).toEqual([...sides].sort((a, b) => ['up', 'same', 'down'].indexOf(a) - ['up', 'same', 'down'].indexOf(b)))
    const ids = m.rows.map(r => r.side)
    expect(ids.indexOf('frame')).toBeLessThan(ids.indexOf('down'))
  })

  // 第二十七轮 ADR-0090：DeskState 不再分层（没有带），行按子模块的声明顺序，本层只有一块
  it('DeskState 没有折叠的带 → 模块粒度（原型 6 号）；行按声明顺序，上层在最前，不分层时只有一块', () => {
    const view = projectLevel(index, 'state.desk')
    const m = matrixProjection(index, view, 'claim', 'auto', null, report)
    expect(m.summary).toBe('module')
    expect(m.rows[0]).toMatchObject({ id: 'boundary:present', side: 'up', note: '上' })
    const frame = m.rows.filter(r => r.side === 'frame').map(r => r.id)
    const declared = index.childrenOf.get('state.desk')!
    expect(index.strata.get('state.desk')).toBeUndefined()
    expect(frame).toEqual(declared)
    const blocks = [...new Set(m.rows.filter(r => r.side === 'frame').map(r => r.block))]
    expect(blocks).toHaveLength(1)
  })

  it('MX-7 短名：去掉兄弟共有的后缀后取两字，撞名取首尾；拉丁取三个字母', () => {
    expect(shortNames(['模型源同步', '描述写入同步', '路由同步', '布局同步', '源码同步', '浏览', 'Layout'])).toEqual(['模型', '描述', '路由', '布局', '源码', '浏览', 'Lay'])
    expect(shortNames(['模型层', '模型源'])).toEqual(['模层', '模源'])
  })
})

// ── 构造的夹具：app 声明两层（界面在上、业务在下），下层发起的向上查询与通知、参与者、写在 app 本身的交互、框外的库 ──
const MODULES = `
modules:
  - id: app
    name: 应用
    responsibility: 应用
    children:
      - { id: app.view, name: 视图, responsibility: 视图, codeRefs: [src/ui/**], children: [{ id: app.view.page, name: 页, responsibility: 页, codeRefs: [src/ui/page/**] }] }
      - { id: app.svc, name: 服务, responsibility: 服务, codeRefs: [src/core/svc/**], children: [{ id: app.svc.impl, name: 实现, responsibility: 实现, codeRefs: [src/core/svc/impl/**] }] }
      - { id: app.repo, name: 仓库, responsibility: 仓库, codeRefs: [src/core/repo/**] }
  - { id: lib, name: 库, responsibility: 库, codeRefs: [src/lib/**] }
actors:
  - { id: user, name: 用户, kind: user }
relations:
  - { id: r.down, from: app.view, to: app.svc, type: commands }
  - { id: r.down2, from: app.view, to: app.svc, type: queries }
  - { id: r.up, from: app.svc, to: app.view, type: queries }
  - { id: r.note, from: app.svc, to: app.view, type: notifies }
  - { id: r.inner, from: app.svc, to: app.repo, type: queries }
  - { id: r.user, from: user, to: app.view, type: commands }
  - { id: r.body, from: app, to: lib, type: queries }
  - { id: r.lib, from: app.repo, to: lib, type: queries }
`
const STRATA = `
strata:
  app:
    - { id: ui, name: 界面层, order: 1, mayDependOn: [core], members: [app.view] }
    - { id: core, name: 业务层, order: 2, mayDependOn: [], members: [app.svc, app.repo] }
`
const FILES = ['src/ui/a.ts', 'src/core/svc/b.ts', 'src/core/repo/c.ts', 'src/app.ts', 'src/lib/l.ts']
const dep = (from: string, to: string, kind: 'value' | 'type' = 'value'): FileDep => ({ from, to, via: to, kind, line: 1, ...(kind === 'value' ? { uses: true as const, invokes: true as const } : {}) })
function setup(deps: FileDep[] = []) {
  const { index } = loadModel([
    { path: 'system.yaml', text: 'system: { id: sys, name: Sys }' },
    { path: 'modules/a.yaml', text: MODULES.replace('responsibility: 应用\n', 'responsibility: 应用\n    codeRefs: [src/app.ts]\n') },
    { path: 'intent/strata.yaml', text: STRATA },
  ])
  const own = assignFiles(index, FILES, [])
  const report = governanceReport(index, own, { files: FILES, packages: {} }, { deps, external: {}, parsed: FILES.length }, null)
  return { index, report }
}
const CORE = 's:app/core'

describe('MX-5 向上的格（K22，裁决 40）', () => {
  it('不是控制反转的向上交互标出；通知（控制反转）不标；事实态不标', () => {
    const { index, report } = setup()
    const view = projectLevel(index, 'app')
    const m = matrixProjection(index, view, 'claim', 'auto', null, report)
    const up = cell(m, CORE, 'app.view')!
    expect(up.upward).toBe(true)
    expect(up.relations.sort()).toEqual(['r.note', 'r.up'])
    expect(cell(m, 'app.view', CORE)!.upward).toBe(false)
    expect(matrixProjection(index, view, 'fact', 'auto', null, report).cells.get(cellKey(CORE, 'app.view'))?.upward ?? false).toBe(false)
  })

  it('只有通知的向上不标', () => {
    const { index, report } = setup()
    const only = { ...index, model: { ...index.model, relations: index.model.relations.filter(r => r.id !== 'r.up') } }
    const m = matrixProjection(only, projectLevel(only, 'app'), 'claim', 'auto', null, report)
    expect(cell(m, CORE, 'app.view')!.upward).toBe(false)
  })
})

describe('MX-3 跟随三态', () => {
  const deps = [dep('src/ui/a.ts', 'src/core/svc/b.ts'), dep('src/core/svc/b.ts', 'src/ui/a.ts', 'type'), dep('src/core/repo/c.ts', 'src/lib/l.ts'), dep('src/app.ts', 'src/lib/l.ts')]

  it('主张 = 交互条数（不分类型）', () => {
    const { index, report } = setup(deps)
    const m = matrixProjection(index, projectLevel(index, 'app'), 'claim', 'auto', null, report)
    expect(cell(m, 'app.view', CORE)!.count).toBe(2)
    expect(cell(m, 'app.view', CORE)!.types).toEqual({ commands: 1, queries: 1 })
  })

  it('事实 = 依赖条数，只引类型另计不进格里的数；没有代码事实时说明原因', () => {
    const { index, report } = setup(deps)
    const view = projectLevel(index, 'app')
    const m = matrixProjection(index, view, 'fact', 'auto', null, report)
    expect(cell(m, 'app.view', CORE)!.count).toBe(1)
    const back = cell(m, CORE, 'app.view')!
    expect(back.count).toBe(0)
    expect(back.typeOnly).toBe(1)
    expect(m.typeOnly).toBe(1)
    expect(m.missing).toBeNull()
    expect(matrixProjection(index, view, 'fact', 'auto', null, null).missing).toBe('没有代码事实')
  })

  it('对照 = 交互条数加差异：无承载、缺段、不判定按交互，未解释、违规（新 / 已登记）按依赖；没有差异的格淡显', () => {
    const { index, report } = setup(deps)
    const view = projectLevel(index, 'app')
    const contrast = fakeContrast({ 'r.down': 'none', 'r.down2': 'partial', 'r.up': 'unjudged' }, { 'app.repo->lib': { undescribed: true }, 'app->lib': { violation: 'known' } })
    const m = matrixProjection(index, view, 'contrast', 'auto', contrast, report)
    const down = cell(m, 'app.view', CORE)!
    expect(down.count).toBe(2)
    expect(down.diff).toEqual({ none: 1, partial: 1 })
    expect(down.quiet).toBe(false)
    expect(cell(m, CORE, 'app.view')!).toMatchObject({ diff: { unjudged: 1 }, quiet: true })
    expect(cell(m, CORE, 'boundary:lib')!.diff).toEqual({ undescribed: 1 })
    expect(cell(m, BODY_ID, 'boundary:lib')!.diff).toEqual({ known: 1 })
    expect(cell(m, 'user', 'app.view')!.quiet).toBe(true)
  })

  it('同一份对照结果喂几次得到同样的格（四处同源的矩阵一环）', () => {
    const { index, report } = setup(deps)
    const view = projectLevel(index, 'app')
    const contrast = fakeContrast({ 'r.down': 'none' })
    const a = matrixProjection(index, view, 'contrast', 'auto', contrast, report)
    const b = matrixProjection(index, view, 'contrast', 'auto', contrast, report)
    expect([...a.cells.values()].map(c => c.diff)).toEqual([...b.cells.values()].map(c => c.diff))
  })
})

describe('MX-1 参与者、本体与框外', () => {
  it('参与者在最前（只在有出时进行）；本体一行在本层之后；框外按层序方位', () => {
    const { index, report } = setup()
    const m = matrixProjection(index, projectLevel(index, 'app'), 'claim', 'auto', null, report)
    expect(m.summary).toBe('band')
    expect(m.rows.map(r => r.id)).toEqual(['user', 'app.view', CORE, BODY_ID, 'boundary:lib'])
    expect(m.cols.map(c => c.id)).toEqual(['app.view', CORE, 'boundary:lib'])
    expect(cell(m, BODY_ID, 'boundary:lib')!.count).toBe(1)
    expect(m.rows.find(r => r.id === BODY_ID)).toMatchObject({ node: 'body:app', label: '本体（应用自己）' })
    // R1：按顶层的层比；这个夹具的根没声明分层，同一个顶层模块里的带不分上下
    expect(boundarySide(index, 'app.svc', 'app.view')).toBe('same')
    expect(boundarySide(index, 'app', 'lib')).toBe('same')
    const svc = matrixProjection(index, projectLevel(index, 'app.svc'), 'claim', 'auto', null, report)
    expect(svc.rows.find(r => r.id === 'boundary:app.view')).toMatchObject({ side: 'same', note: '同' })
  })
})

describe('MX-4 单击一格 = 选中那一束；画布的选中与悬停映射回格', () => {
  it('同种类的模块对 → e:（画布上那条边）；多种类、带对带 → b:；层内格不可选；表头 → s: / m: / a:', () => {
    const { index, report } = setup()
    const view = projectLevel(index, 'app')
    const band = matrixProjection(index, view, 'claim', 'auto', null, report)
    expect(cell(band, 'app.view', CORE)!.select).toEqual({ kind: 'pair', id: `app.view=>${CORE}` })
    expect(cell(band, CORE, CORE)).toMatchObject({ inner: true, select: null })
    expect(band.rows.find(r => r.id === CORE)!.select).toEqual({ kind: 'stratum', id: 'app/core' })
    expect(band.rows.find(r => r.id === 'user')!.select).toEqual({ kind: 'actor', id: 'user' })
    const mod = matrixProjection(index, view, 'claim', 'module', null, report)
    expect(cell(mod, 'user', 'app.view.page')).toBeUndefined()
    expect(cell(mod, 'app.svc', 'app.repo')!.select).toEqual({ kind: 'pair', id: 'app.svc=>app.repo' })
    expect(mod.rows.find(r => r.id === 'app.svc')!.select).toEqual({ kind: 'module', id: 'app.svc' })
    // 普通层次（没声明分层）：同种类的模块对就是画布上的那条边
    const top = matrixProjection(index, projectLevel(index, index.rootId), 'claim', 'auto', null, report)
    expect(top.summary).toBe('module')
    expect(cell(top, 'app', 'lib')!.select).toEqual({ kind: 'edge', id: 'app->lib:queries' })
    // 对照、事实态：一律 b:（这一对之间的全部种类）
    const contrast = matrixProjection(index, view, 'contrast', 'module', fakeContrast(), report)
    expect(cell(contrast, 'app.svc', 'app.repo')!.select).toEqual({ kind: 'pair', id: 'app.svc=>app.repo' })
  })

  it('画布上选中边 / 关系 / b: / 模块，矩阵里对应的格与行列亮起', () => {
    const { index, report } = setup()
    const view = projectLevel(index, 'app')
    const m = matrixProjection(index, view, 'claim', 'auto', null, report)
    const k = cellKey('app.view', CORE)
    expect(matrixTargets(m, { kind: 'pair', id: `app.view=>${CORE}` }, view).cells).toEqual([k])
    expect(matrixTargets(m, { kind: 'relation', id: 'r.down' }, view).cells).toEqual([k])
    expect(matrixTargets(m, { kind: 'edge', id: view.edges.find(e => e.relationIds.includes('r.down'))!.id }, view).cells).toEqual([k])
    expect(matrixTargets(m, { kind: 'module', id: 'app.repo' }, view).axes).toEqual([CORE])
    expect(matrixTargets(m, null, view)).toEqual({ cells: [], axes: [] })
  })
})

describe('MX-6 共变', () => {
  const couples: Coupling[] = [
    { id: 'app.svc~app.view', a: 'app.svc', b: 'app.view', shared: 6, ratioA: 0.5, ratioB: 0.5, dependency: true, relation: true, commits: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'] },
    { id: 'app.repo~app.view', a: 'app.repo', b: 'app.view', shared: 5, ratioA: 0.5, ratioB: 0.5, dependency: false, relation: false, commits: ['c1', 'c2', 'c7', 'c8', 'c9'] },
  ]
  it('开时格内是同提交次数（同一提交不重复计），对称；单击选中次数最多的一对 c:；没有演化数据时说明', () => {
    const { index, report } = setup()
    const view = projectLevel(index, 'app')
    const m = matrixProjection(index, view, 'claim', 'auto', null, report, couples, { couple: true })
    expect(m.couple).toBe(true)
    const c = cell(m, 'app.view', CORE)!
    expect(c.count).toBe(9)
    expect(cell(m, CORE, 'app.view')!.count).toBe(9)
    expect(c.select).toEqual({ kind: 'couple', id: 'app.svc~app.view' })
    expect(matrixTargets(m, { kind: 'couple', id: 'app.repo~app.view' }, view).cells.sort()).toEqual([cellKey(CORE, 'app.view'), cellKey('app.view', CORE)].sort())
    const mod = matrixProjection(index, view, 'claim', 'module', null, report, couples, { couple: true })
    expect(cell(mod, 'app.repo', 'app.view.page')).toBeUndefined()
    expect(matrixProjection(index, view, 'claim', 'auto', null, report, null, { couple: true }).missing).toContain('没有演化数据')
  })
})

describe('MX-9 定位（C7 locate）', () => {
  it('行与格映射到当前粒度的实体；汇总时落到所在的带；不认识的忽略', () => {
    const { index, report } = setup()
    const view = projectLevel(index, 'app')
    const m = matrixProjection(index, view, 'claim', 'auto', null, report)
    expect(matrixLocate(m, ['app.svc', 'nope'], ['app.view=>app.svc'])).toEqual({ rows: [CORE], cells: [cellKey('app.view', CORE)] })
    const mod = matrixProjection(index, view, 'claim', 'module', null, report)
    expect(matrixLocate(mod, ['app.svc']).rows).toEqual(['app.svc'])
  })
})

describe('接缝：真实的 levelContrast（C5，四处同源的矩阵一环）、C3 的键、R1 方位', () => {
  it('DeskState 对照态：有差异的格恰好是 levelContrast 的「处」；格里的差异条数逐项来自同一份结果', () => {
    const s = frozenSelf()
    const view = projectLevel(s.index, 'state.desk')
    const contrast = levelContrast(s.index, view, s.report, s.carriers, s.baseline)
    const m = matrixProjection(s.index, view, 'contrast', 'auto', contrast, s.report)
    const flagged = [...m.cells.values()].filter(c => c.diff && !c.quiet && !c.inner).map(c => cellKey(c.row, c.col))
    const byPlace = contrast.places.map(p => matrixTargets(m, { kind: 'pair', id: p.key }, view).cells)
    expect(contrast.places.length).toBeGreaterThan(0)
    // 每一处在矩阵里至少有一格标出差异；标出差异的格都落在某一处里（DeskState 的处是带对带、外围依赖）
    for (const cells of byPlace) expect(cells.some(k => flagged.includes(k))).toBe(true)
    for (const k of flagged) expect(byPlace.some(cells => cells.includes(k))).toBe(true)
    // 差异条数合计 = 页头的条数（未证实 = 无承载 + 缺段；未解释）
    const sum = (k: 'none' | 'partial' | 'undescribed') => [...m.cells.values()].reduce((n, c) => n + (c.diff?.[k] ?? 0), 0)
    expect([sum('none'), sum('partial'), sum('undescribed')]).toEqual([contrast.counts.none, contrast.counts.partial, contrast.counts.undescribed])
    for (const c of m.cells.values()) {
      if (c.inner) continue
      const none = c.relations.filter(id => contrast.claims.get(id)?.verdict === 'none').length
      const und = c.deps.filter(k => contrast.deps.get(k)?.undescribed).length
      expect(c.diff?.none ?? 0).toBe(none)
      expect(c.diff?.undescribed ?? 0).toBe(und)
    }
  })

  it('本体与束的键与 C3 同一写法（bodyNodeKey、pairKey）', () => {
    expect(bodyNodeId('present')).toBe(bodyNodeKey('present'))
    expect(pairId('a', 'b')).toBe(pairKey('a', 'b'))
  })

  it('R1：方位按顶层的层比——DeskState 旁的「状态规则」「Layout」是同层，呈现层是上层，接入层、模型层是下层；节点上有 side 时优先用它', () => {
    const { index, report } = frozenDesk()
    const view = projectLevel(index, 'state.desk')
    const m = matrixProjection(index, view, 'claim', 'auto', null, report)
    const side = (id: string) => [...m.rows, ...m.cols].find(a => a.id === id)?.side
    expect(side('boundary:present')).toBe('up')
    expect(side('boundary:state.transition')).toBe('same')
    expect(side('boundary:state.layout')).toBe('same')
    expect(side('boundary:model')).toBe('down')
    const forced = { ...view, nodes: view.nodes.map(n => (n.id === 'boundary:model' ? { ...n, side: 'above' } : n)) } as LevelView
    expect([...matrixProjection(index, forced, 'claim', 'auto', null, report).rows].find(a => a.id === 'boundary:model')?.side).toBe('up')
  })
})

describe('复核：与 F 的边界节点字段对账（side、bodyIn / bodyOut）', () => {
  const { index, report } = frozenDesk()
  const levels = [index.rootId, ...[...index.childrenOf.keys()].filter(id => id !== index.rootId && (index.childrenOf.get(id)?.length ?? 0) > 0)]

  // 第二十七轮 ADR-0090：根层 state ∥ access 同序并列——chipSide 改按 order 比（线 A），与 boundarySide 同口径
  it('每一层的每个框外节点：节点上的 side 与矩阵的兜底口径（R1，顶层的层）逐个相同', () => {
    let n = 0
    for (const level of levels) {
      const view = projectLevel(index, level)
      for (const node of view.nodes.filter(x => x.role === 'boundary' && x.side)) {
        const want = { above: 'up', same: 'same', below: 'down' }[node.side!]
        expect(boundarySide(index, level, node.moduleId), `${level} · ${node.id}`).toBe(want)
        n++
      }
    }
    expect(n).toBeGreaterThan(20)
  })

  it('1-7b：芯片上的本体条数（bodyOut / bodyIn）= 矩阵本体行 / 列在那个框外节点上的格', () => {
    let n = 0
    for (const level of levels.filter(l => l !== index.rootId)) {
      const view = projectLevel(index, level)
      const m = matrixProjection(index, view, 'claim', 'auto', null, report)
      for (const node of view.nodes.filter(x => x.role === 'boundary')) {
        expect(cell(m, BODY_ID, node.id)?.count ?? 0, `${level} 本体 → ${node.id}`).toBe(node.bodyOut ?? 0)
        expect(cell(m, node.id, BODY_ID)?.count ?? 0, `${node.id} → ${level} 本体`).toBe(node.bodyIn ?? 0)
        n += (node.bodyOut ?? 0) + (node.bodyIn ?? 0)
      }
    }
    expect(n).toBeGreaterThan(0)
  })
})

describe('审核 86 · S1：矩阵发出的悬停 / 选中对象画布接得上（与 G 对齐，D-02）', () => {
  const { index, report } = frozenDesk()
  it.each([
    ['根层（层对层）', index.rootId, 'auto'],
    ['接入层（带对带；第二十七轮 ADR-0090 呈现层不再分层）', 'access', 'auto'],
    ['呈现层（模块粒度，含折进「+N」的模块）', 'present', 'module'],
    ['DeskState（模块对模块）', 'state.desk', 'auto'],
  ] as const)('%s：每一格的 b: 两端是本层视图节点、alias 的键或本体 body:<父>；e: 是画布上存在的边', (_n, level, grain) => {
    const view = projectLevel(index, level)
    const nodes = new Set(view.nodes.map(n => n.id))
    const alias = new Set(Object.keys(view.alias ?? {}))
    const edges = new Set([...view.edges, ...(view.coreEdges ?? []), ...(view.shelfEdges ?? [])].map(e => e.id))
    const ok = (id: string) => nodes.has(id) || alias.has(id) || id === bodyNodeKey(level) || (index.pathOf.get(id) ?? []).includes(level)
    for (const lens of ['claim', 'contrast', 'fact'] as const) {
      const m = matrixProjection(index, view, lens, grain, null, report)
      for (const c of m.cells.values()) {
        const s = c.select
        if (!s) continue
        if (s.kind === 'edge') expect(edges.has(s.id), s.id).toBe(true)
        else {
          expect(s.kind).toBe('pair')
          const [a, b] = s.id.split('=>')
          expect(ok(a) && ok(b), s.id).toBe(true)
        }
      }
    }
  })
})

describe('K29（B-02）：违规按条计——一条依赖多条违规、新旧混合、兼有未解释时，矩阵格的小计 = 页头', () => {
  // 同线 B tests/model/governance/contrast.test.ts「K29 违规与未解释的口径」的夹具：core.impl → ui.view 两条违规（层规则已登记、白名单新增）且未解释；ui.view → core.util 已登记且未解释
  const rules = RULES.replace(
    '    - { module: ui.view, mayDependOn: [ui.store], reason: 视图只认状态 }',
    '    - { module: ui.view, mayDependOn: [ui.store], reason: 视图只认状态 }\n    - { module: core.impl, mayDependOn: [], reason: 实现不外依赖 }',
  )
  const baseline: Baseline = { createdAt: '2026-11-19', violations: ['deps:ui.view:ui.view->core.util', 'layer:core:core.impl->ui.view'], cyclicity: governanceSetup(rules).report.cyclicity }
  const s = governanceSetup(rules, baseline)

  it.each([
    ['sys', 'auto'],
    ['sys', 'module'],
    ['ui', 'auto'],
    ['core', 'auto'],
  ] as const)('层次 %s（%s 粒度）：violation + known = counts.violations，known = counts.knownViolations，undescribed = counts.undescribed', (level, grain) => {
    const view = projectLevel(s.index, level, DEFAULT_PROJECT_OPTIONS)
    const c = levelContrast(s.index, view, s.report, carriersOf(s.index, s.report, { entryOf: s.entryOf, own: s.own }), baseline)
    const cells = [...matrixProjection(s.index, view, 'contrast', grain, c, s.report).cells.values()]
    const d = (k: 'violation' | 'known' | 'undescribed') => cells.reduce((n, x) => n + (x.diff?.[k] ?? 0), 0)
    expect({ violations: d('violation') + d('known'), knownViolations: d('known'), undescribed: d('undescribed') }).toEqual({
      violations: c.counts.violations,
      knownViolations: c.counts.knownViolations,
      undescribed: c.counts.undescribed,
    })
    if (level === 'sys') expect(c.counts).toMatchObject({ violations: 4, knownViolations: 2, undescribed: 3 })
  })
})
