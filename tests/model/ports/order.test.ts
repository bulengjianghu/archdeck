/**
 * K25（ADR-0082，裁决 38）：端口次序只由描述决定——组序 = 子层带序再按带内成员，没分带按声明顺序，本体最后；组内按元素种类再按名字；
 * 表面未描述按调用来源列伪端口；同描述同次序，不受视图参数（宽度、折叠、展开）影响。
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_PROJECT_OPTIONS, loadModel, portOrder, projectLevel, surfaceOf, type ModuleSurface } from '@/model'
import { frozenSelf } from '../governance/contrastFrozen'

const SYSTEM = 'system: { id: sys, name: S }'
const load = (text: string) => loadModel([{ path: 'system.yaml', text: SYSTEM }, { path: 'm.yaml', text }]).index

// 声明顺序 core、ui、util、cli；分层把 ui、cli 放上层，core、util 放下层
const STRATA = `
modules:
  - id: app
    name: App
    responsibility: 应用
    children:
      - { id: app.core, name: Core, stratum: base, responsibility: 内核 }
      - { id: app.ui, name: UI, stratum: top, responsibility: 界面 }
      - { id: app.util, name: Util, stratum: base, responsibility: 工具 }
      - { id: app.cli, name: CLI, stratum: top, responsibility: 命令行 }
  - { id: caller, name: Caller, responsibility: 调用方 }
  - { id: other, name: Other, responsibility: 另一个调用方 }
strata:
  app:
    - { id: top, name: 入口, order: 1, asks: 从哪进来？, admits: 它只接用户？, mayDependOn: [base] }
    - { id: base, name: 基础, order: 2, asks: 靠什么？, admits: 它不认识入口？, mayDependOn: [] }
interfaces:
  - { id: if.zeta, name: zeta, owner: app.util, signature: 'zeta(): void' }
  - { id: if.Alpha, name: Alpha, owner: app.util }
  - { id: if.run, name: run, owner: app.util, signature: 'run(): void' }
  - { id: if.render, name: render, owner: app.ui, signature: 'render(): void' }
  - { id: if.Port, name: Port, owner: app.core }
  - { id: if.boot, name: boot, owner: app, signature: 'boot(): void' }
  - { id: if.cmd, name: cmd, owner: app.cli, signature: 'cmd(): void' }
relations:
  - { id: r.1, from: other, to: app.core, type: calls }
  - { id: r.2, from: caller, to: app.ui, type: calls }
  - { id: r.3, from: other, to: app.util, type: calls }
  - { id: r.4, from: app.ui, to: app.core, type: calls, via: 'port:if.Port' }
`
const names = (gs: ReturnType<typeof portOrder>) => gs.map(g => [g.child, g.ports.map(p => p.name)])

describe('K25 端口次序', () => {
  it('有分带：组序按带序再按带内成员（不是声明顺序），本体最后；组内按种类再按名字', () => {
    const index = load(STRATA)
    const gs = portOrder(index, 'app', surfaceOf(index, null, 'app'))
    expect(names(gs)).toEqual([
      ['app.ui', ['render']],
      ['app.cli', ['cmd']],
      ['app.core', ['Port']],
      ['app.util', ['run', 'zeta', 'Alpha']],
      [null, ['boot']],
    ])
    expect(gs[2].ports[0]).toEqual({ key: 'if.Port', name: 'Port', kind: 'port', interfaceId: 'if.Port', described: true })
    expect(gs[3].ports.map(p => p.kind)).toEqual(['operation', 'operation', 'type'])
  })

  it('带内按声明顺序（裁决 38）：分层里 members 写的次序与声明不同，组序仍按声明顺序（ST 归一化 members 为子模块顺序）', () => {
    // 上层 members 写成 [app.cli, app.ui]：声明里 ui 在 cli 之前，所以仍是 ui、cli
    const index = load(
      STRATA.replace(/stratum: \w+, /g, '')
        .replace("asks: 从哪进来？, admits: 它只接用户？, mayDependOn: [base] }", "asks: 从哪进来？, admits: 它只接用户？, mayDependOn: [base], members: [app.cli, app.ui] }")
        .replace("asks: 靠什么？, admits: 它不认识入口？, mayDependOn: [] }", "asks: 靠什么？, admits: 它不认识入口？, mayDependOn: [], members: [app.util, app.core] }"),
    )
    expect(index.strata.get('app')!.map(x => x.members)).toEqual([
      ['app.ui', 'app.cli'],
      ['app.core', 'app.util'],
    ])
    expect(names(portOrder(index, 'app', surfaceOf(index, null, 'app'))).map(g => g[0])).toEqual(['app.ui', 'app.cli', 'app.core', 'app.util', null])
  })

  it('没分带：按 childrenOf 声明顺序', () => {
    const index = load(STRATA.replace(/strata:\n {2}app:\n(?: {4}-.*\n)+/, '').replace(/stratum: \w+, /g, ''))
    expect(index.strata.get('app')).toBeUndefined()
    expect(names(portOrder(index, 'app', surfaceOf(index, null, 'app'))).map(g => g[0])).toEqual(['app.core', 'app.ui', 'app.util', 'app.cli', null])
  })

  it('同描述同次序：表面元素给出的次序不影响结果；与视图参数无关（签名不收视图，换展开的带、关系过滤得到的投影不参与）', () => {
    const index = load(STRATA)
    const s = surfaceOf(index, null, 'app')!
    const shuffled: ModuleSurface = { ...s, elements: [...s.elements].reverse() }
    const a = portOrder(index, 'app', s)
    expect(portOrder(index, 'app', shuffled)).toEqual(a)
    expect(portOrder(load(STRATA), 'app', surfaceOf(load(STRATA), null, 'app'))).toEqual(a)
    // 视图怎么投影（展开的带、关系类型过滤）都不改变描述，因而不改变次序
    projectLevel(index, 'app', { ...DEFAULT_PROJECT_OPTIONS, expandedBands: ['app/base'], relationTypes: ['calls'] })
    expect(portOrder(index, 'app', s)).toEqual(a)
  })

  it('表面未描述：按调用来源列伪端口（子树外进到子树内的交互的发起方，按交互的描述顺序），全部归本体，described: false', () => {
    const index = load(STRATA.replace(/interfaces:\n(?: {2}-.*\n)+/, ''))
    expect(surfaceOf(index, null, 'app')!.elements).toEqual([])
    const gs = portOrder(index, 'app', surfaceOf(index, null, 'app'))
    expect(gs).toEqual([
      {
        child: null,
        ports: [
          { key: 'app#from:other', name: 'Other', kind: 'operation', described: false },
          { key: 'app#from:caller', name: 'Caller', kind: 'operation', described: false },
        ],
      },
    ])
    expect(portOrder(index, 'app', null)).toEqual(gs)
    expect(portOrder(index, 'nope', null)).toEqual([])
  })

  // 第二十七轮 ADR-0090：DeskState 不再分层，带序改看视图状态层（state，声明分层的非根层次）；DeskState 退为没分带的层次，验声明顺序与本体
  it('冻结的架构台：视图状态层的端口组按层序（DeskState、状态规则、Layout），带序来自分层声明；DeskState 没分带，按声明顺序再本体；有代码事实时含入口导出', () => {
    const f = frozenSelf()
    const src = { entryOf: f.entryOf, own: f.own }
    const layered = portOrder(f.index, 'state', surfaceOf(f.index, src, 'state', f.report), f.own)
    expect(layered.map(g => g.child)).toEqual(['state.desk', 'state.transition', 'state.layout'])
    expect(layered[0].ports.map(p => p.name)).toContain('DeskState 操作')
    const s = surfaceOf(f.index, src, 'state.desk', f.report)
    const gs = portOrder(f.index, 'state.desk', s, f.own)
    expect(names(gs)).toEqual([
      ['state.desk.sync', ['createLayoutSync', 'createRouterSync', 'createSourceSync', 'desk.write', 'fetchAndLoad']],
      ['state.desk.browse', ['DeskState 操作', 'desk.evolution', 'desk.facts', 'desk.files', 'desk.legend', 'desk.review', 'desk.run', 'desk.versions', 'placeCursor']],
      ['state.desk.dialogue', ['anchorOf', 'desk.dialogue', 'httpAgentTransport', 'isUnreachable', 'turnsOf']],
      ['state.desk.edit', ['编辑操作（desk.edit）', 'createDerive', 'createSaveSync']],
      [null, ['createDeskState']],
    ])
    // 不给文件归属时，没有匹配接口的导出元素归本体（L20b 只剩接口 owner 一条依据）
    const bare = portOrder(f.index, 'state.desk', s)
    expect(bare.flatMap(g => g.ports.map(p => p.key)).sort()).toEqual(gs.flatMap(g => g.ports.map(p => p.key)).sort())
    expect(bare.at(-1)!.child).toBeNull()
  })
})
