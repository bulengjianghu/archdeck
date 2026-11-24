// @vitest-environment jsdom
/**
 * W4 架构台界面收尾（底稿 §14.4、§14.5；接口约定 55）：A1 待办入口去 GIX「等你」、A2 画布角标「n 件在 GIX 处理 ↗」、
 * A5 核对卡只读、每条写去向（待确认 → R1 决定卡，待修 → R4 线索）。GIX 一律是假的回应（fakeGix）。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import Panel from '../../src/components/panel/Panel.vue'
import CanvasTitle from '../../src/components/CanvasTitle.vue'
import { createDeskState } from '../../src/state/useDeskState'
import { DESK_STATE } from '../../src/state/inject'
import { resetGixLinks } from '../../src/state/sync/gix'
import { todoRoute } from '../../src/state/desk/browse/todoRoutes'
import { sampleFiles } from '../fixtures/sample'
import type { FileDep } from '../../src/model'
import { fakeGix } from './fakeGix'

const mounted: VueWrapper[] = []
afterEach(() => {
  for (const w of mounted.splice(0)) w.unmount()
  resetGixLinks()
})

const REFS = `
modules:
  - { id: app.solution.core, parent: app.solution, name: Core, responsibility: x, codeRefs: [src/app/**] }
  - { id: infra.framework.extra, parent: infra.framework, name: Extra, responsibility: x, codeRefs: [src/framework/**] }
`
const REVIEWED = `reviewed:\n  - { module: infra, at: '2026-10-20', hash: stale, source: manual }\n`
const dep = (from: string, to: string): FileDep => ({ from, to, via: to, kind: 'value', line: 7 })
const source = {
  tree: async () => ({ status: 'local', root: '/repo', files: ['src/app/s.ts', 'src/framework/extra.ts'], packages: {} }),
  file: async () => null,
  exports: async () => [],
  facts: async () => ({
    deps: { deps: [dep('src/app/s.ts', 'src/framework/extra.ts'), dep('src/framework/extra.ts', 'src/app/s.ts')], external: {}, parsed: 2 },
    baseline: null,
    ledger: [],
  }),
} as never

async function open(url: string, Comp: typeof Panel | typeof CanvasTitle = Panel) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push(url)
  const desk = createDeskState(
    async () => ({ dir: 'model/test', files: [...sampleFiles({ 'modules/zz-refs.yaml': REFS }), { path: 'reviewed.yaml', text: REVIEWED }] }),
    { source, project: 'test' },
  )
  desk.attachRouter(router)
  await desk.init()
  await flushPromises()
  const wrapper = mount(Comp, { global: { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] } })
  mounted.push(wrapper)
  await flushPromises()
  return { wrapper, desk }
}

describe('A2 画布角标', () => {
  it('「n 件在 GIX 处理 ↗」：n 与链接取自 /api/arch/pending（经开发服务器）；n = 0 不画', async () => {
    await fakeGix('test', { pending: { count: 3, url: 'http://gix.test/waiting?arch=test' } })
    const { wrapper } = await open('/', CanvasTitle)
    const pill = wrapper.find('[data-gix-pill]')
    expect(pill.text()).toBe('3 件在 GIX 处理 ↗')
    expect(pill.attributes('href')).toBe('http://gix.test/waiting?arch=test')
    expect(pill.attributes('target')).toBe('_blank')
    expect(wrapper.find('[data-todo-pill]').exists()).toBe(false)
    resetGixLinks()
    await fakeGix('test', { pending: { count: 0, url: 'http://gix.test/waiting' } })
    const zero = await open('/', CanvasTitle)
    expect(zero.wrapper.find('[data-gix-pill]').exists()).toBe(false)
  })
  it('没设 GIX_URL：写「GIX 没接上」，不问角标数', async () => {
    const g = await fakeGix('test', { connected: false })
    const { wrapper } = await open('/', CanvasTitle)
    expect(wrapper.find('[data-gix-pill]').text()).toBe('GIX 没接上')
    expect(g.calls.some(c => c.url.includes('pending'))).toBe(false)
  })
})

describe('A5 核对卡只读、每条写去向', () => {
  it('卡顶「全项目在 GIX 等你 ↗」；待确认与待修每条「交给 GIX」，没有「确认」按钮；提示没有去向', async () => {
    await fakeGix('test')
    const { wrapper, desk } = await open('/?v=s&sel=m:infra')
    const t = desk.todo.of('infra')!
    expect(t.confirm.length).toBe(1)
    expect(t.fix.length).toBeGreaterThan(0)
    expect(wrapper.find('[data-testid="check-scope"] [data-gix-waiting]').text()).toBe('全项目在 GIX 等你 ↗')
    expect(wrapper.find('[data-testid="check-confirm"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-group="confirm"] [data-testid="check-where"]')).toHaveLength(t.confirm.length)
    expect(wrapper.findAll('[data-group="fix"] [data-testid="check-where"]')).toHaveLength(t.fix.length)
    expect(wrapper.find('[data-group="confirm"] [data-testid="check-where"]').attributes('data-via')).toBe('decision')
    expect(wrapper.find('[data-group="fix"] [data-testid="check-where"]').attributes('data-via')).toBe('lead')
    expect(wrapper.findAll('[data-group="hint"] [data-testid="check-where"]')).toHaveLength(0)
  })
  it('待确认「交给 GIX」发 R1（confirm_owned，带锚点与出处），回执后写「在 GIX：K-n · 等你 ↗」', async () => {
    const g = await fakeGix('test')
    const { wrapper } = await open('/?v=s&sel=m:infra')
    await wrapper.find('[data-group="confirm"] [data-testid="check-to-gix"]').trigger('click')
    await flushPromises()
    const sent = g.calls.find(c => c.url.startsWith('/api/gix/decision'))!
    expect(sent.url).toBe('/api/gix/decision?archProject=test')
    expect(sent.body).toMatchObject({
      type: 'confirm_owned',
      anchors: ['m:infra'],
      after: ['review'],
      modules: ['infra'],
      source: { arch_item: expect.stringMatching(/^review:/) },
    })
    expect((sent.body as { request_id: string }).request_id).toMatch(/^test:confirm_owned:[0-9a-f]{12}$/)
    const where = wrapper.find('[data-group="confirm"] [data-testid="check-where"] a')
    expect(where.text()).toMatch(/^在 GIX：K-\d+ · 等你 ↗$/)
    expect(where.attributes('href')).toMatch(/^http:\/\/gix\.test\/cards\/K-\d+$/)
  })
  it('待修「交给 GIX」发 R4（type: fix）；再打开时按 request_id 查回去向（同一条目同一个键）', async () => {
    const g = await fakeGix('test')
    const first = await open('/?v=s&sel=m:infra')
    await first.wrapper.find('[data-group="fix"] [data-testid="check-to-gix"]').trigger('click')
    await flushPromises()
    const sent = g.calls.find(c => c.url.startsWith('/api/gix/lead'))!
    // C-7：source.ref 是描述的 source.commit（夹具没写时为 current）
    expect(sent.body).toMatchObject({ type: 'fix', source: { ref: expect.any(String), check: expect.any(String) } })
    expect(first.wrapper.find('[data-group="fix"] [data-testid="check-where"]').text()).toMatch(/^在 GIX：L-\d+ ↗$/)
    // 另开一份（新的页面会话）：只按 request_id 批量查，查回同一条线索
    const again = await open('/?v=s&sel=m:infra')
    const lookups = g.calls.filter(c => c.url.startsWith('/api/gix/where'))
    expect(lookups.length).toBeGreaterThan(0)
    expect(again.wrapper.find('[data-group="fix"] [data-testid="check-where"]').text()).toMatch(/^在 GIX：L-\d+ ↗$/)
  })
  it('GIX 没接上：每条写「GIX 没接上」，不发请求', async () => {
    const g = await fakeGix('test', { connected: false })
    const { wrapper } = await open('/?v=s&sel=m:infra')
    expect(wrapper.find('[data-testid="check-to-gix"]').exists()).toBe(false)
    expect(wrapper.find('[data-group="confirm"] [data-testid="check-where"]').text()).toBe('GIX 没接上')
    expect(g.calls.every(c => c.url.endsWith('api/gix/status'))).toBe(true)
  })
})

describe('todoRoute（纯函数）', () => {
  it('人拥有文件的改动（owned.*）发 R1 并在同意后跑 arch own；同一条目同一个 request_id', async () => {
    const { desk } = await open('/')
    const idx = desk.index.value!
    const item = {
      key: 'owned:owned.changed:intent/strata.yaml::x',
      reworkId: 'owned:owned.changed:intent/strata.yaml::x',
      group: 'fix' as const,
      kind: 'other-fix' as const,
      module: null,
      top: null,
      target: null,
      text: '人拥有的文件改了',
    }
    const r = todoRoute('test', idx, item)!
    expect(r.via).toBe('decision')
    expect(r.via === 'decision' && r.body).toMatchObject({ type: 'confirm_owned', after: ['own'], files: [{ path: 'intent/strata.yaml' }] })
    expect(todoRoute('test', idx, item)!.request_id).toBe(r.request_id)
    expect(todoRoute('test', idx, { ...item, group: 'hint', kind: 'other-hint' })).toBeNull()
  })
  it('描述复核（confirm）只带 modules、不带 files：detail 是给人看的文字，不能当补丁交给执行机（联调 64 A-3）', async () => {
    const { desk } = await open('/')
    const idx = desk.index.value!
    const mod = [...idx.modules.keys()].find(id => id !== idx.rootId)!
    const r = todoRoute('test', idx, {
      key: `review:${mod}`,
      group: 'confirm' as const,
      kind: 'confirm-stale' as never,
      module: mod,
      top: null,
      target: null,
      text: '确认后职责变了',
      detail: '职责：−「旧」 +「新」',
    })!
    expect(r.via).toBe('decision')
    const body = r.via === 'decision' ? r.body : null
    expect(body).toMatchObject({ type: 'confirm_owned', after: ['review'], modules: [mod] })
    expect(body && 'files' in body).toBe(false)
    expect(body?.situation).toContain('职责：−「旧」 +「新」')
  })
})

describe('联调 64 A-2：人拥有文件的改动进核对卡', () => {
  it('开发服务器给的 ownedIssues（owned.changed）并进描述问题：项目核对卡有这一条，去向是 R1 after: [own] + files', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
    await router.push('/')
    const ownedIssues = [
      { severity: 'error' as const, code: 'owned.changed', message: '人拥有的文件「intent/roles.yaml」在登记指纹后被改动', file: 'intent/roles.yaml' },
    ]
    const desk = createDeskState(async () => ({ dir: 'model/test', files: sampleFiles(), ownedIssues }), { source, project: 'test' })
    desk.attachRouter(router)
    await desk.init()
    await flushPromises()
    const idx = desk.index.value!
    const all = desk.todo.project.value!
    const item = [...all.confirm, ...all.fix].find(i => (i.reworkId ?? i.key).startsWith('owned:owned.changed:intent/roles.yaml'))
    expect(item).toBeTruthy()
    const r = todoRoute('test', idx, item!)!
    expect(r.via === 'decision' && r.body).toMatchObject({ type: 'confirm_owned', after: ['own'], files: [{ path: 'intent/roles.yaml', diff: '' }] })
  })
})

describe('A9 designLead（纯函数）', () => {
  it('设计：request_id 只看「设计 + 认可时刻」（任务单进度变了不重记），source.design 写 <设计>@sketch；持久草图按指令全文', async () => {
    const { designLead } = await import('../../src/state/desk/browse/todoRoutes')
    const a = designLead('test', { target: { kind: 'design', design: 'd1', approvedAt: '2026-11-24T01:00:00Z' }, name: 'D1', text: '任务单 v1' })
    const b = designLead('test', { target: { kind: 'design', design: 'd1', approvedAt: '2026-11-24T01:00:00Z' }, name: 'D1', text: '任务单 v2' })
    const c = designLead('test', { target: { kind: 'design', design: 'd1', approvedAt: '2026-11-25T01:00:00Z' }, name: 'D1', text: '任务单 v1' })
    expect(a.request_id).toBe(b.request_id)
    expect(a.request_id).not.toBe(c.request_id)
    expect(a.request_id).toMatch(/^test:design:[0-9a-f]{12}$/)
    expect(a.body).toMatchObject({ type: 'design', title: '按设计「D1」拆任务', text: '任务单 v1', source: { ref: 'current', design: 'd1@sketch' } })
    const p1 = designLead('test', { target: { kind: 'persistent', id: 'roles' }, name: 'roles', text: 'x' })
    const p2 = designLead('test', { target: { kind: 'persistent', id: 'roles' }, name: 'roles', text: 'y' })
    expect(p1.request_id).not.toBe(p2.request_id)
    expect(p1.body.source.design).toBe('intent:roles')
    // C-7：给了描述的 source.commit 就写它
    expect(designLead('test', { target: { kind: 'persistent', id: 'roles' }, name: 'roles', text: 'x', ref: 'abc123' }).body.source.ref).toBe('abc123')
    const { describedAt } = await import('../../src/state/desk/browse/todoRoutes')
    expect(describedAt({ model: { system: { id: 's', name: 'S', source: { repo: 'r', commit: 'c0ffee' } } } } as never)).toBe('c0ffee')
    expect(describedAt(null)).toBe('current')
  })
})
