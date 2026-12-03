// @vitest-environment jsdom
/**
 * 草图检视器（第二十四轮 R7，ADR-0071）：节点族 / 线族骨架（X40）。第二十八轮（IA-32，ADR-0095、ADR-0098）检视只读：
 * X41–X43 的「阅读态即输入」「分段按钮与开关」「可增删的芯片」随界面编辑撤掉（ADR-0098 取代 0071 决策 2、3），这里改测只读。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { loadModel, seedFromBaseline, sketchText } from '../../src/model'
import { createDeskState, type ModelPayload } from '../../src/state/useDeskState'
import { DESK_STATE } from '../../src/state/inject'
import { NO_WRITER } from '../../src/state/sync/writer'
import SketchPanel from '../../src/components/sketch/SketchPanel.vue'

const SYSTEM = { path: 'system.yaml', text: 'system: { id: sys, name: S }' }
const BASE = {
  path: 'modules.yaml',
  text: `modules:
  - id: core
    name: Core
    kind: layer
    order: 1
    children:
      - id: core.a
        name: A
        children:
          - { id: core.a.x, name: X, responsibility: 管 X }
          - { id: core.a.y, name: Y }
      - id: core.b
        name: B
        children:
          - { id: core.b.q, name: Q }
  - id: edge
    name: Edge
    kind: layer
    order: 0
relations:
  - { id: r.xy, from: core.a.x, to: core.a.y, type: calls, description: X 调 Y }
  - { id: r.xb, from: core.a.x, to: core.b, type: calls }
`,
}
const baseline = loadModel([SYSTEM, BASE]).index
const SKETCH = { path: 'sketches/core.a.yaml', text: sketchText(seedFromBaseline('core.a', baseline, { id: 'd' })) }

async function setup() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push('/')
  const payload: ModelPayload = {
    dir: 'x',
    files: [SYSTEM, SKETCH],
    compare: { current: { label: '当前版本', dir: 'x', files: [SYSTEM, BASE] } },
    sketch: { file: 'designs/d/sketches/core.a.yaml', path: 'sketches/core.a.yaml', hash: 'h0' },
    sketchFiles: [{ mount: 'core.a', file: 'designs/d/sketches/core.a.yaml', path: 'sketches/core.a.yaml', hash: 'h0' }],
    designs: [{ id: 'd', name: 'D', status: 'draft', revisions: [], problems: [] }],
  }
  const desk = createDeskState(async () => payload, { version: { design: 'd', revision: 'sketch' }, writer: NO_WRITER })
  desk.attachRouter(router)
  await desk.init()
  const w = mount(SketchPanel, { global: { provide: { [DESK_STATE as symbol]: desk } } })
  mounted.push(w)
  await flushPromises()
  return { desk, w }
}
const mounted: VueWrapper[] = []
afterEach(() => mounted.splice(0).forEach(w => w.unmount()))
async function pick(desk: Awaited<ReturnType<typeof setup>>['desk'], sel: { kind: 'module' | 'relation'; id: string }) {
  desk.select(sel)
  await flushPromises()
}

/** IA-32：检视里没有可编辑控件 */
const editable = (w: VueWrapper | ReturnType<VueWrapper['get']>) => w.findAll('input, textarea, select, [role="switch"], [role="radio"]').length

