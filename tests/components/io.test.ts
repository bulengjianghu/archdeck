// @vitest-environment jsdom
/**
 * IO-5、IO-7、IO-8（ADR-0085）：输入输出端口行的呈现——次序、伪端口、不画箭头、选中只亮来去方、悬停写统一通道、层内 N 发定位。
 * 投影用小夹具真算（端口次序读 @/model 的 portOrder，K25）。
 */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import IoRows from '../../src/components/views/IoRows.vue'
import { interactionBundle, ioPortFocus, ioProjection, loadModel, portOrder, projectLevel, surfaceOf, type IoProjection, type RawFile } from '../../src/model'

const FILES: RawFile[] = Object.entries({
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
  'modules/all.yaml': `
modules:
  - { id: ui.page, name: 页面, parent: ui }
  - { id: ui.form, name: 表单, parent: ui }
  - { id: svc.api, name: 接口, parent: svc }
  - { id: svc.api.a, name: 甲, parent: svc.api }
  - { id: svc.api.b, name: 乙, parent: svc.api }
  - { id: svc.core, name: 核心, parent: svc }
  - { id: svc.idle, name: 闲置, parent: svc }
  - { id: data.db, name: 库, parent: data }
interfaces:
  - { id: if.a, name: Alpha, owner: svc.api.a, signature: alpha(x) }
  - { id: if.b, name: Beta, owner: svc.api.b, signature: beta(y) }
relations:
  - { id: r1, from: ui.page, to: svc.api.a, type: commands, interface: if.a }
  - { id: r1b, from: ui.form, to: svc.api.a, type: commands, interface: if.a }
  - { id: r2, from: ui.form, to: svc.api.b, type: queries, interface: if.b }
  - { id: r3, from: ui.page, to: svc.api.a, type: commands }
  - { id: r4, from: svc.api.a, to: data.db, type: queries }
  - { id: r5, from: svc.core, to: svc.api.b, type: commands, interface: if.b }
  - { id: r6, from: svc.api.b, to: svc.core, type: queries }
`,
}).map(([path, text]) => ({ path, text }))
const idx = loadModel(FILES).index
const ports = (m: string) => portOrder(idx, m, surfaceOf(idx, null, m))
const spreads = (m: string, ids: readonly string[]) => interactionBundle(idx, surfaceOf(idx, null, m), ids)
const proj = (level: string, subject: { kind: string; id: string } | null) =>
  ioProjection(idx, projectLevel(idx, level), subject, ports, spreads) as IoProjection

/** 选中端口的来去方在 DeskState 里由 desk.facts.ioFocus 给（ioPortFocus）；这里照它算好作 prop 传进去 */
const render = (projection: IoProjection, selection: { kind: string; id: string } | null = null, hover: { kind: string; id: string } | null = null) =>
  mount(IoRows, {
    props: { projection, selection, hover, focus: selection?.kind === 'port' && projection.kind === 'module' ? ioPortFocus(projection, selection.id) : null },
  })

describe('IO-7 端口行的呈现', () => {
  it('端口按投影次序（= portOrder）一行一个，伪端口在最后、标「表面未描述」', () => {
    const w = render(proj('svc', { kind: 'module', id: 'svc.api' }))
    expect(w.findAll('[data-port]').map(b => b.attributes('data-port'))).toEqual(['if.a', 'if.b', 'svc.api#body'])
    const body = w.find('[data-port="svc.api#body"]')
    expect(body.classes()).toContain('pseudo')
    expect(body.text()).toContain('表面未描述')
  })
  it('左入右出：调用方在端口左边、调出在右边；端口一端不画箭头（没有箭头记号）', () => {
    const w = render(proj('svc', { kind: 'module', id: 'svc.api' }))
    expect(w.find('[data-group="甲"] .io-callers').text()).toContain('界面层 2')
    expect(w.find('[data-group="甲"] .io-right').text()).toContain('→ 甲')
    expect(w.find('[data-group="甲"] .io-right').text()).toContain('数据层')
    expect(w.find('svg').exists()).toBe(false)
    expect(w.findAll('[data-port]').every(b => !/[→←▶▸]/.test(b.text()))).toBe(true)
  })
  it('端口行最大宽度约 720 px、左对齐（不随视图区拉伸）', () => {
    const w = render(proj('svc', { kind: 'module', id: 'svc.api' }))
    expect(w.find('.io').exists()).toBe(true)
    // jsdom 不算布局，样式写在 scoped CSS：这里只核对组件根节点存在、没有内联拉伸
    expect(w.find('.io').attributes('style')).toBeUndefined()
  })
  it('折叠的一方点开展开成实际端点', async () => {
    const w = render(proj('svc', { kind: 'module', id: 'svc.api' }))
    const chip = w.find('[data-group="甲"] .io-callers .chip.folded')
    await chip.trigger('click')
    expect(w.find('[data-group="甲"] .io-callers .ends').text()).toContain('页面')
    expect(w.find('[data-group="甲"] .io-callers .ends').text()).toContain('表单')
  })
})

