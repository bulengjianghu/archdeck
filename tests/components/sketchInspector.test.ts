// @vitest-environment jsdom
/**
 * 草图检视器（第二十四轮 R7，ADR-0071）：节点族 / 线族骨架（X40）、阅读态即输入与错误贴字段下（X41）、
 * 分段按钮与开关代替原生控件（X42）、可增删的芯片（X43）。编辑操作与校验本身不变，由原有单测覆盖。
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
const mod = (desk: Awaited<ReturnType<typeof setup>>['desk'], id: string) => desk.edit.lookup.module(id)
async function pick(desk: Awaited<ReturnType<typeof setup>>['desk'], sel: { kind: 'module' | 'relation'; id: string }) {
  desk.select(sel)
  await flushPromises()
}
async function typeAndBlur(el: ReturnType<VueWrapper['get']>, v: string) {
  await el.setValue(v)
  await el.trigger('blur')
  await flushPromises()
}

describe('X40 检视器骨架', () => {
  it('模块：身份卡（名称大字、ID 前缀灰显只改短名）+ 分组卡按「职责 → 归属 → 代码 → 对外接口」；空组写「未填 / 没有」；卡头单击收起、收起给结论', async () => {
    const { desk, w } = await setup()
    await pick(desk, { kind: 'module', id: 'core.a.x' })
    const form = w.get('[data-testid="sketch-module-form"]')
    expect((form.get('[name="module-name"]').element as HTMLInputElement).value).toBe('X')
    expect(form.get('.idline .pre').text()).toBe('core.a.')
    expect((form.get('[name="module-id"]').element as HTMLInputElement).value).toBe('x')
    expect(form.findAll('.ins-grp').map(g => g.attributes('data-group'))).toEqual(['resp', 'place', 'code', 'ifaces'])
    const code = form.get('[data-group="code"]')
    expect(code.get('.sum').text()).toBe('未填')
    expect(form.get('[data-group="ifaces"] .sum').text()).toBe('没有')
    const place = form.get('[data-group="place"]')
    expect(place.get('.sum').text()).toBe('普通 · 不封闭')
    await place.get('.grp-head').trigger('click')
    expect(place.find('.grp-body').exists()).toBe(false)
    expect(place.get('.grp-head').attributes('aria-expanded')).toBe('false')
    expect(place.get('.sum').text()).toBe('普通 · 不封闭')
  })

  it('改名影响贴在 ID 下即时预览，数字是 previewRename 的真实结果', async () => {
    const { desk, w } = await setup()
    await pick(desk, { kind: 'module', id: 'core.a.x' })
    const id = w.get('[name="module-id"]')
    await id.setValue('x2')
    await id.trigger('input')
    const impact = w.get('[data-testid="rename-impact"]')
    const real = desk.edit.previewRename('core.a.x', 'x2')
    expect('impact' in real).toBe(true)
    if ('impact' in real && real.impact) expect(impact.text()).toContain(`受影响的关系：${real.impact.relations} 条`)
  })

  it('关系：大字「起点 → 终点」、箭头取类型色；徽标给两端完整 ID、待分类；分组「交互 → 说明 → 经由接口」', async () => {
    const { desk, w } = await setup()
    await pick(desk, { kind: 'relation', id: 'r.xy' })
    const form = w.get('[data-testid="sketch-relation-form"]')
    expect(form.get('[data-testid="relation-ends"]').text()).toBe('X→Y')
    expect(form.get('.ins-id').classes()).toContain('rel-calls')
    expect(form.findAll('.badges code').map(c => c.text())).toEqual(['core.a.x', 'core.a.y'])
    expect(form.find('[data-testid="unclassified"]').exists()).toBe(true)
    expect(form.findAll('.ins-grp').map(g => g.attributes('data-group'))).toEqual(['kind', 'desc', 'iface'])
    expect(form.get('[data-group="iface"] .sum').text()).toBe('不经由')
  })
})

describe('X41 阅读态即输入', () => {
  it('失焦提交一步；值没变不提交；必填的清空后回到原值、不提交', async () => {
    const { desk, w } = await setup()
    await pick(desk, { kind: 'module', id: 'core.a.x' })
    const depth = () => desk.edit.session.value?.past.length ?? 0
    const before = depth()
    const name = w.get('[name="module-name"]')
    expect(name.classes()).toContain('rd')
    await typeAndBlur(name, 'X')
    expect(depth()).toBe(before)
    await typeAndBlur(name, '')
    expect((name.element as HTMLInputElement).value).toBe('X')
    expect(depth()).toBe(before)
    await typeAndBlur(name, '新名')
    expect(mod(desk, 'core.a.x')?.name).toBe('新名')
    expect(depth()).toBe(before + 1)
  })

  it('模型层拒绝时原因贴在出错字段下、输入框描红，值回到提交前', async () => {
    const { desk, w } = await setup()
    await pick(desk, { kind: 'module', id: 'core.a.x' })
    const id = w.get('[name="module-id"]')
    // 与同层的 core.a.y 重名：模型层拒绝
    await typeAndBlur(id, 'y')
    expect((id.element as HTMLInputElement).value).toBe('x')
    expect(id.classes()).toContain('invalid')
    const err = w.get('.ins-id .ferr')
    expect(err.text()).not.toBe('')
    expect(w.find('.sk-panel > p.err[role="alert"]').exists()).toBe(false)
  })

  it('Esc 放弃：值回到原值、不提交', async () => {
    const { desk, w } = await setup()
    await pick(desk, { kind: 'module', id: 'core.a.x' })
    const resp = w.get('textarea[name="module-responsibility"]')
    // 底稿不复制职责文字：先写一句
    await typeAndBlur(resp, '管 X')
    await resp.setValue('改了一半')
    await resp.trigger('keydown', { key: 'Escape' })
    await resp.trigger('blur')
    await flushPromises()
    expect((resp.element as HTMLTextAreaElement).value).toBe('管 X')
    expect(mod(desk, 'core.a.x')?.responsibility).toBe('管 X')
  })
})

describe('X42 分段按钮与开关', () => {
  it('角色是分段按钮（单击即一步）、封闭是开关', async () => {
    const { desk, w } = await setup()
    await pick(desk, { kind: 'module', id: 'core.a.x' })
    const role = w.get('[data-name="module-role"]')
    expect(role.classes()).toContain('seg')
    expect(role.findAll('button').map(b => b.text())).toEqual(['普通', '核心', '共用件', '总线'])
    await role.get('[data-value="core"]').trigger('click')
    expect(mod(desk, 'core.a.x')?.role).toBe('core')
    expect(w.get('[data-name="module-role"] [data-value="core"]').attributes('aria-checked')).toBe('true')
    const sw = w.get('[data-name="module-closed"]')
    expect(sw.attributes('role')).toBe('switch')
    await sw.trigger('click')
    expect(desk.edit.sketch.value?.closed).toContain('core.a.x')
    expect(w.findAll('[data-testid="sketch-module-form"] select')).toHaveLength(0)
  })

  it('关系类型是四色分段按钮、机制是分段按钮、修饰是开关芯片；面板里没有原生下拉与复选框', async () => {
    const { desk, w } = await setup()
    await pick(desk, { kind: 'relation', id: 'r.xy' })
    const form = w.get('[data-testid="sketch-relation-form"]')
    expect(form.findAll('select, input[type="checkbox"]')).toHaveLength(0)
    await form.get('[data-name="rel-type"] [data-value="commands"]').trigger('click')
    expect(desk.edit.lookup.relation('r.xy')?.type).toBe('commands')
    await w.get('[data-name="rel-async"]').trigger('click')
    expect(desk.edit.lookup.relation('r.xy')?.mode).toBe('async')
    await w.get('[data-name="rel-via-kind"] [data-value="channel"]').trigger('click')
    await typeAndBlur(w.get('[name="rel-via-channel"]'), 'http')
    expect(desk.edit.lookup.relation('r.xy')?.via).toBe('channel:http')
    expect(w.get('[data-group="kind"] .sum').text()).toBe('委托 · 通道 · 异步')
  })
})

describe('X43 可增删的芯片', () => {
  it('ADR：一次写几个（25、ADR-0027、重复的去掉）一步追加；不是正整数的不提交、原因贴在字段下、输入原样留着；✕ 去掉一个', async () => {
    const { desk, w } = await setup()
    await pick(desk, { kind: 'module', id: 'core.a.x' })
    const input = w.get('input[name="module-adrs"]')
    await input.setValue('ADR-0025, 27, 25')
    await input.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(mod(desk, 'core.a.x')?.adrs).toEqual([25, 27])
    expect(w.findAll('[data-chips="module-adrs"] [data-chip] code').map(c => c.text())).toEqual(['ADR-0025', 'ADR-0027'])
    expect((input.element as HTMLInputElement).value).toBe('')
    await input.setValue('abc')
    await input.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(w.get('[data-testid="adrs-error"]').text()).toContain('abc')
    expect((input.element as HTMLInputElement).value).toBe('abc')
    expect(mod(desk, 'core.a.x')?.adrs).toEqual([25, 27])
    await w.get('[data-chips="module-adrs"] [data-chip="25"] .x').trigger('click')
    expect(mod(desk, 'core.a.x')?.adrs).toEqual([27])
  })

  it('落点：像文件的芯片变警示色并提示一句，照收', async () => {
    const { desk, w } = await setup()
    await pick(desk, { kind: 'module', id: 'core.a.x' })
    const input = w.get('input[name="module-code"]')
    await input.setValue('src/a/** src/a/b.ts')
    await input.trigger('blur')
    await flushPromises()
    expect(mod(desk, 'core.a.x')?.codeRefs).toEqual(['src/a/**', 'src/a/b.ts'])
    expect(w.get('[data-chip="src/a/b.ts"]').classes()).toContain('warn')
    expect(w.get('[data-chip="src/a/**"]').classes()).not.toContain('warn')
    expect(w.get('[data-group="code"]').text()).toContain('像是文件')
  })

  it('对外接口一行一个，最后一行是添加输入（回车添加）', async () => {
    const { desk, w } = await setup()
    await pick(desk, { kind: 'module', id: 'core.a.x' })
    const input = w.get('input[name="interface-name"]')
    await input.setValue('save')
    await input.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(desk.edit.lookup.interfaces('core.a.x').map(x => x.name)).toEqual(['save'])
    expect(w.findAll('[data-group="ifaces"] [data-interface]')).toHaveLength(1)
    expect(w.get('[data-group="ifaces"] .sum').text()).toBe('1 个')
  })
})

describe('X40 层（节点族）', () => {
  it('根草图里的层：身份卡 + 「原则 → 边界 → 成员」；可依赖是开关芯片；成员只读列出第二级模块', async () => {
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
    const dep = form.get('[data-name="layer-deps"] [data-value="edge"]')
    await dep.trigger('click')
    expect(w.get('[data-name="layer-deps"] [data-value="edge"]').attributes('aria-checked')).toBe('true')
    const inc = form.get('input[name="layer-includes"]')
    await inc.setValue('会话')
    await inc.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(desk.edit.lookup.module('core')?.includes).toEqual(['会话'])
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
