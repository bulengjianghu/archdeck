// @vitest-environment jsdom
/** 草图里的导航（第二十三轮 R6，ADR-0067）：设计树（LY-4e）、草图面包屑在画布页头（LY-5b）、框线节点不进树（LY-7b） */
import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { loadModel, seedFromBaseline, sketchText } from '../../src/model'
import { createDeskState, type ModelPayload } from '../../src/state/useDeskState'
import { DESK_STATE } from '../../src/state/inject'
import { NO_WRITER } from '../../src/state/sync/writer'
import SketchTree from '../../src/components/sketch/SketchTree.vue'
import Breadcrumb from '../../src/components/Breadcrumb.vue'
import SketchSwitch from '../../src/components/infobar/SketchSwitch.vue'
import CompareZone from '../../src/components/infobar/CompareZone.vue'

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
          - { id: core.a.x, name: X }
          - { id: core.a.y, name: Y }
      - id: core.b
        name: B
        children:
          - { id: core.b.q, name: Q }
relations:
  - { id: r.xy, from: core.a.x, to: core.a.y, type: calls }
  - { id: r.xb, from: core.a.x, to: core.b, type: calls }
`,
}
const baseline = loadModel([SYSTEM, BASE]).index
const SKETCH = { path: 'sketches/core.a.yaml', text: sketchText(seedFromBaseline('core.a', baseline, { id: 'd' })) }

async function setup() {
  return (await setupWithRouter()).desk
}
async function setupWithRouter() {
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
  return { desk, router }
}
const mounted: VueWrapper[] = []
afterEach(() => mounted.splice(0).forEach(w => w.unmount()))
const host = <T>(c: T, desk: unknown) => {
  const w = mount(c as never, { global: { provide: { [DESK_STATE as symbol]: desk } } })
  mounted.push(w)
  return w
}

describe('LY-4e 设计树', () => {
  it('按系统层次列出，当前张带「草图」记号；框线节点不进树；本张引用折成一行「本张引用 N」', async () => {
    const desk = await setup()
    const w = host(SketchTree, desk)
    await flushPromises()
    const rows = w.findAll('[data-tree-id]').map(r => r.attributes('data-tree-id'))
    // 次序按设计的索引（childrenOf）
    expect([...rows].sort()).toEqual(['core', 'core.a', 'core.a.x', 'core.a.y', 'core.b', 'root'])
    expect(rows.indexOf('core.a.x')).toBe(rows.indexOf('core.a') + 1)
    expect(rows.some(id => id!.startsWith('frame:'))).toBe(false)
    expect(w.find('[data-tree-id="core.a"] [data-tree-sheet]').exists()).toBe(true)
    expect(w.find('[data-tree-id="core.b"] [data-tree-sheet]').exists()).toBe(false)
    const refs = w.find('[data-tree-refs]')
    expect(refs.text()).toContain('本张引用 1')
    expect(w.find('li.reference').exists()).toBe(false)
    await refs.trigger('click')
    expect(w.find('li.reference').text()).toBe('B')
  })

  it('单击本张上的模块只选中；单击别的张上的模块 = 切到那一张并选中它（会话里没有时推出）', async () => {
    const desk = await setup()
    const w = host(SketchTree, desk)
    await flushPromises()
    await w.find('[data-tree-id="core.a.y"]').trigger('click')
    expect(desk.edit.session.value?.mount).toBe('core.a')
    expect(desk.selection.value).toEqual({ kind: 'module', id: 'core.a.y' })
    await w.find('[data-tree-id="core.b"]').trigger('click')
    expect(desk.edit.session.value?.mount).toBe('root')
    expect(desk.selection.value).toEqual({ kind: 'module', id: 'core.b' })
    // 根行 = 根草图、无选中（主语是系统）
    await w.find('[data-tree-id="root"]').trigger('click')
    expect(desk.selection.value).toBeNull()
  })

  it('单击「草图」记号 = 进它那一张', async () => {
    const desk = await setup()
    desk.edit.openMount('root')
    const w = host(SketchTree, desk)
    await flushPromises()
    await w.find('[data-tree-id="core.a"] [data-tree-sheet]').trigger('click')
    expect(desk.edit.session.value?.mount).toBe('core.a')
  })
})

describe('LY-5b、第二十八轮波 3 G（H12）：草图切换在画布页头，所在路径收进它的菜单', () => {
  it('按钮写「当前张 N 张 ▾」；菜单上方是从根到当前张的路径，单击父级回到那一张；下方列这份设计的各张；常规面包屑不出草图的', async () => {
    const desk = await setup()
    const b = host(Breadcrumb, desk)
    await flushPromises()
    expect(b.find('[data-crumb]').exists()).toBe(false)
    const sw = host(SketchSwitch, desk)
    await flushPromises()
    const btn = sw.find('[data-testid="sketch-switch"]')
    expect(btn.text()).toContain('A')
    expect(btn.text()).toContain('1 张')
    await btn.trigger('click')
    const crumbs = sw.find('[data-testid="sketch-crumbs"]')
    expect(crumbs.findAll('[data-crumb]').map(x => x.attributes('data-crumb'))).toEqual(['root', 'core.a'])
    expect(crumbs.find('.here').text()).toContain('A')
    expect(sw.findAll('[data-mount]').map(x => x.attributes('data-mount'))).toEqual(['core.a'])
    await crumbs.find('[data-crumb="root"]').trigger('click')
    expect(desk.edit.session.value?.mount).toBe('root')
  })
})

describe('IA-83 裁决：设计画布页头「基线 ▾」后不跟六类计数（一件事一个数，ADR-0093：计数在「改动」页）', () => {
  it('按钮只写基线口径与 ▾，没有六类计数；弹层里仍列六类计数', async () => {
    const { desk, router } = await setupWithRouter()
    const w = mount(CompareZone, { props: { mode: 'sketch' }, global: { plugins: [router], provide: { [DESK_STATE as symbol]: desk } } })
    mounted.push(w)
    await flushPromises()
    const btn = w.find('[data-testid="compare-btn"]')
    expect(btn.text()).toMatch(/^(当前版本|基线 \w+)\s*▾$/)
    expect(btn.findAll('b')).toHaveLength(0)
    await btn.trigger('click')
    expect(w.findAll('.counts.six > div')).toHaveLength(6)
  })
})