describe('X40 检视器骨架（第二十八轮 IA-32：只读）', () => {
  it('模块：身份卡（名称大字、ID 前缀灰显）+ 分组卡按「职责 → 归属 → 代码 → 对外接口」；空组写「未填 / 没有」；卡头单击收起、收起给结论；字段是正文不是输入', async () => {
    const { desk, w } = await setup()
    await pick(desk, { kind: 'module', id: 'core.a.x' })
    const form = w.get('[data-testid="sketch-module-form"]')
    expect(form.get('[data-name="module-name"]').text()).toBe('X')
    expect(form.get('.idline .pre').text()).toBe('core.a.')
    expect(form.get('[data-name="module-id"]').text()).toBe('x')
    expect(form.get('[data-name="module-responsibility"]').text()).toBe('还没写')
    expect(form.findAll('.ins-grp').map(g => g.attributes('data-group'))).toEqual(['resp', 'place', 'code', 'ifaces'])
    expect(form.get('[data-group="code"] .sum').text()).toBe('未填')
    expect(form.get('[data-group="ifaces"] .sum').text()).toBe('没有')
    const place = form.get('[data-group="place"]')
    expect(place.get('.sum').text()).toBe('普通 · 不封闭')
    expect(place.get('[data-name="module-role"]').text()).toBe('普通')
    expect(place.get('[data-name="module-closed"]').text()).toBe('不封闭')
    await place.get('.grp-head').trigger('click')
    expect(place.find('.grp-body').exists()).toBe(false)
    expect(editable(w)).toBe(0)
  })

  it('撤掉的入口：加关系、拆分、删除、合并 / 删除所选、校验、元信息修改都不在；「进入下一层 →」与「参照当前版本描述 ›」在', async () => {
    const { desk, w } = await setup()
    await pick(desk, { kind: 'module', id: 'core.a.x' })
    const texts = w.findAll('button').map(b => b.text())
    for (const t of ['加关系…', '拆分…', '删除', '合并为新模块…', '删除所选']) expect(texts).not.toContain(t)
    expect(texts).toContain('进入下一层 →')
    expect(w.find('[data-testid="open-current"]').exists()).toBe(true)
    expect(w.find('[data-testid="sketch-meta"]').exists()).toBe(false)
    expect(w.find('[data-testid="panel-connect"]').exists()).toBe(false)
  })

  it('关系：大字「起点 → 终点」、箭头取类型色；徽标给两端完整 ID、待分类；分组「交互 → 说明 → 经由接口」；没有删除', async () => {
    const { desk, w } = await setup()
    await pick(desk, { kind: 'relation', id: 'r.xy' })
    const form = w.get('[data-testid="sketch-relation-form"]')
    expect(form.get('[data-testid="relation-ends"]').text()).toBe('X→Y')
    expect(form.get('.ins-id').classes()).toContain('rel-calls')
    expect(form.findAll('.badges code').map(c => c.text())).toEqual(['core.a.x', 'core.a.y'])
    expect(form.find('[data-testid="unclassified"]').exists()).toBe(true)
    expect(form.findAll('.ins-grp').map(g => g.attributes('data-group'))).toEqual(['kind', 'desc', 'iface'])
    expect(form.get('[data-group="iface"] .sum').text()).toBe('不经由')
    expect(form.findAll('button').map(b => b.text())).not.toContain('删除关系')
    expect(editable(form)).toBe(0)
  })

  it('没有选中：检视「本张」——挂载模块的职责与原则、本张分层；只读', async () => {
    const { w } = await setup()
    expect(w.find('[data-testid="sketch-parent"]').exists()).toBe(true)
    expect(w.get('[data-name="mount-principle"]').text()).toBe('还没写')
    expect(editable(w)).toBe(0)
  })
})

describe('X40 层（节点族，只读）', () => {
  it('根草图里的层：身份卡 + 「原则 → 边界 → 成员」；可依赖只列已声明的层；成员只读列出第二级模块；没有删层与添加输入', async () => {
    const { desk, w } = await setup()
    expect(desk.edit.openMount('root').ok).toBe(true)
    await pick(desk, { kind: 'module', id: 'core' })
    const form = w.get('[data-testid="sketch-layer-form"]')
    expect(form.findAll('.ins-grp').map(g => g.attributes('data-group'))).toEqual(['principle', 'bounds', 'members'])
    expect(
      form
        .get('[data-group="members"]')
        .findAll('.chip')
        .map(c => c.text()),
    ).toEqual(['A', 'B'])
    expect(form.get('[data-name="layer-deps"]').text()).toContain('不依赖别的层')
    expect(form.findAll('button').map(b => b.text())).not.toContain('删层')
    expect(editable(form)).toBe(0)
  })
})

describe('E3（第二十八轮 1a）：草图检视器下面不再挂阅读面板', () => {
  it('描述标签里只有草图面板，选中模块时不再接着出模块的阅读面板；核对标签照旧', async () => {
    const { desk } = await setup()
    await pick(desk, { kind: 'module', id: 'core.a.x' })
    const Panel = (await import('../../src/components/panel/Panel.vue')).default
    const w = mount(Panel, { props: { part: 'description' }, global: { provide: { [DESK_STATE as symbol]: desk } } })
    mounted.push(w)
    await flushPromises()
    expect(w.findComponent(SketchPanel).exists()).toBe(true)
    expect(w.findComponent({ name: 'ModulePanel' }).exists()).toBe(false)
    const c = mount(Panel, { props: { part: 'check' }, global: { provide: { [DESK_STATE as symbol]: desk } } })
    mounted.push(c)
    await flushPromises()
    expect(c.find('.run-note').text()).toContain('草图的核验')
  })
})