describe('IO-5 联动：单击端口 = 选中，悬停一行写统一悬停，选中只亮来去方', () => {
  it('单击端口发 select p:；悬停端口发 hover p:，离开发 null；悬停一方发它那一束 b:', async () => {
    const w = render(proj('svc.api', null))
    await w.find('[data-port="if.b"]').trigger('click')
    expect(w.emitted('select')).toEqual([[{ kind: 'port', id: 'if.b' }]])
    await w.find('[data-port="if.b"]').trigger('mouseenter')
    await w.find('[data-port="if.b"]').trigger('mouseleave')
    expect(w.emitted('hover')!.slice(0, 2)).toEqual([[{ kind: 'port', id: 'if.b' }], [null]])
    await w.find('[data-group="乙"] .io-callers .chip').trigger('mouseenter')
    expect(w.emitted('hover')!.at(-1)).toEqual([{ kind: 'pair', id: 'boundary:ui=>svc.api.b' }])
  })
  it('选中端口：它那一行高亮，其他行与其他组淡显；一行说明「入 N（来源）· 出 M」', () => {
    const w = render(proj('svc.api', { kind: 'port', id: 'if.b' }), { kind: 'port', id: 'if.b' })
    expect(w.find('[data-port="if.b"]').classes()).toContain('on')
    expect(w.find('[data-port="if.a"]').classes()).toContain('dim')
    expect(w.find('[data-group="甲"]').classes()).toContain('dim')
    expect(w.find('[data-group="乙"]').classes()).not.toContain('dim')
    expect(w.find('.io-summary').text()).toBe('选中端口「Beta」：入 2（界面层 1 · 核心 1）· 出 1（核心）')
  })
  it('画布上的悬停也亮到这里（统一通道）', () => {
    const w = render(proj('svc.api', null), null, { kind: 'port', id: 'if.a' })
    expect(w.find('[data-port="if.a"]').classes()).toContain('hov')
  })
})

describe('IO-3、IO-8 一层', () => {
  it('分组、成员行「入 · 出」、没有边界交互一行；单击成员 = 选中模块', async () => {
    const w = render(proj('svc', null))
    expect(w.findAll('.io-sec').map(x => x.text())).toEqual(['有外部入口'])
    expect(w.find('[data-member="svc.api"] .io-member').text()).toContain('入 4 · 出 1')
    expect(w.find('.io-idle').text()).toBe('没有边界交互：核心、闲置')
    await w.find('[data-member="svc.api"] .io-member').trigger('click')
    expect(w.emitted('select')).toEqual([[{ kind: 'module', id: 'svc.api' }]])
  })
  it('「层内 N 条 · 在矩阵里看」单击发定位：行 = 成员节点，成员对 = 层内的束', async () => {
    const p = proj('svc', null)
    const w = render(p)
    expect(w.find('.io-inner').text()).toContain('层内 2 条')
    await w.find('.io-inner').trigger('click')
    const [[loc]] = w.emitted('locate') as [[{ rows: string[]; pairs: string[]; note: string }]]
    expect(loc.note).toBe('服务层 层内 2 条')
    expect(loc.rows).toEqual(p.kind === 'layer' ? p.members : [])
    expect(loc.pairs.length).toBeGreaterThan(0)
  })
})
