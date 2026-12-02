/**
 * IO-1–IO-8（ADR-0085）：输入输出的纯投影。小夹具逐条验规则；DeskState 用冻结快照（L54）验原型 3、4、5 号的读法。
 * 端口次序读 @/model 的 portOrder（K25，线 B）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  bodyPortKey,
  fromPortKey,
  interactionBundle,
  ioAvailability,
  ioPortFocus,
  ioProjection,
  loadModel,
  projectLevel,
  portOrder,
  pseudoPortModule,
  surfaceOf,
  type IoLayerProjection,
  type IoModuleProjection,
  type IoPortGroup,
  type ModelIndex,
  type RawFile,
} from '../../src/model'
import { FROZEN_MODEL_ROOT, SELF } from '../fixtures/frozen'


const SMALL: RawFile[] = Object.entries({
  'system.yaml': 'system: { id: sys, name: S }',
  'intent/skeleton.yaml': `
sketch:
  id: skeleton
  mount: root
  lifetime: persistent
  modules:
    - { id: ui, name: 界面层, kind: layer, order: 1 }
    - { id: svc, name: 服务层, kind: layer, order: 2 }
    - { id: data, name: 数据层, kind: layer, order: 3 }
`,
  'intent/strata.yaml': `
strata:
  svc:
    - { id: front, name: 前, order: 1, mayDependOn: [back], members: [svc.api, svc.idle] }
    - { id: back, name: 后, order: 2, mayDependOn: [], members: [svc.core, svc.cache] }
`,
  'actors.yaml': `
actors:
  - { id: user, name: 用户, kind: user }
relations:
  - { id: r9, from: user, to: svc.api.b, type: commands, interface: if.b }
`,
  'modules/all.yaml': `
modules:
  - { id: ui.page, name: 页面, parent: ui }
  - { id: ui.form, name: 表单, parent: ui }
  - { id: svc.api, name: 接口, parent: svc }
  - { id: svc.api.a, name: 甲, parent: svc.api }
  - { id: svc.api.b, name: 乙, parent: svc.api }
  - { id: svc.core, name: 核心, parent: svc }
  - { id: svc.cache, name: 缓存, parent: svc }
  - { id: svc.idle, name: 闲置, parent: svc }
  - { id: data.db, name: 库, parent: data }
interfaces:
  - { id: if.a, name: Alpha, owner: svc.api.a, signature: alpha(x) }
  - { id: if.b, name: Beta, owner: svc.api.b, signature: beta(y) }
relations:
  - { id: r1, from: ui.page, to: svc.api, type: commands, interface: if.a }
  - { id: r2, from: ui.form, to: svc.api.b, type: queries, interface: if.b }
  - { id: r3, from: ui.page, to: svc.api.a, type: commands }
  - { id: r4, from: svc.api.a, to: data.db, type: queries }
  - { id: r5, from: svc.core, to: svc.api, type: commands, interface: if.a }
  - { id: r6, from: svc.api, to: svc.core, type: queries }
  - { id: r7, from: ui.page, to: svc.core, type: commands }
  - { id: r7b, from: ui.form, to: svc.core, type: commands }
  - { id: r8, from: svc.cache, to: data.db, type: queries }
  - { id: r10, from: svc.core, to: svc.cache, type: queries }
  - { id: r11, from: svc.api.a, to: svc.api.b, type: queries }
`,
}).map(([p, text]) => ({ path: p, text }))
const small = loadModel(SMALL).index

const bind = (idx: ModelIndex) => ({
  ports: (m: string): IoPortGroup[] => portOrder(idx, m, surfaceOf(idx, null, m)),
  spreads: (m: string, ids: readonly string[]) => interactionBundle(idx, surfaceOf(idx, null, m), ids),
})
const io = (idx: ModelIndex, level: string, subject: { kind: string; id: string } | null) => {
  const { ports, spreads } = bind(idx)
  return ioProjection(idx, projectLevel(idx, level), subject, ports, spreads)
}
const mod = (idx: ModelIndex, level: string, subject: { kind: string; id: string } | null) => {
  const p = io(idx, level, subject)
  expect(p?.kind).toBe('module')
  return p as IoModuleProjection
}
const layer = (idx: ModelIndex, level: string, subject: { kind: string; id: string } | null) => {
  const p = io(idx, level, subject)
  expect(p?.kind).toBe('layer')
  return p as IoLayerProjection
}

describe('IO-6 根层不提供', () => {
  it('根层没有选中：投影为空、给出原因；其他层次可用', () => {
    expect(ioAvailability(small, projectLevel(small, small.rootId))).toBe('根层不提供输入输出')
    expect(io(small, small.rootId, null)).toBeNull()
    expect(io(small, small.rootId, { kind: 'relation', id: 'r1' })).toBeNull()
    expect(ioAvailability(small, projectLevel(small, 'svc'))).toBeNull()
  })
  it('E4（88 N2）：根层选中一个模块时跟着选中走，来去方按根层画布的节点', () => {
    expect(ioAvailability(small, projectLevel(small, small.rootId), { kind: 'module', id: 'svc' })).toBeNull()
    // svc 在 small 里是层模块，按「一层」画；来去方落在根层画布上的节点（ui 本身，不是进到里面时的 boundary:ui）
    const p = io(small, small.rootId, { kind: 'module', id: 'svc' })
    expect(p).toMatchObject({ kind: 'layer', module: 'svc' })
    expect(JSON.stringify(p)).toContain('"node":"ui"')
    expect(JSON.stringify(p)).not.toContain('boundary:ui')
  })
  it('主语是关系、边等别的东西时不画', () => {
    expect(io(small, 'svc', { kind: 'relation', id: 'r1' })).toBeNull()
  })
})

describe('IO-1 一个模块：端口行，次序逐个等于 portOrder', () => {
  const p = mod(small, 'svc', { kind: 'module', id: 'svc.api' })
  it('一行一个端口；描述到的端口次序逐个等于 portOrder（A6），伪端口在其后', () => {
    const order = bind(small).ports('svc.api').flatMap(g => g.ports.map(x => x.key))
    expect(order).toEqual(['if.a', 'if.b'])
    expect(p.ports.slice(0, order.length)).toEqual(order)
    expect(p.ports).toEqual(['if.a', 'if.b', bodyPortKey('svc.api')])
    expect(p.groups.map(g => g.child)).toEqual(['svc.api.a', 'svc.api.b', null])
  })
  it('左列调用方、中列端口、右列进到哪个子模块与调出到哪；只算一跳（框外 ↔ 模块），子模块之间的只计数', () => {
    const [a, b, body] = p.groups
    expect(a.ports[0].callers.map(c => [c.name, c.relations])).toEqual([
      ['核心', ['r5']],
      ['界面层', ['r1']],
    ])
    expect(a.calls.map(c => [c.name, c.relations])).toEqual([['数据层', ['r4']]])
    expect(b.ports[0].callers.map(c => c.name)).toEqual(['界面层', '用户'])
    expect(body.ports[0]).toMatchObject({ pseudo: 'body', described: false, relations: ['r3'], into: ['svc.api.a'] })
    expect(body.calls.map(c => [c.name, c.relations])).toEqual([['核心', ['r6']]])
    expect(p).toMatchObject({ in: 5, out: 2, inner: 1, drill: false })
  })
  it('换宽度、换折叠不改次序：投影不读几何，同一份描述两次结果相同', () => {
    expect(mod(small, 'svc', { kind: 'module', id: 'svc.api' }).ports).toEqual(p.ports)
  })
  it('下钻：主语就是当前层次的父模块，同一套端口行；子模块是画布上的节点', () => {
    const d = mod(small, 'svc.api', null)
    expect(d.drill).toBe(true)
    expect(d.ports).toEqual(p.ports)
    expect(d.groups[0].node).toBe('svc.api.a')
    // 落在子模块上的交互在画布上有那一束；落在模块本身的（r1）在画布上没有节点，不给束键
    expect(d.groups[1].ports[0].callers.find(c => c.name === '界面层')?.pair).toBe('boundary:ui=>svc.api.b')
    expect(d.groups[0].ports[0].callers.find(c => c.name === '界面层')?.pair).toBeUndefined()
  })
})

describe('IO-2 端口命中与伪端口', () => {
  it('接口对上端口（经散开数据 D7）；没写接口的进「本体 · 表面未描述」', () => {
    const p = mod(small, 'svc', { kind: 'module', id: 'svc.api' })
    expect(p.groups[0].ports[0].relations).toEqual(['r1', 'r5'])
    expect(p.groups.at(-1)!.ports[0].key).toBe('svc.api#body')
  })
  it('模块一个端口也没有：按来源列伪端口，来源次序 = 视图节点次序，标表面未描述', () => {
    const p = mod(small, 'svc', { kind: 'module', id: 'svc.core' })
    expect(p.ports).toEqual([fromPortKey('svc.core', 'svc.api'), fromPortKey('svc.core', 'boundary:ui')])
    expect(p.groups[0].ports.map(r => [r.name, r.pseudo, r.described, r.relations])).toEqual([
      ['接口', 'from', false, ['r6']],
      ['界面层', 'from', false, ['r7', 'r7b']],
    ])
  })
  it('伪端口键：本体与按来源，都能解析回模块', () => {
    expect(pseudoPortModule('svc.core#from:boundary:ui')).toBe('svc.core')
    expect(pseudoPortModule('svc.api#body')).toBe('svc.api')
    expect(pseudoPortModule('if.a')).toBeNull()
  })
})

describe('IO-3 一层：只画边界', () => {
  const p = layer(small, 'svc', null)
  it('有外部入口 / 只有外部出口分组；组内按带序、同带按框外调入降序；没有边界交互单列', () => {
    expect(p.entry.map(r => [r.name, r.in, r.out])).toEqual([
      ['接口', 4, 1],
      ['核心', 2, 0],
    ])
    expect(p.exitOnly.map(r => r.name)).toEqual(['缓存'])
    expect(p.idle.map(r => r.name)).toEqual(['闲置'])
  })
  it('层内关系不画，只给条数与所在的成员对（定位矩阵）', () => {
    expect(p.inner).toBe(3)
    expect(p.innerPairs.length).toBeGreaterThan(0)
    expect([...p.entry, ...p.exitOnly].flatMap(r => [...r.callers, ...r.targets]).every(x => x.side !== 'inside')).toBe(true)
  })
  it('入出只算跨边界；调用方按视图节点折叠成一方，可展开成实际端点', () => {
    expect(p).toMatchObject({ in: 6, out: 2 })
    const ui = p.entry[0].callers.find(c => c.name === '界面层')!
    expect(ui).toMatchObject({ folded: true, side: 'upper', sideLabel: '上层' })
    expect(ui.ends.map(e => e.name)).toEqual(['页面', '表单'])
    expect(p.callers.map(c => c.name)).toEqual(['界面层', '用户'])
    expect(p.targets.map(c => [c.name, c.sideLabel, c.relations.length])).toEqual([['数据层', '下层', 2]])
  })
  it('选中层模块、选中多成员的层（s:）也按一层', () => {
    expect(io(small, small.rootId, null)).toBeNull()
    expect(layer(small, 'svc', { kind: 'stratum', id: 'svc/back' }).entry.map(r => r.name)).toEqual(['核心'])
  })
})

describe('IO-4 方位字样', () => {
  it('层内为「<父> 内」；框外按顶层的层序比上层 / 同层 / 下层；参与者', () => {
    const p = mod(small, 'svc', { kind: 'module', id: 'svc.api' })
    const sides = new Map(p.groups.flatMap(g => [...g.ports.flatMap(r => r.callers), ...g.calls]).map(c => [c.name, c.sideLabel]))
    expect(Object.fromEntries(sides)).toEqual({ 核心: '服务层 内', 界面层: '上层', 用户: '参与者', 数据层: '下层' })
  })
})

describe('IO-4 方位：节点上有 side 时读它（R1，同顶层的层口径）', () => {
  it('边界节点带 side 时用它，没有时用兜底', () => {
    const { ports, spreads } = bind(small)
    const v = projectLevel(small, 'svc')
    const withSide = { ...v, nodes: v.nodes.map(n => (n.id === 'boundary:ui' ? { ...n, side: 'below' as const } : n)) }
    const p = ioProjection(small, withSide, { kind: 'module', id: 'svc.api' }, ports, spreads) as IoModuleProjection
    const ui = p.groups.flatMap(g => g.ports.flatMap(r => r.callers)).find(c => c.name === '界面层')!
    expect(ui.sideLabel).toBe('下层')
  })
})

describe('IO-5 端口选中', () => {
  it('伪端口键自带模块；接口端口：下钻时归父模块，否则归画着它的节点', () => {
    expect(mod(small, 'svc', { kind: 'port', id: 'svc.core#from:boundary:ui' }).module).toBe('svc.core')
    expect(mod(small, 'svc', { kind: 'port', id: 'if.a' }).module).toBe('svc.api')
    expect(mod(small, 'svc.api', { kind: 'port', id: 'if.a' })).toMatchObject({ module: 'svc.api', drill: true })
  })
  it('选中端口只亮它的来去方：这一行的调用方与它那一组的被调方', () => {
    const p = mod(small, 'svc.api', { kind: 'port', id: 'if.a' })
    const f = ioPortFocus(p, 'if.a')!
    expect(f.row.relations).toEqual(['r1', 'r5'])
    expect(f.nodes.sort()).toEqual(['boundary:data', 'boundary:svc.core', 'boundary:ui'])
    expect(ioPortFocus(p, 'nope')).toBeNull()
  })
})

describe('DeskState（冻结快照，原型 3、4、5 号）', () => {
  const dir = path.join(FROZEN_MODEL_ROOT, SELF)
  const read = (d: string): RawFile[] =>
    fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
      const p = path.join(d, e.name)
      if (e.isDirectory()) return ['designs', 'governance'].includes(e.name) ? [] : read(p)
      return /\.(ya?ml|html)$/.test(e.name) ? [{ path: path.relative(dir, p), text: fs.readFileSync(p, 'utf8') }] : []
    })
  const desk = loadModel(read(dir)).index

  // 第二十七轮快照（2026-11-20）：描述写入同步、布局同步等并进「同步适配器」（state.desk.sync），它有入口，于是 DeskState 下不再有闲置与只出的子模块
  it('一层 DeskState：入 85；同步件并进同步适配器后没有闲置、只出的子模块；层内 8 条', () => {
    const p = layer(desk, 'state.desk', null)
    expect(p.in).toBe(85)
    expect(p.inner).toBe(8)
    expect(p.idle.map(r => r.name)).toEqual([])
    expect(p.entry.map(r => r.name)).toEqual(['浏览', '编辑中的草图', '同步适配器', '对话会话', '本体'])
    expect(p.exitOnly.map(r => r.name)).toEqual([])
    expect(p.callers.map(c => `${c.name} ${c.sideLabel} ${c.relations.length}`)).toEqual(['呈现层 上层 85'])
  })
  it('选中「浏览」：端口次序 = portOrder，伪端口在后；入出与下钻一致', () => {
    const { ports } = bind(desk)
    const order = ports('state.desk.browse').flatMap(g => g.ports.map(x => x.key))
    const p = mod(desk, 'state.desk', { kind: 'module', id: 'state.desk.browse' })
    expect(p.ports.slice(0, order.length)).toEqual(order)
    expect(p.ports.slice(order.length).every(k => pseudoPortModule(k) === 'state.desk.browse')).toBe(true)
    const d = mod(desk, 'state.desk.browse', null)
    expect([d.in, d.out, d.ports]).toEqual([p.in, p.out, p.ports])
    // 「操作」端口：呈现层 29 条，同步适配器 2 条（原型 3 号⑤；第二十七轮模型源同步、路由同步并进同步适配器，「操作」不再排第一组）
    const op = p.groups.flatMap(g => g.ports).find(x => x.key === 'if.desk.actions')!
    expect(op.callers.map(c => `${c.name} ${c.relations.length}`)).toEqual(['同步适配器 2', '呈现层 29'])
  })
})
